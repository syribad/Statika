/*
 * Statika — mesin hitung balok (Euler–Bernoulli, EI konstan).
 *
 * Konvensi tanda:
 *   - Sumbu x dari ujung kiri balok ke kanan (m).
 *   - Beban terpusat: besar P dan sudut α (derajat, diukur searah jarum jam dari
 *     sumbu +x). α = 90° → tegak ke bawah. Komponen: Pv = P·sin α (↓ +),
 *     Ph = P·cos α (→ +).
 *   - Beban merata q positif ke bawah. Beban momen positif searah jarum jam.
 *   - Reaksi vertikal V positif ke atas, reaksi horizontal H positif ke kanan.
 *   - D(x) = jumlah gaya vertikal di kiri potongan (↑ +).
 *   - M(x) = jumlah momen gaya di kiri potongan terhadap potongan (searah jarum jam +).
 *   - N(x) = gaya normal, tarik +.
 *   - EI·y'' = M; y positif ke atas.
 *
 * Fitur: sendi gerber (M = 0), muatan tak langsung (gelagar melintang),
 * statis tertentu maupun tak tentu (integrasi ganda serentak).
 */
const EPS = 1e-9;

// ---------- Polinomial (koefisien naik) ----------
const P = {
  add(a, b) {
    const n = Math.max(a.length, b.length);
    const r = new Array(n).fill(0);
    for (let i = 0; i < n; i++) r[i] = (a[i] || 0) + (b[i] || 0);
    return r;
  },
  scale(a, s) { return a.map((c) => c * s); },
  shiftPow(x0, n) {
    const r = new Array(n + 1).fill(0);
    for (let k = 0; k <= n; k++) r[k] = binom(n, k) * Math.pow(-x0, n - k);
    return r;
  },
  int(a) { return [0, ...a.map((c, i) => c / (i + 1))]; },
  der(a) { const d = a.slice(1).map((c, i) => c * (i + 1)); return d.length ? d : [0]; },
  eval(a, x) { let v = 0; for (let i = a.length - 1; i >= 0; i--) v = v * x + a[i]; return v; },
  clean(a, tol = 1e-10) {
    const r = a.map((c) => (Math.abs(c) < tol ? 0 : c));
    while (r.length > 1 && r[r.length - 1] === 0) r.pop();
    return r;
  },
};
function binom(n, k) { let r = 1; for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i; return r; }

function LP(nU) { return { base: [0], coef: Array.from({ length: nU }, () => [0]) }; }
function lpInt(lp) { return { base: P.int(lp.base), coef: lp.coef.map(P.int) }; }
function lpRow(lp, x) { return { c: P.eval(lp.base, x), row: lp.coef.map((p) => P.eval(p, x)) }; }

function solveLinear(A, b) {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    const scale = Math.max(1, ...M[piv].slice(0, n).map(Math.abs));
    if (Math.abs(M[piv][col]) < 1e-11 * scale) return null;
    [M[col], M[piv]] = [M[piv], M[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col] / M[col][col];
      if (f === 0) continue;
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}

function udlResultant(l) {
  const len = l.x2 - l.x1;
  const W = ((l.w1 + l.w2) / 2) * len;
  let xc;
  if (Math.abs(l.w1 + l.w2) < EPS) xc = l.x1 + len / 2;
  else xc = l.x1 + (len * (l.w1 + 2 * l.w2)) / (3 * (l.w1 + l.w2));
  return { W, xc, len };
}

function uniqSorted(vals) {
  const s = [...vals].sort((a, b) => a - b);
  const r = [];
  for (const v of s) if (!r.length || Math.abs(v - r[r.length - 1]) > 1e-7) r.push(v);
  return r;
}
const near = (a, b) => Math.abs(a - b) < 1e-7;
const clean0 = (v) => (Math.abs(v) < 1e-9 ? 0 : v);

// komponen beban terpusat
function pointComps(l) {
  const a = Number.isFinite(l.angle) ? l.angle : 90;
  const r = (a * Math.PI) / 180;
  return { Pv: clean0(l.P * Math.sin(r)), Ph: clean0(l.P * Math.cos(r)), angle: a };
}

// ---------- Validasi ----------
function validate(model) {
  const errs = [];
  const L = model.L;
  if (!(L > 0)) errs.push('Panjang balok harus lebih besar dari 0.');
  const inRange = (x) => x >= -EPS && x <= L + EPS;
  model.supports.forEach((s, i) => {
    if (!Number.isFinite(s.x) || !inRange(s.x)) errs.push(`Tumpuan ke-${i + 1}: posisi harus di antara 0 dan ${L} m.`);
  });
  const xs = model.supports.map((s) => s.x).sort((a, b) => a - b);
  for (let i = 1; i < xs.length; i++) if (near(xs[i], xs[i - 1])) errs.push('Dua tumpuan tidak boleh berada di posisi yang sama.');
  (model.hinges || []).forEach((h, i) => {
    if (!Number.isFinite(h) || h <= EPS || h >= L - EPS) errs.push(`Sendi gerber ke-${i + 1}: posisi harus di dalam balok (0 < x < ${L}).`);
    if (model.supports.some((s) => s.type === 'fixed' && near(s.x, h))) errs.push(`Sendi gerber ke-${i + 1} tidak boleh di tumpuan jepit.`);
  });
  model.loads.forEach((l, i) => {
    const n = `Beban ke-${i + 1}`;
    if (l.type === 'point' || l.type === 'moment') {
      if (!Number.isFinite(l.x) || !inRange(l.x)) errs.push(`${n}: posisi harus di antara 0 dan ${L} m.`);
      const v = l.type === 'point' ? l.P : l.M;
      if (!Number.isFinite(v)) errs.push(`${n}: nilai beban belum diisi.`);
      if (l.type === 'point' && l.angle !== undefined && !Number.isFinite(l.angle)) errs.push(`${n}: sudut beban belum diisi.`);
    } else if (l.type === 'udl') {
      if (![l.x1, l.x2, l.w1, l.w2].every(Number.isFinite)) errs.push(`${n}: data beban merata belum lengkap.`);
      else if (!(l.x2 - l.x1 > 1e-7)) errs.push(`${n}: posisi akhir harus lebih besar dari posisi awal.`);
      else if (!inRange(l.x1) || !inRange(l.x2)) errs.push(`${n}: beban harus berada di dalam balok (0 – ${L} m).`);
    }
  });
  if (model.indirect && model.indirect.enabled) {
    const nd = uniqSorted((model.indirect.nodes || []).filter(Number.isFinite));
    if (nd.length < 2) errs.push('Muatan tak langsung: minimal dua gelagar melintang.');
    else {
      if (nd.some((x) => !inRange(x))) errs.push('Muatan tak langsung: posisi gelagar melintang harus di dalam balok.');
      const lo = nd[0] - EPS, hi = nd[nd.length - 1] + EPS;
      model.loads.forEach((l, i) => {
        const xs2 = l.type === 'udl' ? [l.x1, l.x2] : [l.x];
        if (xs2.some((x) => x < lo || x > hi)) errs.push(`Beban ke-${i + 1} berada di luar gelagar melintang (${nd[0]} – ${nd[nd.length - 1]} m).`);
      });
    }
  }
  return errs;
}

// ---------- Label titik penting ----------
const LETTERS = 'ABCDEFGHIJKLMNOPQRTUVWYZ'; // tanpa S (dipakai sendi gerber) dan X
function pointLabels(L, supports, hinges, otherXs) {
  const labels = [];
  const used = new Set();
  let li = 0;
  const nextLetter = () => { while (li < LETTERS.length && used.has(LETTERS[li])) li++; return LETTERS[li++] || `T${li}`; };
  [...supports].sort((a, b) => a.x - b.x).forEach((s) => { const l = nextLetter(); used.add(l); labels.push({ x: s.x, label: l, kind: 'support' }); });
  [...hinges].sort((a, b) => a - b).forEach((h, i) => labels.push({ x: h, label: `S${i + 1}`, kind: 'hinge' }));
  uniqSorted(otherXs).forEach((x) => {
    if (labels.some((q) => near(q.x, x))) return;
    labels.push({ x, label: nextLetter(), kind: 'point' });
  });
  labels.sort((a, b) => a.x - b.x);
  return labels;
}

// ---------- Muatan tak langsung ----------
function indirectTransform(model) {
  const nodes = uniqSorted(model.indirect.nodes.filter(Number.isFinite));
  const panels = [];
  for (let k = 0; k < nodes.length - 1; k++) panels.push({ a: nodes[k], b: nodes[k + 1], items: [], Pa: 0, Pb: 0 });
  const nodeLoad = nodes.map(() => 0);
  const direct = nodes.map(() => []); // beban tepat di atas gelagar melintang
  const horiz = [];
  const panelOf = (x) => {
    for (let k = 0; k < panels.length; k++) if (x > panels[k].a + EPS && x < panels[k].b - EPS) return k;
    return -1;
  };
  model.loads.forEach((l) => {
    if (l.type === 'point') {
      const { Pv, Ph } = pointComps(l);
      if (Math.abs(Ph) > EPS) horiz.push({ type: 'point', x: l.x, P: Ph, angle: 0, label: l.label, fromIndirect: true });
      if (Math.abs(Pv) < EPS) return;
      const ni = nodes.findIndex((x) => near(x, l.x));
      if (ni >= 0) { nodeLoad[ni] += Pv; direct[ni].push({ label: l.label, v: Pv }); return; }
      const k = panelOf(l.x); const p = panels[k];
      p.items.push({ kind: 'P', label: l.label, F: Pv, x: l.x });
    } else if (l.type === 'moment') {
      let k = panelOf(l.x);
      if (k < 0) { k = Math.min(panels.length - 1, Math.max(0, nodes.findIndex((x) => near(x, l.x)))); }
      panels[k].items.push({ kind: 'M', label: l.label, M: l.M, x: l.x });
    } else if (l.type === 'udl') {
      panels.forEach((p) => {
        const s = Math.max(p.a, l.x1), e = Math.min(p.b, l.x2);
        if (e - s < 1e-7) return;
        const k = (l.w2 - l.w1) / (l.x2 - l.x1);
        const w1 = l.w1 + k * (s - l.x1), w2 = l.w1 + k * (e - l.x1);
        const r = udlResultant({ x1: s, x2: e, w1, w2 });
        p.items.push({ kind: 'Q', label: l.label, F: r.W, x: r.xc, s, e, w1, w2 });
      });
    }
  });
  panels.forEach((p, k) => {
    const len = p.b - p.a;
    let mA = 0, mB = 0; // momen terhadap a dan b (searah jarum jam +) untuk beban
    p.items.forEach((it) => {
      if (it.kind === 'M') { mA += it.M; mB += it.M; }
      else { mA += it.F * (it.x - p.a); mB += it.F * (it.x - p.b); }
    });
    // ΣM_a = 0: mA − Pb·len = 0 ; ΣM_b = 0: mB + Pa·len = 0
    p.Pb = clean0(mA / len);
    p.Pa = clean0(-mB / len);
    p.mA = mA; p.mB = mB; p.len = len;
    nodeLoad[k] += p.Pa;
    nodeLoad[k + 1] += p.Pb;
  });
  return { nodes, panels, nodeLoad: nodeLoad.map(clean0), direct, horiz };
}

// ---------- Solver utama ----------
function solve(modelIn, opts = {}) {
  const model = JSON.parse(JSON.stringify(modelIn));
  model.hinges = (model.hinges || []).filter((h) => h !== null && h !== '');
  const errors = validate(model);
  if (errors.length) return { ok: false, errors };
  const L = model.L;
  const hinges = uniqSorted(model.hinges);

  // label beban asli
  let np = 0, nq = 0, nm = 0;
  const origLoads = model.loads.map((l, i) => {
    const o = { ...l, inputIndex: i };
    if (l.type === 'point') { o.label = `P${++np}`; Object.assign(o, pointComps(l)); }
    else if (l.type === 'udl') { o.label = `q${++nq}`; Object.assign(o, udlResultant(l)); o.Wlabel = `Q${nq}`; }
    else o.label = `M${++nm}`;
    return o;
  });

  // muatan tak langsung → beban titik pada gelagar induk
  let indirect = null;
  let loads = origLoads;
  if (model.indirect && model.indirect.enabled) {
    indirect = indirectTransform({ ...model, loads: origLoads });
    loads = [];
    indirect.nodes.forEach((x, k) => {
      if (Math.abs(indirect.nodeLoad[k]) > EPS) loads.push({ type: 'point', x, P: indirect.nodeLoad[k], angle: 90, Pv: indirect.nodeLoad[k], Ph: 0, nodeIndex: k });
    });
    indirect.horiz.forEach((h) => loads.push({ ...h, Pv: 0, Ph: h.P }));
  }

  const supports = model.supports.map((s, i) => ({ ...s, inputIndex: i })).sort((a, b) => a.x - b.x);

  // titik-titik penting & label
  const keyXs = [0, L];
  loads.forEach((l) => { if (l.type === 'udl') keyXs.push(l.x1, l.x2); else keyXs.push(l.x); });
  if (indirect) indirect.nodes.forEach((x) => keyXs.push(x));
  if (model.il && Number.isFinite(model.il.x)) keyXs.push(model.il.x);
  (opts.extraPoints || []).forEach((x) => keyXs.push(x));
  const labels = pointLabels(L, supports, hinges, keyXs.filter((x) => x >= -EPS && x <= L + EPS));
  const labelAt = (x) => { const q = labels.find((p) => near(p.x, x)); return q ? q.label : null; };
  supports.forEach((s) => { s.label = labelAt(s.x); });
  if (indirect) {
    loads.forEach((l) => { if (l.nodeIndex !== undefined) l.label = `P${labelAt(l.x)}`; });
    indirect.nodeLabels = indirect.nodes.map((x) => labelAt(x));
  }

  // reaksi yang dicari (vertikal + momen jepit)
  const unk = [];
  supports.forEach((s, si) => {
    unk.push({ kind: 'R', si, x: s.x, label: `V${s.label}` });
    if (s.type === 'fixed') unk.push({ kind: 'Mr', si, x: s.x, label: `M${s.label}` });
  });
  const r = unk.length;
  const degree = r - 2 - hinges.length;
  if (r < 2 || degree < 0) {
    return { ok: false, errors: [r < 2 ? 'Struktur labil: tambahkan tumpuan. Minimal sendi + rol, atau satu jepit.' : 'Struktur labil: jumlah sendi gerber terlalu banyak untuk tumpuan yang ada.'] };
  }

  // segmen
  const bp = uniqSorted([...labels.map((q) => q.x), ...hinges].map((x) => Math.min(L, Math.max(0, x))));
  const segs = [];
  for (let i = 0; i < bp.length - 1; i++) segs.push({ a: bp[i], b: bp[i + 1], la: labelAt(bp[i]), lb: labelAt(bp[i + 1]) });
  const n = segs.length;
  const nU = r + 2 * n;

  segs.forEach((sg, si) => {
    const V = LP(nU), M = LP(nU);
    const a = sg.a;
    for (const l of loads) {
      if (l.type === 'point' && l.x <= a + EPS) {
        V.base = P.add(V.base, [-l.Pv]);
        M.base = P.add(M.base, P.scale(P.shiftPow(l.x, 1), -l.Pv));
      } else if (l.type === 'moment' && l.x <= a + EPS) {
        M.base = P.add(M.base, [l.M]);
      } else if (l.type === 'udl') {
        if (l.x2 <= a + EPS) {
          V.base = P.add(V.base, [-l.W]);
          M.base = P.add(M.base, P.scale(P.shiftPow(l.xc, 1), -l.W));
        } else if (l.x1 <= a + EPS) {
          const k = (l.w2 - l.w1) / (l.x2 - l.x1);
          V.base = P.add(V.base, P.add(P.scale(P.shiftPow(l.x1, 1), -l.w1), P.scale(P.shiftPow(l.x1, 2), -k / 2)));
          M.base = P.add(M.base, P.add(P.scale(P.shiftPow(l.x1, 2), -l.w1 / 2), P.scale(P.shiftPow(l.x1, 3), -k / 6)));
        }
      }
    }
    unk.forEach((u, j) => {
      if (u.x <= a + EPS) {
        if (u.kind === 'R') { V.coef[j] = P.add(V.coef[j], [1]); M.coef[j] = P.add(M.coef[j], P.shiftPow(u.x, 1)); }
        else M.coef[j] = P.add(M.coef[j], [1]);
      }
    });
    const th = lpInt(M);
    const c1 = r + 2 * si, c2 = r + 2 * si + 1;
    th.coef[c1] = P.add(th.coef[c1], [1]);
    const y = lpInt(th);
    y.coef[c2] = P.add(y.coef[c2], [1]);
    Object.assign(sg, { Vlp: V, Mlp: M, thlp: th, ylp: y, c1, c2 });
  });

  const A = [], b = [];
  const push = (row, c) => { A.push(row); b.push(-c); };
  {
    const row = new Array(nU).fill(0);
    unk.forEach((u, j) => { if (u.kind === 'R') row[j] = 1; });
    let c = 0;
    loads.forEach((l) => { if (l.type === 'point') c -= l.Pv; else if (l.type === 'udl') c -= l.W; });
    push(row, c);
  }
  {
    const row = new Array(nU).fill(0);
    unk.forEach((u, j) => { row[j] = u.kind === 'R' ? -u.x : 1; });
    let c = 0;
    loads.forEach((l) => {
      if (l.type === 'point') c += l.Pv * l.x;
      else if (l.type === 'udl') c += l.W * l.xc;
      else c += l.M;
    });
    push(row, c);
  }
  const addCond = (lp, x) => { const { c, row } = lpRow(lp, x); push(row, c); };
  const addDiff = (lp1, lp2, x) => {
    const e1 = lpRow(lp1, x), e2 = lpRow(lp2, x);
    push(e1.row.map((v, i) => v - e2.row[i]), e1.c - e2.c);
  };
  for (let i = 0; i < n - 1; i++) {
    const x = segs[i].b;
    if (hinges.some((h) => near(h, x))) addCond(segs[i].Mlp, x); // sendi: M = 0
    else addDiff(segs[i].thlp, segs[i + 1].thlp, x);
    addDiff(segs[i].ylp, segs[i + 1].ylp, x);
  }
  const segAt = (x) => { for (let i = 0; i < n; i++) if (x >= segs[i].a - EPS && x <= segs[i].b + EPS) return i; return n - 1; };
  supports.forEach((s) => {
    const si = segAt(s.x);
    addCond(segs[si].ylp, s.x);
    if (s.type === 'fixed') addCond(segs[si].thlp, s.x);
  });

  const u = solveLinear(A, b);
  if (!u || u.some((v) => !Number.isFinite(v))) {
    return { ok: false, errors: ['Struktur labil (sistem persamaan singular). Periksa susunan tumpuan dan sendi.'] };
  }

  // reaksi horizontal
  const Hsum = loads.reduce((s, l) => s + (l.type === 'point' ? l.Ph || 0 : 0), 0);
  const hSupports = supports.filter((s) => s.type === 'pin' || s.type === 'fixed');
  const warnings = [];
  if (Math.abs(Hsum) > 1e-9 && !hSupports.length) {
    return { ok: false, errors: ['Struktur labil arah horizontal: ada beban miring tetapi tidak ada tumpuan sendi/jepit.'] };
  }
  supports.forEach((s) => { s.H = 0; });
  if (hSupports.length) {
    hSupports[0].H = clean0(-Hsum);
    if (hSupports.length > 1 && Math.abs(Hsum) > 1e-9) warnings.push(`Ada lebih dari satu tumpuan yang menahan gaya horizontal; seluruh gaya horizontal dianggap ditahan tumpuan ${hSupports[0].label}.`);
  }
  if (!hSupports.length) warnings.push('Tidak ada tumpuan sendi/jepit: balok labil terhadap gaya horizontal. Hasil tetap valid karena tidak ada beban horizontal.');

  const reactions = unk.map((un, j) => ({ ...un, value: clean0(u[j]), support: supports[un.si] }));
  supports.forEach((s, si) => {
    s.R = reactions.find((q) => q.kind === 'R' && q.si === si).value;
    const m = reactions.find((q) => q.kind === 'Mr' && q.si === si);
    s.Mr = m ? m.value : 0;
  });

  const numeric = (lp) => {
    let p = lp.base.slice();
    lp.coef.forEach((cp, j) => { p = P.add(p, P.scale(cp, u[j])); });
    return P.clean(p, 1e-12);
  };
  segs.forEach((sg) => {
    sg.V = numeric(sg.Vlp);
    sg.M = numeric(sg.Mlp);
    sg.EIth = numeric(sg.thlp);
    sg.EIy = numeric(sg.ylp);
    sg.C1 = u[sg.c1];
    sg.C2 = u[sg.c2];
    // gaya normal (tarik +): N = −Σ gaya horizontal di kiri
    let hl = 0;
    loads.forEach((l) => { if (l.type === 'point' && l.x <= sg.a + EPS) hl += l.Ph || 0; });
    supports.forEach((s) => { if (s.x <= sg.a + EPS) hl += s.H; });
    sg.N = [clean0(-hl)];
    delete sg.Vlp; delete sg.Mlp; delete sg.thlp; delete sg.ylp;
  });

  const E = model.E, I = model.I;
  const EI = Number.isFinite(E) && Number.isFinite(I) && E > 0 && I > 0 ? E * I * 1e-9 : null;

  const res = {
    ok: true, model, L, supports, loads, origLoads, indirect, hinges, labels, reactions, segs, EI,
    degree, determinate: degree === 0,
    eqCount: A.length, unkCount: nU,
    Hsum, warnings,
    unit: model.unit || 'kN',
  };
  res.labelAt = labelAt;
  res.at = (x, side) => valuesAt(res, x, side);
  if (!opts.lite) res.extremes = extremes(segs, EI);
  return res;
}

function segIndexAt(segs, x, side) {
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (side === 'L' ? (x > s.a + EPS && x <= s.b + EPS) : (x >= s.a - EPS && x < s.b - EPS)) return i;
  }
  return side === 'L' ? 0 : segs.length - 1;
}

function valuesAt(res, x, side = 'R') {
  const i = segIndexAt(res.segs, x, side);
  const s = res.segs[i];
  const out = { x, V: P.eval(s.V, x), M: P.eval(s.M, x), N: s.N[0], EIth: P.eval(s.EIth, x), EIy: P.eval(s.EIy, x) };
  if (res.EI) { out.th = out.EIth / res.EI; out.y = out.EIy / res.EI; }
  return out;
}

function realRoots(p, a, b, N = 200) {
  const roots = [];
  let x0 = a, f0 = P.eval(p, a);
  for (let k = 1; k <= N; k++) {
    const x1 = a + ((b - a) * k) / N, f1 = P.eval(p, x1);
    if (f0 === 0) roots.push(x0);
    else if (f0 * f1 < 0) {
      let lo = x0, hi = x1, flo = f0;
      for (let it = 0; it < 80; it++) {
        const mid = (lo + hi) / 2, fm = P.eval(p, mid);
        if (flo * fm <= 0) hi = mid; else { lo = mid; flo = fm; }
      }
      roots.push((lo + hi) / 2);
    }
    x0 = x1; f0 = f1;
  }
  return roots.filter((x) => x > a + 1e-9 && x < b - 1e-9);
}

function extremes(segs, EI) {
  const best = {
    Vmax: { v: -Infinity }, Vmin: { v: Infinity },
    Mmax: { v: -Infinity }, Mmin: { v: Infinity },
    ymax: { v: -Infinity }, ymin: { v: Infinity },
    Nmax: { v: -Infinity }, Nmin: { v: Infinity },
  };
  const upd = (key, v, x, cmp) => { if (cmp(v, best[key].v)) best[key] = { v, x }; };
  const gt = (a, b) => a > b + 1e-12, lt = (a, b) => a < b - 1e-12;
  segs.forEach((s) => {
    [s.a, s.b, ...realRoots(P.der(s.V), s.a, s.b)].forEach((x) => { const v = P.eval(s.V, x); upd('Vmax', v, x, gt); upd('Vmin', v, x, lt); });
    s.Vzero = realRoots(s.V, s.a, s.b);
    [s.a, s.b, ...s.Vzero].forEach((x) => { const v = P.eval(s.M, x); upd('Mmax', v, x, gt); upd('Mmin', v, x, lt); });
    [s.a, s.b, ...realRoots(s.EIth, s.a, s.b)].forEach((x) => { const v = P.eval(s.EIy, x); upd('ymax', v, x, gt); upd('ymin', v, x, lt); });
    upd('Nmax', s.N[0], s.a, gt); upd('Nmin', s.N[0], s.a, lt);
  });
  for (const k of Object.keys(best)) best[k].v = clean0(best[k].v);
  if (EI) { best.ymax.y = best.ymax.v / EI; best.ymin.y = best.ymin.v / EI; }
  return best;
}

function sample(res, perSeg = 60) {
  const out = [];
  res.segs.forEach((s) => {
    for (let k = 0; k <= perSeg; k++) {
      const x = s.a + ((s.b - s.a) * k) / perSeg;
      const p = { x, V: P.eval(s.V, x), M: P.eval(s.M, x), N: s.N[0], EIy: P.eval(s.EIy, x), EIth: P.eval(s.EIth, x) };
      if (res.EI) { p.y = p.EIy / res.EI; p.th = p.EIth / res.EI; }
      out.push(p);
    }
  });
  return out;
}

export { solve, sample, udlResultant, pointComps, P as poly, valuesAt, solveLinear, uniqSorted };
