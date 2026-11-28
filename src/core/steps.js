/*
 * Statika — penyusun langkah perhitungan balok (HTML), mengikuti format
 * laporan tugas besar statika: reaksi (ΣH, ΣMA, ΣMB, ΣV kontrol), tabel
 * Interval / Momen Gaya / Gaya Lintang / Gaya Normal, garis pengaruh dan
 * beban berjalan per kondisi.
 */
import * as SolverRef_mod from './solver.js';
import * as F_mod from './format.js';
import * as BI_mod from './influence.js';
  const SolverRef = SolverRef_mod;
  const F = F_mod;
const Pl = SolverRef.poly;
const { fmt, fp, sub, xm, fmtPoly, joinTerms, term, eq, note } = F;
const EPS = 1e-9;
const near = (a, b) => Math.abs(a - b) < 1e-7;

// ---------- Beban miring ----------
function acute(angle) {
  let b = ((angle % 360) + 360) % 360;
  if (b > 180) b -= 180;
  if (b > 90) b = 180 - b;
  return Math.round(b * 1000) / 1000;
}
const isInclined = (l) => l.type === 'point' && Number.isFinite(l.angle) && Math.abs(acute(l.angle) - 90) > 1e-9;
// teks komponen vertikal/horizontal: "4 sin45°"
function vText(l) { return isInclined(l) ? (acute(l.angle) === 0 ? '0' : `${fmt(l.P)} sin${fmt(acute(l.angle))}°`) : fmt(Math.abs(l.Pv)); }
function hText(l) { return `${fmt(l.P)} cos${fmt(acute(l.angle))}°`; }

// ---------- Suku gaya dalam pada potongan ----------
function sectionTerms(res, sg) {
  const a = sg.a;
  const V = { sym: [], num: [] }, M = { sym: [], num: [] }, N = { sym: [], num: [] };
  res.reactions.forEach((r) => {
    if (r.x > a + EPS) return;
    const L = sub(r.label);
    if (r.kind === 'R') {
      V.sym.push(`+ ${L}`); V.num.push(`+ ${fp(r.value)}`);
      M.sym.push(`+ ${L}·${xm(r.x)}`); M.num.push(`+ ${fp(r.value)}·${xm(r.x)}`);
    } else {
      M.sym.push(`+ ${L}`); M.num.push(`+ ${fp(r.value)}`);
    }
  });
  res.supports.forEach((s) => {
    if (s.x > a + EPS || Math.abs(s.H) < 1e-12) return;
    N.sym.push(`+ H<sub>${s.label}</sub>`); N.num.push(`+ ${fp(s.H)}`);
  });
  res.loads.forEach((l) => {
    const L = sub(l.label);
    if (l.type === 'point' && l.x <= a + EPS) {
      if (Math.abs(l.Pv) > 1e-12) {
        const nm = isInclined(l) ? `${L} sin${fmt(acute(l.angle))}°` : L;
        V.sym.push(`− ${nm}`); V.num.push(`− ${isInclined(l) ? fp(l.Pv) : fp(l.Pv)}`);
        M.sym.push(`− ${nm}·${xm(l.x)}`); M.num.push(`− ${fp(l.Pv)}·${xm(l.x)}`);
      }
      if (Math.abs(l.Ph || 0) > 1e-12) {
        N.sym.push(`+ ${l.fromIndirect ? L : `${L} cos${fmt(acute(l.angle))}°`}${l.Ph < 0 ? ' (←)' : ' (→)'}`);
        N.num.push(`+ ${fp(l.Ph)}`);
      }
    } else if (l.type === 'moment' && l.x <= a + EPS) {
      M.sym.push(`+ ${L}`); M.num.push(`+ ${fp(l.M)}`);
    } else if (l.type === 'udl') {
      const W = sub(l.Wlabel);
      if (l.x2 <= a + EPS) {
        V.sym.push(`− ${W}`); V.num.push(`− ${fp(l.W)}`);
        M.sym.push(`− ${W}·${xm(l.xc)}`); M.num.push(`− ${fp(l.W)}·${xm(l.xc)}`);
      } else if (l.x1 <= a + EPS) {
        const u = xm(l.x1);
        const k = (l.w2 - l.w1) / (l.x2 - l.x1);
        if (Math.abs(k) < 1e-12) {
          V.sym.push(`− ${L}·${u}`); V.num.push(`− ${fp(l.w1)}·${u}`);
          M.sym.push(`− ½·${L}·${u}<sup>2</sup>`); M.num.push(`− ½·${fp(l.w1)}·${u}<sup>2</sup>`);
        } else {
          const ka = `k<sub>${l.label.slice(1)}</sub>`;
          V.sym.push(`− [${L}<sub>a</sub>·${u} + ½·${ka}·${u}<sup>2</sup>]`);
          V.num.push(`− [${fp(l.w1)}·${u} + ½·${fp(k)}·${u}<sup>2</sup>]`);
          M.sym.push(`− [½·${L}<sub>a</sub>·${u}<sup>2</sup> + ⅙·${ka}·${u}<sup>3</sup>]`);
          M.num.push(`− [½·${fp(l.w1)}·${u}<sup>2</sup> + ⅙·${fp(k)}·${u}<sup>3</sup>]`);
        }
      }
    }
  });
  return { V, M, N };
}

function samplePoints(a, b) {
  const pts = [a];
  const len = b - a;
  let step = len > 8 ? Math.ceil(len / 8) : 1;
  if (len <= 2 && len > 1.0001) step = 0.5;
  for (let x = Math.ceil((a + 1e-9) / step) * step; x < b - 1e-9; x += step) pts.push(Math.round(x * 1e6) / 1e6);
  pts.push(b);
  return pts.filter((x, i, arr) => i === 0 || Math.abs(x - arr[i - 1]) > 1e-9);
}

// ---------- Reaksi: pemisahan balok (anak/induk) ----------
function partsSolve(res) {
  const L = res.L;
  const hinges = res.hinges;
  const bounds = [0, ...hinges, L];
  const parts = [];
  for (let k = 0; k < bounds.length - 1; k++) {
    const a = bounds[k], b = bounds[k + 1];
    const p = { k, a, b, supports: res.supports.filter((s) => s.x >= a - EPS && s.x <= b + EPS && !(k > 0 && near(s.x, a) && false)), solved: false, loads: [] };
    // beban milik bagian ini (beban tepat di sendi masuk ke bagian kanan)
    res.loads.forEach((l) => {
      if (l.type === 'udl') {
        const s = Math.max(a, l.x1), e = Math.min(b, l.x2);
        if (e - s < 1e-7) return;
        const kq = (l.w2 - l.w1) / (l.x2 - l.x1);
        const w1 = l.w1 + kq * (s - l.x1), w2 = l.w1 + kq * (e - l.x1);
        const r = SolverRef.udlResultant({ x1: s, x2: e, w1, w2 });
        const whole = near(s, l.x1) && near(e, l.x2);
        p.loads.push({ kind: 'F', F: r.W, x: r.xc, text: whole ? fmt(l.W) : `${fmt(r.W)}`, name: whole ? sub(l.Wlabel) : `${sub(l.Wlabel)}′` });
      } else {
        const inside = (l.x > a + EPS || (k === 0 && l.x >= a - EPS) || near(l.x, a)) && (l.x < b - EPS || (k === bounds.length - 2 && l.x <= b + EPS));
        if (!inside) return;
        if (l.type === 'point' && Math.abs(l.Pv) > 1e-12) p.loads.push({ kind: 'F', F: l.Pv, x: l.x, text: vText(l), name: sub(l.label) });
        if (l.type === 'moment') p.loads.push({ kind: 'C', C: l.M, x: l.x, text: fmt(Math.abs(l.M)), name: sub(l.label) });
      }
    });
    parts.push(p);
  }
  // sebuah tumpuan tepat di sendi dimasukkan hanya ke bagian kiri
  parts.forEach((p, k) => { if (k > 0) p.supports = p.supports.filter((s) => !near(s.x, p.a)); });

  const hingeForce = {}; // index sendi → { value: gaya ke atas pada bagian yang sudah dihitung, part }
  const order = [];
  const U = (res.unit === 't') ? F.units('t') : F.units('kN');
  let guard = 0;
  while (parts.some((p) => !p.solved) && guard++ < 20) {
    let progressed = false;
    for (const p of parts) {
      if (p.solved) continue;
      const unknowns = [];
      p.supports.forEach((s) => {
        unknowns.push({ kind: 'V', x: s.x, label: `V${s.label}`, sup: s });
        if (s.type === 'fixed') unknowns.push({ kind: 'M', x: s.x, label: `M${s.label}`, sup: s });
      });
      const known = p.loads.slice();
      [[p.k - 1, p.a], [p.k, p.b]].forEach(([hi, hx]) => {
        if (hi < 0 || hi >= hinges.length) return;
        const hl = `S${hi + 1}`;
        if (hingeForce[hi]) known.push({ kind: 'F', F: hingeForce[hi].value, x: hx, text: fmt(Math.abs(hingeForce[hi].value)), name: `V<sub>${hl}</sub>`, fromHinge: true });
        else unknowns.push({ kind: 'V', x: hx, label: `V${hl}`, hinge: hi });
      });
      if (unknowns.length !== 2) continue;
      if (unknowns.every((u) => u.kind === 'M')) continue;
      const step = solvePart(p, known, unknowns, U, res);
      if (!step) continue;
      step.values.forEach((v) => { if (v.u.hinge !== undefined) hingeForce[v.u.hinge] = { value: v.value }; });
      p.solved = true; p.step = step;
      order.push(p);
      progressed = true;
    }
    if (!progressed) break;
  }
  if (parts.some((p) => !p.solved)) return null;
  return { parts, order };
}

// momen searah jarum jam terhadap xo
function momentTerms(known, xo) {
  const t = [];
  let sum = 0;
  known.forEach((q) => {
    if (q.kind === 'C') { sum += q.C; t.push(term(q.C, q.text)); return; }
    const d = q.x - xo;
    if (Math.abs(d) < 1e-9 || Math.abs(q.F) < 1e-12) return;
    const m = q.F * d;
    sum += m;
    t.push(term(m, `${q.F < 0 ? `(${q.text})` : q.text}·${fmt(Math.abs(d))}`));
  });
  return { t, sum };
}

function solvePart(p, known, unknowns, U, res) {
  const html = [];
  const values = [];
  const lab = (u) => sub(u.label);
  const ptName = (x) => (res.labelAt(x) || `x=${fmt(x)}`);
  const dir = (v) => (v >= 0 ? '(↑)' : '(↓)');
  if (unknowns[0].kind === 'V' && unknowns[1].kind === 'V') {
    const [u1, u2] = unknowns[0].x <= unknowns[1].x ? unknowns : [unknowns[1], unknowns[0]];
    // ΣM terhadap u1 → u2
    const m1 = momentTerms(known, u1.x);
    const d12 = u2.x - u1.x;
    const v2 = m1.sum / d12;
    html.push(`<p><b>ΣM<sub>${ptName(u1.x)}</sub> = 0</b></p>`);
    html.push(eq(`${joinTerms([...m1.t, term(-d12, `${lab(u2)}·${fmt(Math.abs(d12))}`)])} = 0`));
    html.push(eq(`${lab(u2)} = ${fmt(m1.sum)} / ${fmt(d12)} = <b>${fmt(v2)} ${U.F}</b> ${dir(v2)}`));
    // ΣM terhadap u2 → u1
    const m2 = momentTerms(known, u2.x);
    const d21 = u1.x - u2.x;
    const v1 = m2.sum / d21;
    html.push(`<p><b>ΣM<sub>${ptName(u2.x)}</sub> = 0</b></p>`);
    html.push(eq(`${joinTerms([term(-d21, `${lab(u1)}·${fmt(Math.abs(d21))}`), ...m2.t])} = 0`));
    html.push(eq(`${lab(u1)} = ${fmt(-m2.sum)} / ${fmt(-d21)} = <b>${fmt(v1)} ${U.F}</b> ${dir(v1)}`));
    // kontrol ΣV
    const fv = known.filter((q) => q.kind === 'F');
    const tot = fv.reduce((s, q) => s + q.F, 0);
    html.push(`<p><b>ΣV = 0</b> (kontrol)</p>`);
    html.push(eq(`${lab(u1)} + ${lab(u2)} = ${fv.length ? fv.map((q) => q.F < 0 ? `(−${q.text})` : q.text).join(' + ') : '0'}`));
    html.push(eq(`${fmt(v1)} + ${fp(v2)} = ${fmt(tot)} → ${fmt(v1 + v2)} = ${fmt(tot)} ${Math.abs(v1 + v2 - tot) < 1e-6 * Math.max(1, Math.abs(tot)) ? '(ok)' : '(tidak memenuhi!)'}`));
    values.push({ u: u1, value: v1 }, { u: u2, value: v2 });
  } else {
    const uV = unknowns.find((u) => u.kind === 'V');
    const uM = unknowns.find((u) => u.kind === 'M');
    const fv = known.filter((q) => q.kind === 'F');
    const tot = fv.reduce((s, q) => s + q.F, 0);
    html.push(`<p><b>ΣV = 0</b></p>`);
    html.push(eq(`${lab(uV)} ${fv.map((q) => term(-q.F, q.text)).join(' ')} = 0 → ${lab(uV)} = <b>${fmt(tot)} ${U.F}</b> ${dir(tot)}`));
    const m = momentTerms(known, uM.x);
    // hinge V (jika ada) tidak mungkin di sini karena unknown = 2
    const mv = -m.sum - (uV.x !== uM.x ? -tot * (uV.x - uM.x) : 0);
    html.push(`<p><b>ΣM<sub>${ptName(uM.x)}</sub> = 0</b> (momen jepit dimisalkan searah jarum jam)</p>`);
    html.push(eq(`${lab(uM)} ${m.t.join(' ')} = 0 → ${lab(uM)} = <b>${fmt(mv)} ${U.M}</b> ${mv >= 0 ? '(↻)' : '(↺, berlawanan jarum jam)'}`));
    values.push({ u: uV, value: tot }, { u: uM, value: mv });
  }
  return { html: html.join(''), values };
}

// ---------- Langkah utama ----------
function build(res) {
  const out = [];
  const L = res.L;
  const U = F.units(res.unit);
  const sups = res.supports;
  const typeName = { pin: 'Sendi', roller: 'Rol', fixed: 'Jepit' };
  let n = 1;
  const H = (t) => `<h3><span class="num">${n++}</span> ${t}</h3>`;

  // 1. Data
  {
    let h = H('Data dan konvensi tanda');
    h += `<p>Panjang balok L = <b>${fmt(L)} m</b>. Satuan gaya: ${U.F}, momen: ${U.M}.</p>`;
    h += '<table class="tbl"><thead><tr><th>Elemen</th><th>Jenis</th><th>Posisi</th><th>Nilai</th></tr></thead><tbody>';
    sups.forEach((s) => { h += `<tr><td>Titik ${s.label}</td><td>Tumpuan ${typeName[s.type].toLowerCase()}</td><td>x = ${fmt(s.x)} m</td><td>${s.type === 'fixed' ? 'V, H, M' : s.type === 'pin' ? 'V, H' : 'V'}</td></tr>`; });
    res.hinges.forEach((x, i) => { h += `<tr><td>S<sub>${i + 1}</sub></td><td>Sendi gerber</td><td>x = ${fmt(x)} m</td><td>M = 0</td></tr>`; });
    res.origLoads.forEach((l) => {
      if (l.type === 'point') h += `<tr><td>${sub(l.label)}</td><td>Beban terpusat${isInclined(l) ? ` miring ${fmt(acute(l.angle))}°` : ''}</td><td>x = ${fmt(l.x)} m</td><td>${fmt(l.P)} ${U.F} ${arrowOf(l)}</td></tr>`;
      else if (l.type === 'moment') h += `<tr><td>${sub(l.label)}</td><td>Beban momen</td><td>x = ${fmt(l.x)} m</td><td>${fmt(l.M)} ${U.M} ${l.M >= 0 ? '↻' : '↺'}</td></tr>`;
      else h += `<tr><td>${sub(l.label)}</td><td>Beban merata${Math.abs(l.w1 - l.w2) > 1e-9 ? ' (trapesium/segitiga)' : ''}</td><td>x = ${fmt(l.x1)} – ${fmt(l.x2)} m</td><td>${Math.abs(l.w1 - l.w2) > 1e-9 ? `${fmt(l.w1)} → ${fmt(l.w2)}` : fmt(l.w1)} ${U.q}</td></tr>`;
    });
    h += '</tbody></table>';
    h += `<ul class="conv">
      <li>Beban positif ke bawah; reaksi V positif ke atas (↑), H positif ke kanan (→).</li>
      <li>Momen positif searah jarum jam (↻). Momen gaya M<sub>x</sub>, gaya lintang D<sub>x</sub>, dan gaya normal N<sub>x</sub> dihitung dari gaya-gaya di <b>kiri</b> potongan (tinjau kiri). N positif = tarik.</li>
    </ul>`;
    out.push(h);
  }

  // 2. Penguraian & resultan
  const incl = res.origLoads.filter(isInclined);
  const udls = res.origLoads.filter((l) => l.type === 'udl');
  if (incl.length || udls.length) {
    let h = H('Penguraian beban miring dan resultan beban merata');
    incl.forEach((l) => {
      h += eq(`${sub(l.label)} = ${fmt(l.P)} ${U.F} (${fmt(acute(l.angle))}° terhadap horizontal): ${sub(l.label)} sin${fmt(acute(l.angle))}° = ${fmt(Math.abs(l.Pv))} ${U.F} ${l.Pv >= 0 ? '↓' : '↑'} &nbsp;&nbsp; ${sub(l.label)} cos${fmt(acute(l.angle))}° = ${fmt(Math.abs(l.Ph))} ${U.F} ${l.Ph >= 0 ? '→' : '←'}`);
    });
    udls.forEach((l) => {
      const W = sub(l.Wlabel), len = l.x2 - l.x1;
      if (Math.abs(l.w1 - l.w2) < 1e-9) h += eq(`${W} = q·ℓ = ${fmt(l.w1)}·${fmt(len)} = <b>${fmt(l.W)} ${U.F}</b>, bekerja di x = ${fmt(l.x1)} + ${fmt(len)}/2 = ${fmt(l.xc)} m`);
      else h += eq(`${W} = ½·(q<sub>a</sub> + q<sub>b</sub>)·ℓ = ½·(${fp(l.w1)} + ${fp(l.w2)})·${fmt(len)} = <b>${fmt(l.W)} ${U.F}</b>, bekerja di titik berat x̄ = ${fmt(l.xc)} m`);
    });
    out.push(h);
  }

  // 3. Muatan tak langsung
  if (res.indirect) {
    const ind = res.indirect;
    let h = H('Muatan tak langsung: beban ke gelagar melintang');
    h += note('Beban bekerja pada gelagar memanjang yang ditumpu sederhana oleh gelagar melintang. Reaksi tiap gelagar memanjang menjadi beban terpusat pada gelagar induk.');
    ind.panels.forEach((p, k) => {
      const la = ind.nodeLabels[k], lb = ind.nodeLabels[k + 1];
      h += `<div class="seg"><div class="seg-h">Balok ${la}–${lb} (ℓ = ${fmt(p.len)} m)</div>`;
      if (!p.items.length) { h += '<p class="small">Tidak ada beban: reaksi = 0.</p></div>'; return; }
      const known = p.items.map((it) => it.kind === 'M' ? { kind: 'C', C: it.M, text: fmt(Math.abs(it.M)) } : { kind: 'F', F: it.F, x: it.x, text: fmt(it.F) });
      const ma = momentTerms(known, p.a);
      h += eq(`ΣM<sub>${la}</sub> = 0: ${joinTerms([...ma.t, term(-p.len, `P′<sub>${lb}</sub>·${fmt(p.len)}`)])} = 0 → P′<sub>${lb}</sub> = <b>${fmt(p.Pb)} ${U.F}</b>`);
      const mb = momentTerms(known, p.b);
      h += eq(`ΣM<sub>${lb}</sub> = 0: ${joinTerms([term(p.len, `P′<sub>${la}</sub>·${fmt(p.len)}`), ...mb.t])} = 0 → P′<sub>${la}</sub> = <b>${fmt(p.Pa)} ${U.F}</b>`);
      h += '</div>';
    });
    h += '<p>Beban total pada gelagar induk (jumlah reaksi gelagar memanjang di kiri dan kanan tiap gelagar melintang, ditambah beban yang tepat di atasnya):</p><table class="tbl"><thead><tr><th>Titik</th><th>Perhitungan</th><th>Beban</th></tr></thead><tbody>';
    ind.nodes.forEach((x, k) => {
      const parts = [];
      if (k > 0 && Math.abs(ind.panels[k - 1].Pb) > 1e-12) parts.push(fmt(ind.panels[k - 1].Pb));
      if (k < ind.panels.length && Math.abs(ind.panels[k].Pa) > 1e-12) parts.push(fmt(ind.panels[k].Pa));
      ind.direct[k].forEach((d) => parts.push(`${fmt(d.v)} (${sub(d.label)})`));
      h += `<tr><td>P<sub>${ind.nodeLabels[k]}</sub> (x = ${fmt(x)})</td><td>${parts.join(' + ') || '0'}</td><td><b>${fmt(ind.nodeLoad[k])} ${U.F}</b></td></tr>`;
    });
    h += '</tbody></table>';
    out.push(h);
  }

  // 4. Ketentuan statis
  {
    let h = H('Ketentuan statis');
    const names = res.reactions.map((r) => sub(r.label));
    const hs = sups.filter((s) => s.type !== 'roller').map((s) => `H<sub>${s.label}</sub>`);
    h += `<p>Reaksi yang dicari: ${[...names, ...hs.slice(0, 1)].join(', ')}. Persamaan keseimbangan: ΣH = 0, ΣV = 0, ΣM = 0${res.hinges.length ? `, ditambah ${res.hinges.length} persamaan M = 0 di sendi gerber` : ''}.</p>`;
    if (res.determinate) h += `<p>Jumlah reaksi vertikal/momen = ${res.reactions.length} = 2 + ${res.hinges.length} → struktur <b>statis tertentu</b>.</p>`;
    else h += `<p>Kelebihan reaksi = ${res.reactions.length} − 2${res.hinges.length ? ` − ${res.hinges.length}` : ''} = <b>${res.degree}</b> → struktur <b>statis tak tentu derajat ${res.degree}</b>; diperlukan syarat deformasi tambahan.</p>`;
    res.warnings.forEach((w) => { h += note('⚠ ' + w); });
    out.push(h);
  }

  // 5. Reaksi perletakan
  {
    let h = H('Reaksi perletakan');
    // ΣH
    const hsup = sups.find((s) => s.type !== 'roller');
    const hl = res.loads.filter((l) => l.type === 'point' && Math.abs(l.Ph || 0) > 1e-12);
    if (hsup) {
      const Hn = `H<sub>${hsup.label}</sub>`;
      h += '<p><b>ΣH = 0</b></p>';
      if (hl.length) {
        const orig = (l) => res.origLoads.find((o) => o.label === l.label) || l;
        h += eq(`${Hn} ${hl.map((l) => term(l.Ph, isInclined(orig(l)) ? hText(orig(l)) : fmt(Math.abs(l.Ph)))).join(' ')} = 0`);
        h += eq(`${Hn} = <b>${fmt(hsup.H)} ${U.F}</b> ${hsup.H < 0 ? `→ arah sebenarnya ke kiri (←), besar ${fmt(-hsup.H)} ${U.F}` : '(→)'}`);
      } else h += eq(`Tidak ada beban horizontal → ${Hn} = 0`);
    }
    if (res.determinate) {
      const ps = partsSolve(res);
      if (ps) {
        if (ps.order.length > 1) h += note('Struktur dipisah di sendi gerber. Balok anak (yang tertumpu pada sendi) dihitung lebih dulu; reaksi sendinya menjadi beban bagi balok induk.');
        ps.order.forEach((p, i) => {
          const isAnak = ps.order.length > 1 && i < ps.order.length - 1;
          const title = ps.order.length > 1 ? `${isAnak ? 'Balok anak' : 'Balok induk'} ${res.labelAt(p.a) || fmt(p.a)}–${res.labelAt(p.b) || fmt(p.b)}` : '';
          h += title ? `<div class="seg"><div class="seg-h">${title}</div>${p.step.html}</div>` : p.step.html;
        });
      } else {
        h += genericEquations(res, U);
      }
    } else {
      h += indeterminate(res, U);
    }
    h += '<table class="tbl"><thead><tr><th>Reaksi</th><th>Nilai</th></tr></thead><tbody>' +
      res.reactions.map((r) => `<tr><td>${sub(r.label)}</td><td><b>${fmt(r.value)} ${r.kind === 'R' ? U.F : U.M}</b> ${r.kind === 'R' ? (r.value >= 0 ? '↑' : '↓') : r.value >= 0 ? '↻' : '↺'}</td></tr>`).join('') +
      (hsup ? `<tr><td>H<sub>${hsup.label}</sub></td><td><b>${fmt(hsup.H)} ${U.F}</b> ${hsup.H > 1e-12 ? '→' : hsup.H < -1e-12 ? '←' : ''}</td></tr>` : '') +
      '</tbody></table>';
    out.push(h);
  }

  // 6. Tabel gaya dalam
  {
    let h = H('Momen gaya, gaya lintang, dan gaya normal');
    h += note('Tinjau potongan sejauh x dari ujung kiri; gaya dalam dihitung dari semua gaya di kiri potongan. D<sub>x</sub> = dM<sub>x</sub>/dx.');
    h += `<div class="tblwrap"><table class="tbl force"><thead><tr><th>Interval</th><th>Momen gaya M<sub>x</sub> (${U.M})</th><th>Gaya lintang D<sub>x</sub> (${U.F})</th><th>Gaya normal N<sub>x</sub> (${U.F})</th></tr></thead><tbody>`;
    res.segs.forEach((sg) => {
      const t = sectionTerms(res, sg);
      const xs = samplePoints(sg.a, sg.b);
      const ml = [`M<sub>x</sub> = ${joinTerms(t.M.sym)}`];
      if (t.M.sym.length) ml.push(`= ${joinTerms(t.M.num)}`, `= <b>${fmtPoly(sg.M)}</b>`);
      const vl = [`D<sub>x</sub> = ${joinTerms(t.V.sym)}`];
      if (t.V.sym.length) vl.push(`= ${joinTerms(t.V.num)}`, `= <b>${fmtPoly(sg.V)}</b>`);
      const nl = [`N<sub>x</sub> = ${t.N.sym.length ? `−(${joinTerms(t.N.sym)})` : '0'}`];
      if (t.N.sym.length) nl.push(`= <b>${fmt(sg.N[0])}</b> ${sg.N[0] > 1e-9 ? '(tarik)' : sg.N[0] < -1e-9 ? '(tekan)' : ''}`);
      const mv = xs.map((x) => `x = ${fmt(x)} → ${fmt(Pl.eval(sg.M, x))}`);
      const vv = xs.map((x) => `x = ${fmt(x)} → ${fmt(Pl.eval(sg.V, x))}`);
      h += `<tr><td class="iv"><b>${sg.la}–${sg.lb}</b><br>${fmt(sg.a)} ≤ x ≤ ${fmt(sg.b)}</td>
        <td><div class="ex">${ml.join('<br>')}</div><div class="vals">${mv.join('<br>')}</div></td>
        <td><div class="ex">${vl.join('<br>')}</div><div class="vals">${vv.join('<br>')}</div></td>
        <td><div class="ex">${nl.join('<br>')}</div></td></tr>`;
    });
    h += '</tbody></table></div>';
    out.push(h);
  }

  // 7. Momen maksimum
  if (res.extremes) {
    const e = res.extremes;
    let h = H('Momen maksimum');
    let any = false;
    res.segs.forEach((sg) => {
      (sg.Vzero || []).forEach((x0) => {
        any = true;
        h += eq(`Interval ${sg.la}–${sg.lb}: dM<sub>x</sub>/dx = D<sub>x</sub> = ${fmtPoly(sg.V)} = 0 → x = <b>${fmt(x0)} m</b> → M<sub>maks</sub> = ${fmtPoly(sg.M)} = <b>${fmt(Pl.eval(sg.M, x0))} ${U.M}</b>`);
      });
    });
    if (!any) h += note('D<sub>x</sub> tidak bernilai nol di dalam interval mana pun, sehingga momen ekstrem terjadi di titik-titik batas interval (titik beban/tumpuan).');
    h += '<table class="tbl"><tbody>';
    h += `<tr><td>Momen positif terbesar</td><td><b>${fmt(e.Mmax.v)} ${U.M}</b></td><td>x = ${fmt(e.Mmax.x)} m</td></tr>`;
    h += `<tr><td>Momen negatif terbesar</td><td><b>${fmt(e.Mmin.v)} ${U.M}</b></td><td>x = ${fmt(e.Mmin.x)} m</td></tr>`;
    h += `<tr><td>Gaya lintang terbesar</td><td><b>${fmt(Math.abs(e.Vmax.v) >= Math.abs(e.Vmin.v) ? e.Vmax.v : e.Vmin.v)} ${U.F}</b></td><td>x = ${fmt(Math.abs(e.Vmax.v) >= Math.abs(e.Vmin.v) ? e.Vmax.x : e.Vmin.x)} m</td></tr>`;
    h += '</tbody></table>';
    out.push(h);
  }

  // 8. Lendutan
  if (res.extremes) out.push(deflection(res, U, H));

  return out.map((s) => `<section class="step">${s}</section>`).join('');
}

function arrowOf(l) {
  if (!isInclined(l)) return l.P >= 0 ? '↓' : '↑';
  const a = ((l.angle % 360) + 360) % 360;
  return a < 90 ? '↘' : a < 180 ? '↙' : a < 270 ? '↖' : '↗';
}

function genericEquations(res, U) {
  let h = '<p>Persamaan keseimbangan (ΣV = 0, ΣM = 0, dan M = 0 di tiap sendi) diselesaikan serentak:</p>';
  const A = res.supports[0];
  const tv = res.loads.reduce((s, l) => s + (l.type === 'point' ? l.Pv : l.type === 'udl' ? l.W : 0), 0);
  h += eq(`ΣV = 0: ${res.reactions.filter((r) => r.kind === 'R').map((r) => sub(r.label)).join(' + ')} = ${fmt(tv)} ${U.F}`);
  h += note(`Hasil penyelesaian tercantum pada tabel reaksi di bawah. Kontrol: ΣV = ${fmt(res.reactions.filter((r) => r.kind === 'R').reduce((s, r) => s + r.value, 0) - tv)} (≈ 0).`);
  return h + `<p class="small">(Momen dihitung terhadap titik ${A.label}.)</p>`;
}

function indeterminate(res, U) {
  const nSeg = res.segs.length;
  let h = `<p>Dipakai <b>metode integrasi ganda</b>: reaksi diperlakukan sebagai besaran yang belum diketahui.</p>`;
  h += `<ol class="method">
    <li>Tulis M<sub>x</sub> tiap interval dengan reaksi ${res.reactions.map((r) => sub(r.label)).join(', ')} masih berupa simbol.</li>
    <li>Integrasikan EI·y″ = M<sub>x</sub> dua kali: EI·θ = ∫M dx + C<sub>1</sub>, EI·y = ∬M dx dx + C<sub>1</sub>x + C<sub>2</sub>.</li>
    <li>Syarat: ΣV = 0, ΣM = 0, y = 0 di tiap tumpuan (θ = 0 di jepit), M = 0 di sendi gerber${nSeg > 1 ? `, serta kontinuitas y (dan θ, kecuali di sendi) di ${nSeg - 1} batas interval` : ''}.</li>
    <li>Jumlah besaran tak diketahui = ${res.reactions.length} reaksi + 2 × ${nSeg} konstanta = <b>${res.unkCount}</b> = jumlah persamaan (${res.eqCount}). Sistem diselesaikan serentak.</li>
  </ol>`;
  const A = res.supports[0];
  const terms = [], vals = [];
  res.loads.forEach((l) => {
    if (l.type === 'point' && Math.abs(l.Pv) > 1e-12) { terms.push(term(l.Pv * (l.x - A.x), `${fmt(Math.abs(l.Pv))}·${fmt(Math.abs(l.x - A.x))}`)); vals.push(l.Pv * (l.x - A.x)); }
    else if (l.type === 'udl') { terms.push(term(l.W * (l.xc - A.x), `${fmt(l.W)}·${fmt(Math.abs(l.xc - A.x))}`)); vals.push(l.W * (l.xc - A.x)); }
    else if (l.type === 'moment') { terms.push(term(l.M, fmt(Math.abs(l.M)))); vals.push(l.M); }
  });
  res.reactions.forEach((r) => {
    if (r.kind === 'R') { if (Math.abs(r.x - A.x) > 1e-9) { terms.push(term(-r.value * (r.x - A.x), `${fmt(Math.abs(r.value))}·${fmt(Math.abs(r.x - A.x))}`)); vals.push(-r.value * (r.x - A.x)); } }
    else { terms.push(term(r.value, fmt(Math.abs(r.value)))); vals.push(r.value); }
  });
  const tot = vals.reduce((a, b) => a + b, 0);
  h += `<p><b>Kontrol ΣM<sub>${A.label}</sub> = 0</b></p>` + eq(`${joinTerms(terms)} = ${fmt(tot)} ${Math.abs(tot) < 1e-6 ? '(ok)' : ''}`);
  return h;
}

function deflection(res, U, H) {
  let h = H('Putaran sudut dan lendutan (integrasi ganda)');
  if (res.EI) h += eq(`EI = E × I = ${fmt(res.model.E)} MPa × ${fmt(res.model.I)} mm<sup>4</sup> = <b>${fmt(res.EI)} kN·m<sup>2</sup></b>${res.unit === 't' ? ` = ${fmt(res.EI / 9.80665)} tm<sup>2</sup>` : ''}`);
  else h += note('E dan I belum diisi, sehingga lendutan ditampilkan dalam bentuk EI·y.');
  h += '<details class="det"><summary>Tampilkan persamaan θ(x) dan y(x) tiap interval</summary>';
  h += eq('EI·y″ = M<sub>x</sub> → EI·θ = ∫M<sub>x</sub> dx + C<sub>1</sub> → EI·y = ∫EI·θ dx + C<sub>2</sub>');
  res.segs.forEach((sg) => {
    const thNoC = sg.EIth.slice(); thNoC[0] = (thNoC[0] || 0) - sg.C1;
    const yNoC = sg.EIy.slice(); yNoC[0] = (yNoC[0] || 0) - sg.C2; yNoC[1] = (yNoC[1] || 0) - sg.C1;
    h += `<div class="seg"><div class="seg-h">${sg.la}–${sg.lb}: ${fmt(sg.a)} ≤ x ≤ ${fmt(sg.b)} m</div>`;
    h += eq(`EI·θ = ${fmtPoly(Pl.clean(thNoC))} + C<sub>1</sub>, &nbsp; EI·y = ${fmtPoly(Pl.clean(yNoC))} + C<sub>1</sub>x + C<sub>2</sub>`);
    h += eq(`C<sub>1</sub> = ${fmt(sg.C1, 4)}, &nbsp; C<sub>2</sub> = ${fmt(sg.C2, 4)}`);
    h += '</div>';
  });
  h += '</details>';
  const e = res.extremes;
  const worst = Math.abs(e.ymin.v) >= Math.abs(e.ymax.v) ? e.ymin : e.ymax;
  if (res.EI) {
    const kN = res.unit === 't' ? 9.80665 : 1;
    h += eq(`Lendutan terbesar: y = ${fmt(worst.v * kN, 4)} / ${fmt(res.EI)} = <b>${fmt((worst.v * kN / res.EI) * 1000, 3)} mm</b> di x = ${fmt(worst.x)} m ${worst.v < 0 ? '(ke bawah)' : '(ke atas)'}`);
    if (res.unit === 't') h += note('Beban dalam ton dikonversi ke kN (1 t = 9,80665 kN) agar sesuai dengan E dalam MPa.');
  } else h += eq(`EI·y terbesar = <b>${fmt(worst.v, 4)}</b> di x = ${fmt(worst.x)} m`);
  return h;
}

// ---------- Garis pengaruh & beban berjalan ----------
function ilTable(res, item) {
  const { il, name } = item;
  const pts = il.pts;
  let h = '';
  const segs = [];
  for (let i = 0; i < pts.length - 1; i++) if (pts[i + 1].x - pts[i].x > 1e-7) segs.push([pts[i], pts[i + 1]]);
  h += `<table class="tbl il"><thead><tr><th>Interval</th><th>Persamaan GP ${name}</th><th>Nilai</th></tr></thead><tbody>`;
  if (il.determinate) {
    segs.forEach(([p, q]) => {
      const b = (q.v - p.v) / (q.x - p.x), a = p.v - b * p.x;
      const xs = samplePoints(p.x, q.x);
      h += `<tr><td>${res.labelAt(p.x) || fmt(p.x)}–${res.labelAt(q.x) || fmt(q.x)}<br>${fmt(p.x)} ≤ x ≤ ${fmt(q.x)}</td><td>${derivation(res, item, p.x, q.x)}${name} = <b>${F.linearExpr(a, b)}</b></td><td>${xs.map((x) => `x = ${fmt(x)} → ${fmt(a + b * x)}`).join('<br>')}</td></tr>`;
    });
  } else {
    h += `<tr><td colspan="3">Struktur statis tak tentu: garis pengaruh berupa kurva. Nilai pada titik-titik penting: ${pts.filter((p, i) => i % 10 === 0 || i === pts.length - 1).map((p) => `x = ${fmt(p.x)} → ${fmt(p.v)}`).join('; ')}</td></tr>`;
  }
  h += '</tbody></table>';
  return h;
}

// penurunan persamaan untuk balok dua tumpuan tanpa sendi (kasus buku teks)
function derivation(res, item, x1, x2) {
  if (res.hinges.length || res.supports.length !== 2 || res.supports.some((s) => s.type === 'fixed') || (res.indirect && !item.il.direct)) return '';
  const [A, B] = res.supports;
  const l = B.x - A.x;
  const q = item.qty;
  if (q.type === 'R') {
    const own = near(q.x, A.x) ? A : B, oth = own === A ? B : A;
    return `ΣM<sub>${oth.label}</sub> = 0: V<sub>${own.label}</sub>·${fmt(l)} − 1·${own === A ? `(${fmt(B.x)} − x)` : `(x − ${fmt(A.x)})`} = 0 → `;
  }
  if (q.x < A.x - EPS || q.x > B.x + EPS) return '';
  const mid = (x1 + x2) / 2;
  if (q.type === 'M') return mid < q.x ? `Beban di kiri X, tinjau kanan: M<sub>X</sub> = V<sub>${B.label}</sub>·${fmt(B.x - q.x)} → ` : `Beban di kanan X, tinjau kiri: M<sub>X</sub> = V<sub>${A.label}</sub>·${fmt(q.x - A.x)} → `;
  if (q.type === 'D') return mid < q.x ? `Beban di kiri X: D<sub>X</sub> = −V<sub>${B.label}</sub> → ` : `Beban di kanan X: D<sub>X</sub> = V<sub>${A.label}</sub> → `;
  return '';
}

function trainText(train, U) {
  const p = (train.points || []).map((q, i) => `P<sub>${i + 1}</sub> = ${fmt(q.P)} ${U.F} (jarak ${fmt(q.d)} m)`);
  const u = (train.udls || []).map((q) => `q = ${fmt(q.q)} ${U.q} sepanjang ${fmt(q.d2 - q.d1)} m (dari ${fmt(q.d1)} m)`);
  return [...p, ...u].join('; ');
}

function conditionHtml(c, quantityName, U, isM, title) {
  const y = c.pts.map((p) => `y<sub>${p.i + 1}</sub> = ${fmt(p.inside ? p.y : 0)}`).join(' &nbsp; ');
  let h = `<div class="cond"><div class="seg-h">${title}</div>`;
  h += `<p class="small">Posisi beban terdepan x = ${fmt(c.pos)} m${c.pts.length ? `; beban di x = ${c.pts.map((p) => fmt(p.x)).join('; ')}` : ''}.</p>`;
  if (c.pts.length) h += eq(y);
  const parts = [];
  const nums = [];
  c.pts.forEach((p) => { parts.push(`P<sub>${p.i + 1}</sub>·y<sub>${p.i + 1}</sub>`); nums.push(`${fmt(p.P)}·${fp(p.inside ? p.y : 0)}`); });
  c.udls.forEach((u) => {
    if (u.pieces.length) {
      const ar = u.pieces.map((pc) => `½·(${fp(pc.y1)} + ${fp(pc.y2)})·${fmt(pc.x2 - pc.x1)}`).join(' + ');
      h += eq(`Luas = ${ar} = ${fmt(u.area)}`);
    } else h += eq('Luas = 0 (beban merata di luar lintasan)');
    parts.push('q·Luas');
    nums.push(`${fmt(u.q)}·${fp(u.area)}`);
  });
  h += eq(`${quantityName} = ${parts.join(' + ')} = ${nums.join(' + ')} = <b>${fmt(c.total)} ${isM ? U.M : U.F}</b>`);
  return h + '</div>';
}

function movingHtml(res, item, train, U) {
    const BI = BI_mod;
  const isM = item.qty.type === 'M';
  const best = BI.movingLoad(item.il, train);
  if (!best) return '';
  let h = '';
  [[1, 'maks (+)', 'max'], [-1, 'maks (−)', 'min']].forEach(([sg, lab, key]) => {
    const cond = BI.conditions(item.il, train, sg);
    if (!cond.peak) { h += `<p class="small">${item.name} ${lab}: garis pengaruh tidak memiliki ordinat ${sg > 0 ? 'positif' : 'negatif'}.</p>`; return; }
    const qn = `${item.name}<sub>${sg > 0 ? 'maks(+)' : 'maks(−)'}</sub>`;
    h += `<details class="det" open><summary>${item.name} ${lab} — beban berjalan</summary>`;
    h += `<p class="small">Ordinat puncak GP = ${fmt(cond.peak.v)} di x = ${fmt(cond.peak.x)} m. Tiap kondisi menempatkan satu beban (atau ujung beban merata) tepat di puncak.</p>`;
    let bestK = null;
    cond.list.forEach((c) => {
      h += conditionHtml(c, qn, U, isM, `Kondisi ${c.k}`);
      if (!bestK || sg * c.total > sg * bestK.total + 1e-12) bestK = c;
    });
    h += `<p><b>Nilai ${item.name} ${lab} terbesar dari kondisi di atas: kondisi ${bestK.k} = ${fmt(bestK.total)} ${isM ? U.M : U.F}</b></p>`;
    const g = best[key];
    if (sg * g.total > sg * bestK.total + 1e-6) {
      h += conditionHtml(g, qn, U, isM, 'Posisi optimum (hasil pencarian menyeluruh)');
      h += note(`Pencarian di semua posisi memberi nilai sedikit lebih ${sg > 0 ? 'besar' : 'kecil'} (${fmt(g.total)}) karena beban merata paling berpengaruh saat ordinat di kedua ujungnya sama, bukan saat salah satu beban tepat di puncak.`);
    }
    h += '</details>';
  });
  return h;
}

function buildIL(res, items, train) {
  const U = F.units(res.unit);
  let h = '';
  items.forEach((it, i) => {
    h += `<section class="step"><h3><span class="num">${i + 1}</span> Garis pengaruh ${it.name}</h3>`;
    h += note(`Beban satuan P = 1 bergerak sepanjang ${it.il.direct ? 'gelagar' : 'gelagar memanjang (beban disalurkan lewat gelagar melintang)'}, x diukur dari ujung kiri.`);
    h += `<div class="ilplot" data-il="${i}"></div>`;
    h += ilTable(res, it);
    if (train && ((train.points || []).length || (train.udls || []).length) && it.moving) {
      h += `<p><b>Beban berjalan:</b> ${trainText(train, U)}</p>`;
      h += movingHtml(res, it, train, U);
    }
    h += '</section>';
  });
  return h;
}

export { build, buildIL, fmt, fmtPoly, partsSolve, acute, isInclined };
