/*
 * Statika — langkah perhitungan struktur 2D (portal, batang miring, rangka batang).
 */
import * as F_mod from './format.js';
import * as FS_mod from './frame.js';
import * as BS_mod from './solver.js';
  const F = F_mod;
  const FS = FS_mod;
  const BS = BS_mod;
const Pl = BS.poly;
const { fmt, fp, sub, xm, fmtPoly, joinTerms, term, eq, note } = F;
const EPS = 1e-9;

const typeName = { pin: 'Sendi', roller: 'Rol (reaksi vertikal)', rollerH: 'Rol (reaksi horizontal)', fixed: 'Jepit' };

function acute(angle) {
  let b = ((angle % 360) + 360) % 360;
  if (b > 180) b -= 180;
  if (b > 90) b = 180 - b;
  return Math.round(b * 1000) / 1000;
}

// ---------- gaya luar sebagai daftar komponen ----------
function externalForces(res, filter) {
  const list = [];
  const inc = filter || { nodes: null, members: null };
  res.model.nodeLoads.forEach((l, i) => {
    if (inc.nodes && !inc.nodes.has(l.node)) return;
    const nd = res.nodeById(l.node);
    const lab = `P${i + 1}`;
    const ang = Number.isFinite(l.angle) ? l.angle : 90;
    const ac = acute(ang);
    if (Math.abs(l.Fx) > 1e-12) list.push({ kind: 'Fx', v: l.Fx, x: nd.x, y: nd.y, text: ac === 0 ? fmt(Math.abs(l.Fx)) : `${fmt(l.P)} cos${fmt(ac)}°`, name: sub(lab) });
    if (Math.abs(l.Fy) > 1e-12) list.push({ kind: 'Fy', v: l.Fy, x: nd.x, y: nd.y, text: ac === 90 ? fmt(Math.abs(l.Fy)) : `${fmt(l.P)} sin${fmt(ac)}°`, name: sub(lab) });
    if (Math.abs(l.M || 0) > 1e-12) list.push({ kind: 'C', v: l.M, text: fmt(Math.abs(l.M)), name: `M${i + 1}` });
  });
  res.members.forEach((mb) => {
    if (inc.members && !inc.members.has(mb.mi)) return;
    mb.loads.forEach((l, k) => {
      const name = `Q<sub>${mb.label}${mb.loads.length > 1 ? `,${k + 1}` : ''}</sub>`;
      if (Math.abs(l.Fx) > 1e-12) list.push({ kind: 'Fx', v: l.Fx, x: l.point[0], y: l.point[1], text: fmt(Math.abs(l.Fx)), name });
      if (Math.abs(l.Fy) > 1e-12) list.push({ kind: 'Fy', v: l.Fy, x: l.point[0], y: l.point[1], text: fmt(Math.abs(l.Fy)), name });
    });
  });
  return list;
}

// momen searah jarum jam terhadap (xo, yo)
function cwMoment(f, xo, yo) {
  if (f.kind === 'C') return f.v;
  if (f.kind === 'Fx') return f.v * (f.y - yo);
  return -f.v * (f.x - xo);
}
function momentTerms(list, xo, yo) {
  const t = [];
  let sum = 0;
  list.forEach((f) => {
    const m = cwMoment(f, xo, yo);
    if (Math.abs(m) < 1e-12) return;
    sum += m;
    if (f.kind === 'C') t.push(term(m, f.text));
    else {
      const arm = f.kind === 'Fx' ? Math.abs(f.y - yo) : Math.abs(f.x - xo);
      t.push(term(m, `${f.text}·${fmt(arm)}`));
    }
  });
  return { t, sum };
}

// reaksi yang dicari
function unknownsOf(res) {
  const u = [];
  res.supports.forEach((s) => {
    const nd = s.nodeObj;
    if (s.dofs.includes(0)) u.push({ kind: 'H', s, x: nd.x, y: nd.y, label: `H${s.node}`, value: s.H });
    if (s.dofs.includes(1)) u.push({ kind: 'V', s, x: nd.x, y: nd.y, label: `V${s.node}`, value: s.V });
    if (s.dofs.includes(2)) u.push({ kind: 'M', s, x: nd.x, y: nd.y, label: `M${s.node}`, value: s.M });
  });
  return u;
}
function unkMomentCoef(u, xo, yo) {
  if (u.kind === 'H') return u.y - yo;
  if (u.kind === 'V') return -(u.x - xo);
  return 1;
}

// komponen struktur di satu sisi sendi
function hingeSides(res, nodeId) {
  const others = res.members.filter((mb) => mb.i !== nodeId || mb.j !== nodeId);
  const parent = {};
  const find = (a) => (parent[a] === undefined || parent[a] === a ? (parent[a] = a) : (parent[a] = find(parent[a])));
  const union = (a, b) => { parent[find(a)] = find(b); };
  res.nodes.forEach((n) => { if (n.id !== nodeId) find(n.id); });
  others.forEach((mb) => { if (mb.i !== nodeId && mb.j !== nodeId) union(mb.i, mb.j); });
  const groups = {};
  res.members.forEach((mb) => {
    const o = mb.i === nodeId ? mb.j : mb.j === nodeId ? mb.i : mb.i;
    const g = find(o);
    (groups[g] = groups[g] || { nodes: new Set(), members: new Set() }).members.add(mb.mi);
  });
  res.nodes.forEach((n) => { if (n.id !== nodeId) { const g = find(n.id); if (groups[g]) groups[g].nodes.add(n.id); } });
  const list = Object.values(groups).filter((g) => g.members.size);
  list.forEach((g) => { const xs = [...g.nodes].map((id) => res.nodeById(id).x); g.cx = xs.reduce((a, b) => a + b, 0) / xs.length; });
  return list.sort((a, b) => a.cx - b.cx);
}

function dirV(v) { return v >= 0 ? '(↑)' : '(↓)'; }
function dirH(v) { return v >= 0 ? '(→)' : '(←)'; }

// ---------- reaksi ----------
function reactionsHtml(res, U) {
  const ext = externalForces(res);
  const unk = unknownsOf(res);
  let h = '';
  const sx = ext.filter((f) => f.kind === 'Fx');
  const sy = ext.filter((f) => f.kind === 'Fy');
  const sumX = sx.reduce((s, f) => s + f.v, 0), sumY = sy.reduce((s, f) => s + f.v, 0);
  const Hs = unk.filter((u) => u.kind === 'H'), Vs = unk.filter((u) => u.kind === 'V'), Ms = unk.filter((u) => u.kind === 'M');
  const classic = unk.length === 3 && Hs.length === 1 && Vs.length === 2 && Hs[0].s === Vs[0].s || (unk.length === 3 && Hs.length === 1 && Vs.length === 2 && Hs[0].s === Vs[1].s);
  if (classic) {
    const Hu = Hs[0];
    const A = Vs.find((v) => v.s === Hu.s), B = Vs.find((v) => v.s !== Hu.s);
    // ΣH
    h += '<p><b>ΣH = 0</b></p>';
    h += eq(`${sub(Hu.label)} ${sx.map((f) => term(f.v, f.text)).join(' ')} = 0 → ${sub(Hu.label)} = <b>${fmt(Hu.value)} ${U.F}</b> ${Hu.value < -1e-12 ? `→ arah sebenarnya ke kiri (←)` : dirH(Hu.value)}`);
    // ΣM_A → VB
    const mA = momentTerms(ext, A.x, A.y);
    const cB = unkMomentCoef(B, A.x, A.y);
    h += `<p><b>ΣM<sub>${A.s.node}</sub> = 0</b> (searah jarum jam +)</p>`;
    h += eq(`${joinTerms([...mA.t, term(cB, `${sub(B.label)}·${fmt(Math.abs(cB))}`)])} = 0`);
    h += eq(`${sub(B.label)} = ${fmt(mA.sum)} / ${fmt(-cB)} = <b>${fmt(B.value)} ${U.F}</b> ${dirV(B.value)}`);
    // ΣM_B → VA
    const mB = momentTerms(ext, B.x, B.y);
    const cA = unkMomentCoef(A, B.x, B.y);
    const cH = unkMomentCoef(Hu, B.x, B.y);
    const hTerm = Math.abs(cH) > 1e-12 ? [term(cH * Hu.value, `${fp(Hu.value)}·${fmt(Math.abs(cH))}`)] : [];
    h += `<p><b>ΣM<sub>${B.s.node}</sub> = 0</b></p>`;
    h += eq(`${joinTerms([term(cA, `${sub(A.label)}·${fmt(Math.abs(cA))}`), ...hTerm, ...mB.t])} = 0`);
    h += eq(`${sub(A.label)} = ${fmt(mB.sum + cH * Hu.value)} / ${fmt(-cA)} = <b>${fmt(A.value)} ${U.F}</b> ${dirV(A.value)}`);
    // ΣV kontrol
    h += '<p><b>ΣV = 0</b> (kontrol)</p>';
    h += eq(`${sub(A.label)} + ${sub(B.label)} = ${sy.map((f) => (f.v < 0 ? f.text : `(−${f.text})`)).join(' + ') || '0'}`);
    h += eq(`${fmt(A.value)} + ${fp(B.value)} = ${fmt(-sumY)} → ${fmt(A.value + B.value)} = ${fmt(-sumY)} ${Math.abs(A.value + B.value + sumY) < 1e-6 * Math.max(1, Math.abs(sumY)) ? '(ok)' : ''}`);
    return h;
  }
  // umum: susun persamaan
  const eqs = [];
  const A = res.supports[0].nodeObj;
  const mk = (title, coefFn, consts) => ({ title, coefs: unk.map(coefFn), c: consts });
  eqs.push(mk('ΣH = 0', (u) => (u.kind === 'H' ? 1 : 0), sumX));
  eqs.push(mk('ΣV = 0', (u) => (u.kind === 'V' ? 1 : 0), sumY));
  const mA = momentTerms(ext, A.x, A.y);
  eqs.push(mk(`ΣM<sub>${A.id}</sub> = 0`, (u) => unkMomentCoef(u, A.x, A.y), mA.sum));
  if (res.supports.length > 1) {
    const B = res.supports[1].nodeObj;
    const mB = momentTerms(ext, B.x, B.y);
    eqs.push(mk(`ΣM<sub>${B.id}</sub> = 0`, (u) => unkMomentCoef(u, B.x, B.y), mB.sum));
  }
  res.nodes.filter((n) => n.hinge).forEach((n) => {
    const sides = hingeSides(res, n.id);
    sides.forEach((g, gi) => {
      const ext2 = externalForces(res, g);
      const m = momentTerms(ext2, n.x, n.y);
      const side = sides.length === 2 ? (gi === 0 ? 'kiri' : 'kanan') : `bagian ${gi + 1}`;
      eqs.push(mk(`ΣM<sub>${n.id}</sub> ${side} = 0`, (u) => (g.nodes.has(u.s.node) ? unkMomentCoef(u, n.x, n.y) : 0), m.sum));
    });
  });
  h += '<p>Reaksi dicari dari persamaan keseimbangan seluruh struktur' + (res.nodes.some((n) => n.hinge) ? ' dan syarat momen = 0 di sendi (ditinjau bagian kiri/kanan sendi)' : '') + ':</p>';
  let k = 1;
  eqs.forEach((e) => {
    const lhs = e.coefs.map((c, i) => (Math.abs(c) > 1e-12 ? term(c, `${Math.abs(Math.abs(c) - 1) < 1e-12 ? '' : fmt(Math.abs(c))}${sub(unk[i].label)}`) : null)).filter(Boolean);
    if (!lhs.length) return;
    h += `<p><b>${e.title}</b></p>` + eq(`${joinTerms(lhs)} = ${fmt(-e.c)} &nbsp; … (${k++})`);
  });
  h += '<p>Eliminasi/substitusi persamaan di atas menghasilkan:</p>';
  h += eq(unk.map((u) => `${sub(u.label)} = <b>${fmt(u.value)} ${u.kind === 'M' ? U.M : U.F}</b> ${u.kind === 'H' ? dirH(u.value) : u.kind === 'V' ? dirV(u.value) : u.value >= 0 ? '(↻)' : '(↺)'}`).join(' &nbsp; '));
  // kontrol
  const sv = Vs.reduce((s, u) => s + u.value, 0) + sumY;
  const shh = Hs.reduce((s, u) => s + u.value, 0) + sumX;
  h += `<p><b>Kontrol</b>: ΣV = ${Vs.map((u) => fmt(u.value)).join(' + ')} − ${fmt(-sumY)} = ${fmt(sv)} ${Math.abs(sv) < 1e-6 ? '(ok)' : ''}; ΣH = ${fmt(shh)} ${Math.abs(shh) < 1e-6 ? '(ok)' : ''}</p>`;
  return h;
}

// ---------- gaya dalam batang ----------
// titik tinjau dalam koordinat global v (x atau y): ujung + bilangan bulat di antaranya
function samplePoints(lo, hi) {
  const span = hi - lo;
  const step = span > 8 ? Math.ceil(span / 8) : 1;
  const pts = [lo];
  for (let v = Math.floor(lo / step + 1e-9) * step + step; v < hi - 1e-9; v += step) if (v > lo + 1e-9) pts.push(Math.round(v * 1e9) / 1e9);
  pts.push(hi);
  return pts;
}

// p(t) dengan t = (v − v0)/κ  →  polinom dalam v
function compose(p, v0, k) {
  let r = [0];
  p.forEach((a, n) => { if (a) r = Pl.add(r, Pl.scale(Pl.shiftPow(v0, n), a / Math.pow(k, n))); });
  return Pl.clean(r);
}

function memberTable(res, mb, U) {
  const c = mb.c, s = mb.s;
  const vertical = Math.abs(c) < 1e-9;
  const inclined = !vertical && Math.abs(s) > 1e-9;
  const v = vertical ? 'y' : 'x';
  const v0 = vertical ? mb.a.y : mb.a.x;
  const k = vertical ? (s > 0 ? 1 : -1) : c; // dv/dt
  const toV = (t) => v0 + t * k;
  const vm = (t) => xm(toV(t), v); // "(x − x0)" atau "x"
  const tanT = inclined ? s / c : 0;

  let h = `<div class="seg"><div class="seg-h">Batang ${mb.label} &nbsp;(ℓ = ${fmt(mb.L, 4)} m${inclined ? `, sin θ = ${fmt(Math.abs(s), 4)}, cos θ = ${fmt(Math.abs(c), 4)}` : vertical ? ', vertikal' : ', horizontal'})</div>`;
  if (inclined) {
    const dx = mb.b.x - mb.a.x, dy = mb.b.y - mb.a.y;
    h += `<p class="small">Panjang batang ℓ = √(${fmt(dx, 4)}² + ${fmt(Math.abs(dy), 4)}²) = ${fmt(mb.L, 4)} m adalah panjang miringnya. Interval di tabel memakai <b>proyeksi horizontal</b>: x dari ${fmt(mb.a.x, 4)} sampai ${fmt(mb.b.x, 4)} m (koordinat x global), dengan y − y<sub>${mb.i}</sub> = tan θ·(x − x<sub>${mb.i}</sub>) = ${fmt(tanT, 4)}·(x − x<sub>${mb.i}</sub>).</p>`;
  } else if (vertical) {
    h += `<p class="small">Batang tegak: y diukur dari dasar koordinat (y global), mulai titik ${mb.i} (y = ${fmt(mb.a.y, 4)}) sampai ${mb.j} (y = ${fmt(mb.b.y, 4)}).</p>`;
  } else {
    h += `<p class="small">x memakai koordinat x global, dari titik ${mb.i} (x = ${fmt(mb.a.x, 4)}) sampai ${mb.j} (x = ${fmt(mb.b.x, 4)}).</p>`;
  }
  // gaya di ujung awal
  const e = mb.end;
  const Fx = clean(e.Ni * c - e.Vi * s), Fy = clean(e.Ni * s + e.Vi * c);
  const Mi = clean(-e.Mi);
  h += `<p class="small">Gaya pada ujung ${mb.i} (resultan seluruh gaya di bagian struktur sebelum titik ${mb.i}): H<sub>${mb.i}</sub> = ${fmt(Fx)} ${U.F} ${dirH(Fx)}, V<sub>${mb.i}</sub> = ${fmt(Fy)} ${U.F} ${dirV(Fy)}, M<sub>${mb.i}</sub> = ${fmt(Mi)} ${U.M}.</p>`;
  if (inclined) {
    h += eq(`D<sub>${mb.i}</sub> = V·cos θ − H·sin θ = ${fp(Fy)}·${fp(c, 4)} − ${fp(Fx)}·${fp(s, 4)} = <b>${fmt(e.Vi)}</b> ${U.F}`);
    h += eq(`N<sub>${mb.i}</sub> = −(H·cos θ + V·sin θ) = −(${fp(Fx)}·${fp(c, 4)} + ${fp(Fy)}·${fp(s, 4)}) = <b>${fmt(-e.Ni)}</b> ${U.F}`);
  }
  mb.loads.forEach((l) => {
    const dirTxt = l.dir === 'perp' ? 'tegak lurus batang' : l.dir === 'horizontal' ? 'arah horizontal' : l.dir === 'gravityProj' ? 'vertikal, per meter proyeksi horizontal' : 'vertikal, per meter panjang batang';
    h += `<p class="small">Beban merata ${fmt(l.q1)}${Math.abs(l.q2 - l.q1) > 1e-9 ? ` → ${fmt(l.q2)}` : ''} ${U.q} (${dirTxt}) pada ${v} = ${fmt(toV(l.a), 4)} – ${fmt(toV(l.b), 4)} m.${inclined || l.dir !== 'gravity' ? ` Komponen tegak lurus batang = ${fmt(Math.abs(l.cn), 4)}·q, searah batang = ${fmt(Math.abs(l.ce), 4)}·q (per meter panjang batang).` : ''}${inclined && Math.abs(l.cn) > 1e-12 ? ` Dalam x horizontal, koefisien momennya ${fmt(Math.abs(l.cn), 4)}·q / cos²θ = ${fmt(Math.abs(l.cn * l.q1) / (c * c), 4)} ${U.q}.` : ''}</p>`;
  });
  h += `<div class="tblwrap"><table class="tbl force"><thead><tr><th>Interval</th><th>M<sub>${v}</sub> (${U.M})</th><th>D<sub>${v}</sub> (${U.F})</th><th>N<sub>${v}</sub> (${U.F})</th></tr></thead><tbody>`;
  const vi = xm(v0, v);
  const dyTxt = vertical ? vi : inclined ? `${fmt(Math.abs(tanT), 4)}·${vi}` : '';
  mb.segs.forEach((sg) => {
    const mt = [], vt = [], nt = [];
    if (Math.abs(Mi) > 1e-12) mt.push(term(Mi, fmt(Math.abs(Mi))));
    if (!vertical && Math.abs(Fy) > 1e-12) mt.push(term(Fy, `${fmt(Math.abs(Fy))}·${vi}`));
    if ((vertical || inclined) && Math.abs(Fx) > 1e-12) mt.push(term(-Fx * (vertical ? k : Math.sign(tanT)), `${fmt(Math.abs(Fx))}·${dyTxt}`));
    if (Math.abs(e.Vi) > 1e-12) vt.push(term(e.Vi, fmt(Math.abs(e.Vi))));
    if (Math.abs(e.Ni) > 1e-12) nt.push(term(-e.Ni, fmt(Math.abs(e.Ni))));
    mb.loads.forEach((l) => {
      const qn = l.cn, qe = l.ce;
      if (l.b <= sg.a + EPS) {
        if (Math.abs(qn) > 1e-12) { mt.push(term(qn, `${fmt(Math.abs((qn * l.W) / k))}·${vm(l.tc)}`)); vt.push(term(qn, fmt(Math.abs(qn * l.W)))); }
        if (Math.abs(qe) > 1e-12) nt.push(term(-qe, fmt(Math.abs(qe * l.W))));
      } else if (l.a <= sg.a + EPS) {
        const u = vm(l.a);
        const kq = l.k;
        if (Math.abs(qn) > 1e-12) {
          mt.push(term(qn, `½·${fmt(Math.abs((qn * l.q1) / (k * k)), 4)}·${u}<sup>2</sup>`));
          if (Math.abs(kq) > 1e-12) mt.push(term(qn * kq, `⅙·${fmt(Math.abs((qn * kq) / (k * k * k)), 4)}·${u}<sup>3</sup>`));
          vt.push(term(qn, `${fmt(Math.abs((qn * l.q1) / k), 4)}·${u}`));
          if (Math.abs(kq) > 1e-12) vt.push(term(qn * kq, `½·${fmt(Math.abs((qn * kq) / (k * k)), 4)}·${u}<sup>2</sup>`));
        }
        if (Math.abs(qe) > 1e-12) {
          nt.push(term(-qe, `${fmt(Math.abs((qe * l.q1) / k), 4)}·${u}`));
          if (Math.abs(kq) > 1e-12) nt.push(term(-qe * kq, `½·${fmt(Math.abs((qe * kq) / (k * k)), 4)}·${u}<sup>2</sup>`));
        }
      }
    });
    const M = compose(sg.M, v0, k), V = compose(sg.V, v0, k), N = compose(sg.N, v0, k);
    const va = toV(sg.a), vb = toV(sg.b);
    const lo = Math.min(va, vb), hi = Math.max(va, vb);
    const xs = samplePoints(lo, hi);
    const val = (p) => xs.map((x) => `${v} = ${fmt(x, 4)} → ${fmt(Pl.eval(p, x))}`).join('<br>');
    const Nconst = N.length <= 1;
    h += `<tr><td class="iv">${fmt(lo, 4)} ≤ ${v} ≤ ${fmt(hi, 4)}</td>
      <td><div class="ex">M<sub>${v}</sub> = ${joinTerms(mt)}${mt.length > 1 || mt.some((t) => /\(/.test(t)) ? `<br>= <b>${fmtPoly(M, v)}</b>` : ''}</div><div class="vals">${val(M)}</div></td>
      <td><div class="ex">D<sub>${v}</sub> = ${inclined ? '' : `dM<sub>${v}</sub>/d${v} = `}${joinTerms(vt)}${vt.length > 1 ? `<br>= <b>${fmtPoly(V, v)}</b>` : ''}</div><div class="vals">${val(V)}</div></td>
      <td><div class="ex">N<sub>${v}</sub> = ${joinTerms(nt)}${nt.length > 1 ? `<br>= <b>${fmtPoly(N, v)}</b>` : ''}</div>${!Nconst ? `<div class="vals">${val(N)}</div>` : `<div class="vals">${N[0] > 1e-9 ? '(tarik)' : N[0] < -1e-9 ? '(tekan)' : ''}</div>`}</td></tr>`;
  });
  h += '</tbody></table></div></div>';
  return h;
}
const clean = (v) => (Math.abs(v) < 1e-9 ? 0 : v);

// ---------- rangka batang: titik buhul ----------
function jointMethod(res, U) {
  const known = new Map(); // mi → S
  const extAt = (id) => {
    const nd = res.nodeById(id);
    let fx = 0, fy = 0;
    const items = [];
    res.model.nodeLoads.forEach((l, i) => { if (l.node === id) { fx += l.Fx; fy += l.Fy; if (Math.abs(l.Fx) > 1e-12) items.push({ v: l.Fx, ax: 'x', t: fmt(Math.abs(l.Fx)) }); if (Math.abs(l.Fy) > 1e-12) items.push({ v: l.Fy, ax: 'y', t: fmt(Math.abs(l.Fy)) }); } });
    res.supports.forEach((s) => {
      if (s.node !== id) return;
      if (s.dofs.includes(0)) { fx += s.H; items.push({ v: s.H, ax: 'x', t: `H<sub>${id}</sub>`, val: s.H }); }
      if (s.dofs.includes(1)) { fy += s.V; items.push({ v: s.V, ax: 'y', t: `V<sub>${id}</sub>`, val: s.V }); }
    });
    return { nd, fx, fy, items };
  };
  const incident = (id) => res.members.filter((m) => m.i === id || m.j === id).map((m) => {
    const other = m.i === id ? m.b : m.a;
    const nd = res.nodeById(id);
    const L = m.L;
    return { m, ux: (other.x - nd.x) / L, uy: (other.y - nd.y) / L };
  });
  const done = new Set();
  let h = note('Semua gaya batang dimisalkan <b>tarik</b> (menjauhi titik buhul). Hasil negatif berarti batang <b>tekan</b>. Titik buhul diselesaikan berurutan, selalu memilih titik dengan paling banyak dua gaya batang yang belum diketahui.');
  let guard = 0;
  while (done.size < res.nodes.length && guard++ < 200) {
    const cand = res.nodes.filter((n) => !done.has(n.id)).map((n) => ({ n, inc: incident(n.id), unk: incident(n.id).filter((q) => !known.has(q.m.mi)) }))
      .filter((c) => c.unk.length <= 2).sort((a, b) => a.unk.length - b.unk.length || a.n.x - b.n.x)[0];
    if (!cand) break;
    done.add(cand.n.id);
    if (!cand.unk.length && !cand.inc.length) continue;
    const ex = extAt(cand.n.id);
    const sN = (q) => sub(q.m.name);
    const sumKnown = (ax) => cand.inc.filter((q) => known.has(q.m.mi)).reduce((s, q) => s + known.get(q.m.mi) * (ax === 'x' ? q.ux : q.uy), 0);
    const termsFor = (ax) => {
      const t = [];
      ex.items.filter((i) => i.ax === ax).forEach((i) => t.push(i.val !== undefined ? term(1, `${i.t}`) : term(i.v, i.t)));
      cand.inc.forEach((q) => {
        const c = ax === 'x' ? q.ux : q.uy;
        if (Math.abs(c) < 1e-12) return;
        const cs = Math.abs(Math.abs(c) - 1) < 1e-12 ? '' : `·${fmt(Math.abs(c), 4)}`;
        if (known.has(q.m.mi)) t.push(term(c, `${fp(known.get(q.m.mi))}${cs}`));
        else t.push(term(c, `${sN(q)}${cs}`));
      });
      return t;
    };
    let blk = `<div class="seg"><div class="seg-h">Titik ${cand.n.id}</div>`;
    const exNum = (ax) => ex.items.filter((i) => i.ax === ax).map((i) => (i.val !== undefined ? `${sub(i.t.replace(/<\/?sub>/g, ''))} = ${fmt(i.val)}` : '')).filter(Boolean);
    const knownVals = [...exNum('x'), ...exNum('y')];
    if (knownVals.length) blk += `<p class="small">Reaksi: ${knownVals.join('; ')}</p>`;
    // persamaan
    const rows = ['y', 'x'].map((ax) => {
      const cs = cand.unk.map((q) => (ax === 'x' ? q.ux : q.uy));
      const c0 = (ax === 'x' ? ex.fx : ex.fy) + sumKnown(ax);
      return { ax, cs, c0 };
    });
    let solved = {};
    // satu-satu bila memungkinkan
    const order = rows.slice().sort((a, b) => a.cs.filter((c) => Math.abs(c) > 1e-12).length - b.cs.filter((c) => Math.abs(c) > 1e-12).length);
    order.forEach((r) => {
      const t = termsFor(r.ax);
      blk += `<p><b>Σ${r.ax === 'x' ? 'H' : 'V'} = 0</b></p>`;
      blk += eq(`${t.length ? joinTerms(t) : '0'} = 0`);
      const unknownIdx = r.cs.map((c, i) => (Math.abs(c) > 1e-12 && solved[i] === undefined ? i : -1)).filter((i) => i >= 0);
      if (unknownIdx.length === 1) {
        const i = unknownIdx[0];
        let rest = r.c0;
        r.cs.forEach((c, j) => { if (j !== i && solved[j] !== undefined) rest += c * solved[j]; });
        const v = clean(-rest / r.cs[i]);
        solved[i] = v;
        blk += eq(`${sN(cand.unk[i])} = <b>${fmt(v)} ${U.F}</b> ${v > 1e-9 ? '(tarik)' : v < -1e-9 ? '(tekan)' : '(batang nol)'}`);
      } else if (unknownIdx.length === 0 && r.cs.every((c, j) => Math.abs(c) < 1e-12 || solved[j] !== undefined)) {
        let tot = r.c0; r.cs.forEach((c, j) => { if (solved[j] !== undefined) tot += c * solved[j]; });
        blk += eq(`kontrol: ${fmt(tot)} = 0 ${Math.abs(tot) < 1e-6 ? '(ok)' : ''}`);
      }
    });
    // sisa: dua persamaan dua unknown
    const rem = cand.unk.map((q, i) => i).filter((i) => solved[i] === undefined);
    if (rem.length === 2) {
      const [i, j] = rem;
      const a11 = rows[0].cs[i], a12 = rows[0].cs[j], a21 = rows[1].cs[i], a22 = rows[1].cs[j];
      const b1 = -rows[0].c0, b2 = -rows[1].c0;
      const det = a11 * a22 - a12 * a21;
      const vi = clean((b1 * a22 - a12 * b2) / det), vj = clean((a11 * b2 - b1 * a21) / det);
      solved[i] = vi; solved[j] = vj;
      blk += eq(`Eliminasi kedua persamaan: ${sN(cand.unk[i])} = <b>${fmt(vi)} ${U.F}</b> ${vi > 1e-9 ? '(tarik)' : vi < -1e-9 ? '(tekan)' : '(batang nol)'}, ${sN(cand.unk[j])} = <b>${fmt(vj)} ${U.F}</b> ${vj > 1e-9 ? '(tarik)' : vj < -1e-9 ? '(tekan)' : '(batang nol)'}`);
    }
    cand.unk.forEach((q, i) => { if (solved[i] !== undefined) known.set(q.m.mi, solved[i]); });
    blk += '</div>';
    h += blk;
  }
  return h;
}

// ---------- rangka batang: Ritter ----------
function ritterCut(res, mb) {
  const mx = (mb.a.x + mb.b.x) / 2, my = (mb.a.y + mb.b.y) / 2;
  const angles = [90, 75, 105, 60, 120, 45, 135, 30, 150, 15, 165, 0];
  for (const ang of angles) {
    const d = [Math.cos((ang * Math.PI) / 180), Math.sin((ang * Math.PI) / 180)];
    const nrm = [-d[1], d[0]];
    const side = (p) => (p.x - mx) * nrm[0] + (p.y - my) * nrm[1];
    if (res.nodes.some((n) => Math.abs(side(n)) < 1e-6)) continue;
    const cut = res.members.filter((m) => side(m.a) * side(m.b) < 0);
    if (cut.length !== 3 || !cut.includes(mb)) continue;
    const others = cut.filter((m) => m !== mb);
    // titik potong garis kerja dua batang lain
    const [p, q] = others;
    const r1 = [p.b.x - p.a.x, p.b.y - p.a.y], r2 = [q.b.x - q.a.x, q.b.y - q.a.y];
    const den = r1[0] * r2[1] - r1[1] * r2[0];
    const leftNodes = new Set(res.nodes.filter((n) => side(n) > 0).map((n) => n.id));
    const leftX = res.nodes.filter((n) => side(n) > 0).reduce((s, n) => s + n.x, 0) / Math.max(1, leftNodes.size);
    const rightX = res.nodes.filter((n) => side(n) < 0).reduce((s, n) => s + n.x, 0) / Math.max(1, res.nodes.length - leftNodes.size);
    const keep = leftX <= rightX ? leftNodes : new Set(res.nodes.filter((n) => side(n) < 0).map((n) => n.id));
    if (Math.abs(den) < 1e-9) return { mb, parallel: true, others, keep, dir: r1 };
    const t = ((q.a.x - p.a.x) * r2[1] - (q.a.y - p.a.y) * r2[0]) / den;
    const O = { x: p.a.x + r1[0] * t, y: p.a.y + r1[1] * t };
    return { mb, O, others, keep };
  }
  return null;
}

function ritterHtml(res, U, mb) {
  const cut = ritterCut(res, mb);
  if (!cut) return `<p class="small">Batang ${sub(mb.name)}: tidak ditemukan potongan Ritter yang memotong tepat tiga batang; gunakan hasil titik buhul.</p>`;
  const nodesIn = cut.keep;
  const ext = [];
  res.model.nodeLoads.forEach((l) => {
    if (!nodesIn.has(l.node)) return;
    const nd = res.nodeById(l.node);
    if (Math.abs(l.Fx) > 1e-12) ext.push({ kind: 'Fx', v: l.Fx, x: nd.x, y: nd.y, text: fmt(Math.abs(l.Fx)) });
    if (Math.abs(l.Fy) > 1e-12) ext.push({ kind: 'Fy', v: l.Fy, x: nd.x, y: nd.y, text: fmt(Math.abs(l.Fy)) });
  });
  res.supports.forEach((s) => {
    if (!nodesIn.has(s.node)) return;
    const nd = s.nodeObj;
    if (s.dofs.includes(0) && Math.abs(s.H) > 1e-12) ext.push({ kind: 'Fx', v: s.H, x: nd.x, y: nd.y, text: `${fmt(Math.abs(s.H))}` });
    if (s.dofs.includes(1) && Math.abs(s.V) > 1e-12) ext.push({ kind: 'Fy', v: s.V, x: nd.x, y: nd.y, text: `${fmt(Math.abs(s.V))}` });
  });
  const own = nodesIn.has(mb.i) ? mb.a : mb.b;
  const other = own === mb.a ? mb.b : mb.a;
  const u = [(other.x - own.x) / mb.L, (other.y - own.y) / mb.L];
  const names = cut.others.map((m) => sub(m.name)).join(' dan ');
  let h = `<div class="seg"><div class="seg-h">Batang ${sub(mb.name)} (${mb.label})</div>`;
  h += `<p class="small">Potongan memotong batang ${sub(mb.name)}, ${names}; ditinjau bagian yang memuat titik ${[...nodesIn].join(', ')}.</p>`;
  if (cut.parallel) {
    // proyeksi tegak lurus dua batang sejajar
    const d = cut.dir; const L = Math.hypot(d[0], d[1]);
    const pn = [-d[1] / L, d[0] / L];
    let sum = 0; const t = [];
    ext.forEach((f) => { const c = f.kind === 'Fx' ? pn[0] : pn[1]; const v = f.v * c; if (Math.abs(v) > 1e-12) { sum += v; t.push(term(v, `${f.text}${Math.abs(Math.abs(c) - 1) > 1e-9 ? `·${fmt(Math.abs(c), 4)}` : ''}`)); } });
    const cs = u[0] * pn[0] + u[1] * pn[1];
    const S = clean(-sum / cs);
    h += `<p>${names} sejajar, sehingga dipakai keseimbangan gaya tegak lurus kedua batang itu (${Math.abs(pn[0]) < 1e-9 ? 'ΣV = 0' : 'Σ proyeksi = 0'}):</p>`;
    h += eq(`${joinTerms([...t, term(cs, `${sub(mb.name)}${Math.abs(Math.abs(cs) - 1) > 1e-9 ? `·${fmt(Math.abs(cs), 4)}` : ''}`)])} = 0 → ${sub(mb.name)} = <b>${fmt(S)} ${U.F}</b> ${S > 1e-9 ? '(tarik)' : S < -1e-9 ? '(tekan)' : '(nol)'}`);
  } else {
    const O = cut.O;
    const onNode = res.nodes.find((n) => Math.hypot(n.x - O.x, n.y - O.y) < 1e-6);
    const m = momentTerms(ext, O.x, O.y);
    // momen gaya batang (tarik, dari titik own ke other)
    const c = (own.y - O.y) * u[0] - (own.x - O.x) * u[1];
    const S = clean(-m.sum / c);
    h += `<p>Titik Ritter = perpotongan ${names}: ${onNode ? `titik ${onNode.id}` : `(${fmt(O.x)}; ${fmt(O.y)})`}.</p>`;
    h += `<p><b>ΣM<sub>${onNode ? onNode.id : 'O'}</sub> = 0</b></p>`;
    h += eq(`${joinTerms([...m.t, term(c, `${sub(mb.name)}·${fmt(Math.abs(c), 4)}`)])} = 0 → ${sub(mb.name)} = ${fmt(-m.sum)} / ${fmt(c, 4)} = <b>${fmt(S)} ${U.F}</b> ${S > 1e-9 ? '(tarik)' : S < -1e-9 ? '(tekan)' : '(nol)'}`);
    if (Math.abs(Math.abs(c) - Math.abs(c)) > 0) h += '';
  }
  return h + '</div>';
}

// ---------- garis pengaruh gaya batang ----------
function trussIL(model, memberIndex, pathNodes) {
  const pts = [];
  pathNodes.forEach((id) => {
    const m = JSON.parse(JSON.stringify(model));
    m.nodeLoads = [{ node: id, P: 1, angle: 90 }];
    m.memberLoads = [];
    const r = FS.solve(m);
    const nd = m.nodes.find((n) => n.id === id);
    pts.push({ x: nd.x, id, v: r.ok ? clean(r.members[memberIndex].S) : NaN });
  });
  return pts.sort((a, b) => a.x - b.x);
}

function ilHtml(res, U, sel, pathNodes) {
  let h = '';
  sel.forEach((mi, k) => {
    const mb = res.members[mi];
    const pts = trussIL(res.model, mi, pathNodes);
    h += `<div class="seg"><div class="seg-h">Garis pengaruh ${sub(mb.name)} (${mb.label})</div>`;
    h += `<div class="ilplot" data-til="${k}"></div>`;
    h += '<table class="tbl il"><thead><tr><th>Interval</th><th>Persamaan</th><th>Nilai</th></tr></thead><tbody>';
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i], q = pts[i + 1];
      const b = (q.v - p.v) / (q.x - p.x), a = p.v - b * p.x;
      h += `<tr><td>${p.id}–${q.id}<br>${fmt(p.x)} ≤ x ≤ ${fmt(q.x)}</td><td>${sub(mb.name)} = <b>${F.linearExpr(a, b)}</b></td><td>x = ${fmt(p.x)} → ${fmt(p.v)}<br>x = ${fmt(q.x)} → ${fmt(q.v)}</td></tr>`;
    }
    h += '</tbody></table></div>';
    mb._il = pts;
  });
  return h;
}

// ---------- susun semua langkah ----------
function build(res, opts = {}) {
  const U = F.units(res.unit);
  const out = [];
  let n = 1;
  const H = (t) => `<h3><span class="num">${n++}</span> ${t}</h3>`;
  // 1 data
  {
    let h = H('Data struktur dan konvensi tanda');
    h += '<table class="tbl"><thead><tr><th>Titik</th><th>x (m)</th><th>y (m)</th><th>Keterangan</th></tr></thead><tbody>';
    res.nodes.forEach((nd) => {
      const s = res.supports.find((q) => q.node === nd.id);
      h += `<tr><td>${nd.id}</td><td>${fmt(nd.x)}</td><td>${fmt(nd.y)}</td><td>${s ? typeName[s.type] : ''}${nd.hinge ? ' Sendi (M = 0)' : ''}</td></tr>`;
    });
    h += '</tbody></table>';
    h += '<table class="tbl"><thead><tr><th>Batang</th><th>Titik</th><th>Panjang (m)</th><th>sin θ</th><th>cos θ</th></tr></thead><tbody>';
    res.members.forEach((mb) => { h += `<tr><td>${sub(mb.name)}</td><td>${mb.label}</td><td>${fmt(mb.L, 4)}</td><td>${fmt(mb.s, 4)}</td><td>${fmt(mb.c, 4)}</td></tr>`; });
    h += '</tbody></table>';
    h += `<ul class="conv"><li>V positif ke atas, H positif ke kanan, momen positif searah jarum jam.</li>${res.isTruss ? '<li>Gaya batang positif = tarik, negatif = tekan.</li>' : '<li>Pada tiap batang, x diukur dari titik awal ke titik akhir. M<sub>x</sub> positif bila serat di sisi kanan arah jalan (sisi bawah untuk batang kiri→kanan) tertarik; N<sub>x</sub> positif = tarik.</li>'}</ul>`;
    out.push(h);
  }
  // 2 beban
  {
    const ext = externalForces(res);
    if (ext.length) {
      let h = H('Beban dan resultannya');
      res.model.nodeLoads.forEach((l, i) => {
        const ac = acute(Number.isFinite(l.angle) ? l.angle : 90);
        if (l.P && l.perpTo) h += note(`P<sub>${i + 1}</sub> bekerja tegak lurus batang ${sub(l.perpTo)}: sudutnya dihitung dari koordinat titik, α = ${fmt(l.angle, 4)}° (searah jarum jam dari sumbu +x).`);
        if (l.P) h += eq(`P<sub>${i + 1}</sub> = ${fmt(l.P)} ${U.F} di titik ${l.node}${ac !== 90 && ac !== 0 ? `: vertikal = ${fmt(l.P)} sin${fmt(ac)}° = ${fmt(Math.abs(l.Fy))} ${U.F} ${l.Fy <= 0 ? '↓' : '↑'}, horizontal = ${fmt(l.P)} cos${fmt(ac)}° = ${fmt(Math.abs(l.Fx))} ${U.F} ${l.Fx >= 0 ? '→' : '←'}` : ac === 0 ? ` (horizontal ${l.Fx >= 0 ? '→' : '←'})` : ` (vertikal ${l.Fy <= 0 ? '↓' : '↑'})`}`);
        if (l.M) h += eq(`M<sub>${i + 1}</sub> = ${fmt(l.M)} ${U.M} di titik ${l.node} ${l.M >= 0 ? '↻' : '↺'}`);
      });
      res.members.forEach((mb) => mb.loads.forEach((l) => {
        const len = l.b - l.a;
        h += eq(`Q pada ${mb.label} = ${Math.abs(l.q1 - l.q2) < 1e-9 ? `${fmt(l.q1)}·${fmt(len, 4)}` : `½·(${fmt(l.q1)} + ${fmt(l.q2)})·${fmt(len, 4)}`}${l.f !== 1 ? `·${fmt(l.f, 4)}` : ''} = <b>${fmt(l.Wtot)} ${U.F}</b>, bekerja di (${fmt(l.point[0])}; ${fmt(l.point[1])})`);
      }));
      out.push(h);
    }
  }
  // 3 ketentuan
  {
    let h = H('Ketentuan statis');
    const m = res.members.length, j = res.nodes.length, r = res.r;
    if (res.isTruss) h += eq(`m + r = 2j → ${m} + ${r} = 2·${j} → ${m + r} ${m + r === 2 * j ? '=' : m + r > 2 * j ? '>' : '<'} ${2 * j}`);
    else h += eq(`derajat ketidaktentuan = 3m + r − 3j − c = 3·${m} + ${r} − 3·${j} − ${res.c} = ${res.degree}`);
    h += `<p>${res.degree === 0 ? 'Struktur <b>statis tertentu</b>.' : res.degree > 0 ? `Struktur <b>statis tak tentu derajat ${res.degree}</b>. Reaksi dihitung dengan metode kekakuan (EI dan EA dianggap sama untuk semua batang); persamaan keseimbangan di bawah tetap terpenuhi.` : 'Struktur <b>labil</b>.'}</p>`;
    if (!res.isTruss && res.c) h += note('c = jumlah syarat tambahan dari sendi dalam (momen = 0).');
    out.push(h);
  }
  // 4 reaksi
  out.push(H('Reaksi perletakan') + reactionsHtml(res, U));
  // 5 gaya dalam
  if (res.isTruss) {
    out.push(H('Gaya batang — metode keseimbangan titik buhul') + jointMethod(res, U));
    const sel = opts.ritter && opts.ritter.length ? opts.ritter : res.members.map((m) => m.mi);
    out.push(H('Gaya batang — metode Ritter') + note('Struktur dipotong sehingga memotong tiga batang. Momen terhadap titik potong dua batang lainnya (titik Ritter) langsung memberi gaya batang yang dicari.') + `<details class="det" ${sel.length <= 6 ? 'open' : ''}><summary>Tampilkan potongan Ritter (${sel.length} batang)</summary>` + sel.map((mi) => ritterHtml(res, U, res.members[mi])).join('') + '</details>');
    let h = H('Rekapitulasi gaya batang');
    h += '<table class="tbl"><thead><tr><th>Batang</th><th>Titik</th><th>Gaya</th><th>Keterangan</th></tr></thead><tbody>';
    res.members.forEach((mb) => { h += `<tr><td>${sub(mb.name)}</td><td>${mb.label}</td><td><b>${fmt(Math.abs(mb.S))} ${U.F}</b></td><td>${mb.S > 1e-9 ? 'tarik' : mb.S < -1e-9 ? 'tekan' : '—'}</td></tr>`; });
    h += '</tbody></table>';
    out.push(h);
    if (opts.il && opts.il.members && opts.il.members.length && opts.il.path && opts.il.path.length > 1) {
      out.push(H('Garis pengaruh gaya batang') + note(`Beban satuan P = 1 bergerak melalui titik ${opts.il.path.join(', ')}; di antara titik buhul garis pengaruh berupa garis lurus.`) + ilHtml(res, U, opts.il.members, opts.il.path));
    }
  } else {
    let h = H('Momen, gaya lintang, dan gaya normal tiap batang');
    res.members.forEach((mb) => { h += memberTable(res, mb, U); });
    out.push(h);
    if (res.nodes.some((nd) => res.members.filter((m) => m.i === nd.id || m.j === nd.id).length > 2 || (res.members.filter((m) => m.i === nd.id || m.j === nd.id).length === 2 && !nd.hinge))) {
      let k = H('Kontrol momen di titik kumpul');
      res.nodes.forEach((nd) => {
        const ends = [];
        res.members.forEach((mb) => {
          if (mb.i === nd.id) ends.push({ mb, M: mb.at(0).M, side: 'awal' });
          if (mb.j === nd.id) ends.push({ mb, M: mb.at(mb.L).M, side: 'akhir' });
        });
        if (ends.length < 2 || nd.hinge) return;
        const sum = ends.reduce((s, e) => s + (e.side === 'awal' ? -e.M : e.M), 0) + res.model.nodeLoads.filter((l) => l.node === nd.id).reduce((s, l) => s + (l.M || 0), 0);
        const sup = res.supports.find((q) => q.node === nd.id && q.type === 'fixed');
        k += eq(`Titik ${nd.id}: ${ends.map((e) => `M<sub>${e.mb.label}</sub> = ${fmt(e.M)}`).join(', ')} → Σ = ${fmt(sum + (sup ? sup.M : 0))} ${Math.abs(sum + (sup ? sup.M : 0)) < 1e-6 ? '(seimbang)' : ''}`);
      });
      out.push(k);
    }
  }
  return out.map((s) => `<section class="step">${s}</section>`).join('');
}

export { build, trussIL };
