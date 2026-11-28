/*
 * Statika — garis pengaruh (GP) balok dan beban berjalan.
 * GP dihitung dengan menaruh beban satuan 1 (↓) di sepanjang lintasan beban
 * lalu menyelesaikan struktur untuk setiap posisi.
 */
import * as S_mod from './solver.js';
  const S = S_mod;
const EPS = 1e-9, DX = 1e-6;
const near = (a, b) => Math.abs(a - b) < 1e-7;

// qty: { type: 'R', x } | { type: 'M', x } | { type: 'D', x }
function influenceLine(model, qty, opts = {}) {
  const base = JSON.parse(JSON.stringify(model));
  base.loads = [];
  const direct = !(base.indirect && base.indirect.enabled) || (base.il && base.il.direct);
  if (direct && base.indirect) base.indirect.enabled = false;
  const L = base.L;
  const lo = direct ? 0 : Math.min(...base.indirect.nodes);
  const hi = direct ? L : Math.max(...base.indirect.nodes);

  // titik kunci
  const keys = [lo, hi];
  base.supports.forEach((s) => keys.push(s.x));
  (base.hinges || []).forEach((h) => keys.push(h));
  if (!direct) base.indirect.nodes.forEach((x) => keys.push(x));
  if (qty.x !== undefined) keys.push(qty.x);
  let xs = S.uniqSorted(keys.filter((x) => x >= lo - EPS && x <= hi + EPS));
  const probe = S.solve({ ...base, loads: [{ type: 'point', x: (lo + hi) / 2, P: 1, angle: 90 }] }, { lite: true });
  if (!probe.ok) return { ok: false, errors: probe.errors };
  const determinate = probe.determinate;
  if (!determinate) {
    const grid = [];
    for (let i = 0; i <= 120; i++) grid.push(lo + ((hi - lo) * i) / 120);
    xs = S.uniqSorted([...xs, ...grid]);
  }
  const value = (xp) => {
    const r = S.solve({ ...base, loads: [{ type: 'point', x: xp, P: 1, angle: 90 }] }, { lite: true });
    if (!r.ok) return NaN;
    if (qty.type === 'R') { const s = r.supports.find((q) => near(q.x, qty.x)); return s ? s.R : NaN; }
    if (qty.type === 'MR') { const s = r.supports.find((q) => near(q.x, qty.x)); return s ? s.Mr : NaN; }
    const v = r.at(qty.x, 'R');
    return qty.type === 'M' ? v.M : v.V;
  };
  const pts = [];
  xs.forEach((x) => {
    // di titik yang mungkin terjadi loncatan, ambil nilai kiri & kanan
    const vl = x - DX >= lo - EPS ? value(Math.max(lo, x - DX)) : null;
    const vr = x + DX <= hi + EPS ? value(Math.min(hi, x + DX)) : null;
    if (vl !== null && vr !== null && Math.abs(vl - vr) > 1e-4) { pts.push({ x, v: vl, side: 'L' }); pts.push({ x, v: vr, side: 'R' }); }
    else pts.push({ x, v: clean(value(x)) });
  });
  pts.forEach((p) => { p.v = clean(p.v); });
  return { ok: true, pts, lo, hi, direct, determinate, qty };
}
const clean = (v) => (Math.abs(v) < 1e-9 ? 0 : Math.round(v * 1e9) / 1e9);

// nilai GP di x; side 'L'/'R' menentukan nilai di titik loncatan
function ilAt(il, x, side = 'R') {
  const p = il.pts;
  if (x < il.lo - EPS || x > il.hi + EPS) return 0;
  for (let i = 0; i < p.length; i++) {
    if (near(p[i].x, x)) {
      if (p[i].side && i + 1 < p.length && near(p[i + 1].x, x)) return side === 'L' ? p[i].v : p[i + 1].v;
      return p[i].v;
    }
  }
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i], b = p[i + 1];
    if (x > a.x && x < b.x) return a.v + ((b.v - a.v) * (x - a.x)) / (b.x - a.x);
  }
  return 0;
}

// luas GP antara s dan e (dibatasi lintasan), beserta potongan trapesium
function ilArea(il, s, e) {
  const a0 = Math.max(s, il.lo), b0 = Math.min(e, il.hi);
  if (b0 - a0 < 1e-12) return { area: 0, pieces: [] };
  const cuts = [a0, ...il.pts.map((p) => p.x).filter((x) => x > a0 + EPS && x < b0 - EPS), b0];
  const xs = S.uniqSorted(cuts);
  let area = 0;
  const pieces = [];
  for (let i = 0; i < xs.length - 1; i++) {
    const ya = ilAt(il, xs[i], 'R'), yb = ilAt(il, xs[i + 1], 'L');
    const ar = ((ya + yb) / 2) * (xs[i + 1] - xs[i]);
    area += ar;
    pieces.push({ x1: xs[i], x2: xs[i + 1], y1: ya, y2: yb, area: ar });
  }
  return { area, pieces };
}

// ---------- Beban berjalan ----------
// train: { points: [{ d, P }], udls: [{ d1, d2, q }] } ; d = jarak dari ujung depan rangkaian
function trainValue(il, train, pos, sideBias = 'R') {
  let total = 0;
  const pts = (train.points || []).map((p, i) => {
    const x = pos + p.d;
    const y = ilAt(il, x, sideBias);
    total += p.P * y;
    return { i, x, y, P: p.P, contrib: p.P * y, inside: x >= il.lo - EPS && x <= il.hi + EPS };
  });
  const udls = (train.udls || []).map((u, i) => {
    const s = pos + u.d1, e = pos + u.d2;
    const ar = ilArea(il, s, e);
    total += u.q * ar.area;
    return { i, s, e, q: u.q, area: ar.area, pieces: ar.pieces, contrib: u.q * ar.area };
  });
  return { pos, total, pts, udls };
}

function trainBreaks(train) {
  const d = [];
  (train.points || []).forEach((p) => d.push(p.d));
  (train.udls || []).forEach((u) => d.push(u.d1, u.d2));
  return S.uniqSorted(d);
}

function movingLoad(il, train) {
  const breaks = trainBreaks(train);
  if (!breaks.length) return null;
  const span = breaks[breaks.length - 1] - breaks[0];
  const cands = [];
  const vx = S.uniqSorted(il.pts.map((p) => p.x));
  vx.forEach((x) => breaks.forEach((d) => { cands.push(x - d - DX, x - d + DX, x - d); }));
  const N = 600;
  for (let i = 0; i <= N; i++) cands.push(il.lo - span - breaks[0] + ((il.hi - il.lo + 2 * span) * i) / N);
  let best = { max: null, min: null };
  const consider = (pos) => {
    ['L', 'R'].forEach((sd) => {
      const v = trainValue(il, train, pos, sd);
      if (!best.max || v.total > best.max.total + 1e-12) best.max = v;
      if (!best.min || v.total < best.min.total - 1e-12) best.min = v;
    });
  };
  cands.forEach(consider);
  // penghalusan (golden section) di sekitar posisi terbaik untuk beban merata
  ['max', 'min'].forEach((k) => {
    const sgn = k === 'max' ? 1 : -1;
    let a = best[k].pos - (il.hi - il.lo) / N * 2, b = best[k].pos + (il.hi - il.lo) / N * 2;
    const f = (p) => sgn * trainValue(il, train, p).total;
    for (let it = 0; it < 60; it++) {
      const m1 = a + (b - a) * 0.382, m2 = a + (b - a) * 0.618;
      if (f(m1) > f(m2)) b = m2; else a = m1;
    }
    const v = trainValue(il, train, (a + b) / 2);
    if (sgn * v.total > sgn * best[k].total + 1e-9) best[k] = v;
  });
  return best;
}

// kondisi seperti di buku: tiap titik rangkaian diletakkan di puncak GP
function conditions(il, train, sign) {
  const breaks = trainBreaks(train);
  let peak = null;
  il.pts.forEach((p) => {
    if (!peak || (sign > 0 ? p.v > peak.v + 1e-12 : p.v < peak.v - 1e-12)) peak = p;
  });
  if (!peak || Math.abs(peak.v) < 1e-12) return { peak: null, list: [] };
  const list = breaks.map((d, k) => {
    const pos = peak.x - d;
    const sd = peak.side || 'R';
    return { k: k + 1, d, ...trainValue(il, train, pos, sd) };
  });
  return { peak, list };
}

export { influenceLine, ilAt, ilArea, trainValue, movingLoad, conditions };
