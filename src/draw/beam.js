/*
 * Statika — gambar skema balok, diagram M/D/N/lendutan, dan garis pengaruh.
 * Lebar W = lebar kontainer (px) sehingga huruf tetap 12–13 px di layar.
 */
import { units } from '../core/format.js';
import { esc, f, uid, arrow, axes, signRuns, defs, support, momentArc } from './svg.js';

const r1 = (v) => Math.round(v * 10) / 10;
export const margins = (W) => ({ X0: W < 520 ? 44 : 64, X1: W - (W < 520 ? 34 : 56) });
const sxFor = (L, X0, X1) => (x) => X0 + (x / L) * (X1 - X0);
const anchorAt = (px, X0, X1) => (px < X0 + 36 ? 'start' : px > X1 - 36 ? 'end' : 'middle');

export function beamScheme(model, res, { W = 1000 } = {}) {
  const U = units(model.unit);
  const L = model.L > 0 ? model.L : 1;
  const { X0, X1 } = margins(W);
  const sx = sxFor(L, X0, X1);
  const id = uid('b');
  const ind = model.indirect && model.indirect.enabled;
  const BY = ind ? 158 : 138, BH = 11;
  const top = ind ? BY - 40 : BY - BH / 2;
  const H = ind ? 300 : 280;
  let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" class="scheme" role="img" aria-label="Skema balok">${defs(id)}`;
  s += axes({ x0: X0, x1: X1, y0: 16, y1: H - 58, sx, xmin: 0, xmax: L, xTickLabels: false, xLabel: '', showAxes: false, minor: false });

  if (ind) {
    const nodes = (model.indirect.nodes || []).filter(Number.isFinite).sort((a, b) => a - b);
    if (nodes.length >= 2) {
      s += `<line x1="${sx(nodes[0])}" y1="${top + 3}" x2="${sx(nodes[nodes.length - 1])}" y2="${top + 3}" class="stringer"/>`;
      nodes.forEach((x) => { const px = sx(x); s += `<line x1="${px}" y1="${top + 6}" x2="${px}" y2="${BY - BH / 2}" class="xbeam"/><circle cx="${px}" cy="${top + 3}" r="3.2" class="node-pt"/>`; });
    }
  }

  // beban merata
  const udls = model.loads.filter((l) => l.type === 'udl' && Number.isFinite(l.w1) && Number.isFinite(l.w2));
  const wmax = Math.max(1e-9, ...udls.map((l) => Math.max(Math.abs(l.w1), Math.abs(l.w2))));
  let qi = 0;
  model.loads.forEach((l) => {
    if (l.type !== 'udl') return;
    qi++;
    if (![l.x1, l.x2, l.w1, l.w2].every(Number.isFinite) || l.x2 <= l.x1) return;
    const xa = sx(Math.max(0, l.x1)), xb = sx(Math.min(L, l.x2));
    const ha = 12 + (40 * Math.abs(l.w1)) / wmax, hb = 12 + (40 * Math.abs(l.w2)) / wmax;
    const t = top - 2;
    s += `<path d="M${r1(xa)},${t} L${r1(xa)},${r1(t - ha)} L${r1(xb)},${r1(t - hb)} L${r1(xb)},${t} Z" class="udl-fill"/>`;
    s += `<line x1="${r1(xa)}" y1="${r1(t - ha)}" x2="${r1(xb)}" y2="${r1(t - hb)}" class="load"/>`;
    const nA = Math.max(2, Math.round((xb - xa) / 26));
    for (let k = 0; k <= nA; k++) {
      const x = xa + ((xb - xa) * k) / nA, h = ha + ((hb - ha) * k) / nA;
      const down = l.w1 + (l.w2 - l.w1) * (k / nA) >= 0;
      if (h > 14) s += down ? arrow(x, t - h, x, t, 'load thin', 7) : arrow(x, t, x, t - h, 'load thin', 7);
    }
    const lab = Math.abs(l.w1 - l.w2) < 1e-9 ? `q${qi} = ${f(l.w1)} ${U.q}` : `q${qi}: ${f(l.w1)} → ${f(l.w2)} ${U.q}`;
    s += `<text x="${r1((xa + xb) / 2)}" y="${r1(t - Math.max(ha, hb) - 7)}" class="lbl load-t" text-anchor="middle">${lab}</text>`;
  });

  s += `<rect x="${X0}" y="${BY - BH / 2}" width="${X1 - X0}" height="${BH}" rx="3" class="beam-body"/>`;

  (model.hinges || []).filter(Number.isFinite).forEach((h, i) => {
    const x = sx(Math.min(L, Math.max(0, h)));
    s += `<circle cx="${x}" cy="${BY}" r="6.5" class="hinge"/><text x="${x}" y="${BY + 26}" class="lbl hinge-t" text-anchor="middle">S${i + 1}</text>`;
  });

  const sorted = [...model.supports].filter((t) => Number.isFinite(t.x)).sort((a, b) => a.x - b.x);
  sorted.forEach((t, i) => {
    const x = sx(Math.min(L, Math.max(0, t.x)));
    const y = BY + BH / 2;
    const r = res && res.ok ? res.supports.find((q) => Math.abs(q.x - t.x) < 1e-9) : null;
    const label = r && r.label ? r.label : String.fromCharCode(65 + i);
    s += t.type === 'fixed' ? support('fixedWall', x, BY, id, t.x <= L / 2 ? 'left' : 'right') : support(t.type, x, y, id);
    const ty = t.type === 'fixed' ? BY + 50 : y + 50;
    s += `<text x="${x}" y="${ty}" class="lbl sup-t" text-anchor="middle">${esc(label)}</text>`;
    if (r) {
      let txt = `V${label} = ${f(r.R)} ${U.F}`;
      if (Math.abs(r.H || 0) > 1e-9) txt += ` · H${label} = ${f(r.H)}`;
      if (t.type === 'fixed') txt += ` · M${label} = ${f(r.Mr)} ${U.M}`;
      s += `<text x="${x}" y="${ty + 16}" class="lbl react-t" text-anchor="${anchorAt(x, X0, X1)}">${txt}</text>`;
    }
  });

  let pi = 0, mi = 0;
  model.loads.forEach((l) => {
    if (l.type === 'point') {
      pi++;
      if (!Number.isFinite(l.x) || !Number.isFinite(l.P)) return;
      const x = sx(Math.min(L, Math.max(0, l.x)));
      const ang = Number.isFinite(l.angle) ? l.angle : 90;
      const a = (ang * Math.PI) / 180;
      let ux = Math.cos(a), uy = Math.sin(a);
      if (l.P < 0) { ux = -ux; uy = -uy; }
      const len = 72, up = uy < -1e-9;
      const hy = up ? top + 1 : top - 1;
      s += up ? arrow(x, top, x + ux * len, top + uy * len, 'load') : arrow(x - ux * len, hy - uy * len, x, hy, 'load');
      const tx = up ? x + ux * len : x - ux * len, tyy = up ? top + uy * len - 7 : hy - uy * len - 7;
      const incl = Math.abs(Math.abs(ang % 180) - 90) > 1e-9;
      s += `<text x="${r1(tx)}" y="${r1(Math.max(14, tyy))}" class="lbl load-t" text-anchor="${anchorAt(tx, X0, X1)}">P${pi} = ${f(Math.abs(l.P))} ${U.F}${incl ? ` (α = ${f(ang)}°)` : ''}</text>`;
    } else if (l.type === 'moment') {
      mi++;
      if (!Number.isFinite(l.x) || !Number.isFinite(l.M)) return;
      const x = sx(Math.min(L, Math.max(0, l.x)));
      s += momentArc(x, BY, l.M, 24);
      s += `<text x="${x}" y="${BY - 34}" class="lbl mom-t" text-anchor="middle">M${mi} = ${f(Math.abs(l.M))} ${U.M} ${l.M >= 0 ? '↻' : '↺'}</text>`;
    }
  });

  if (res && res.ok) {
    const DY = H - 20;
    const bps = [res.segs[0].a, ...res.segs.map((q) => q.b)];
    s += `<line x1="${X0}" y1="${DY}" x2="${X1}" y2="${DY}" class="dim"/>`;
    bps.forEach((b) => { s += `<line x1="${sx(b)}" y1="${DY - 6}" x2="${sx(b)}" y2="${DY + 6}" class="dim"/>`; });
    res.segs.forEach((q) => {
      if (sx(q.b) - sx(q.a) > 26) s += `<text x="${r1((sx(q.a) + sx(q.b)) / 2)}" y="${DY - 6}" class="lbl dim-t" text-anchor="middle">${f(q.b - q.a, 2)}</text>`;
    });
    s += `<text x="${X1 + 8}" y="${DY + 4}" class="lbl dim-t">m</text>`;
    (res.labels || []).forEach((p) => {
      if (res.supports.some((q) => Math.abs(q.x - p.x) < 1e-9) || /^S\d/.test(p.label)) return;
      s += `<text x="${sx(p.x)}" y="${DY + 16}" class="lbl pt-t" text-anchor="middle">${esc(p.label)}</text>`;
    });
  }
  return s + '</svg>';
}

// isian bertanda (positif warna, negatif arsir) + kurva di atas bidang kartesius
function signedArea(pts, sx, sy, id) {
  const y0 = r1(sy(0));
  let s = '';
  signRuns(pts.map((p) => ({ t: p.x, v: p.v }))).forEach((run) => {
    const a = run.pts[0].t, b = run.pts[run.pts.length - 1].t;
    s += `<polygon points="${r1(sx(a))},${y0} ${run.pts.map((p) => `${r1(sx(p.t))},${r1(sy(p.v))}`).join(' ')} ${r1(sx(b))},${y0}" class="area ${run.sign > 0 ? 'pos' : 'neg'}"${run.sign < 0 ? ` fill="url(#${id}-neg)"` : ''}/>`;
  });
  return s;
}

function valueScale(vals, padFrac, top, bot) {
  let vmax = Math.max(0, ...vals), vmin = Math.min(0, ...vals);
  if (vmax - vmin < 1e-12) { vmax = 1; vmin = -1; }
  const pad = (vmax - vmin) * padFrac;
  if (vmax > 0) vmax += pad;
  if (vmin < 0) vmin -= pad;
  return { vmin, vmax, sy: (v) => top + ((vmax - v) / (vmax - vmin)) * (bot - top) };
}

/*
 * Diagram gaya dalam sepanjang balok. pts = BeamSolver.sample(...), key = M|V|N|EIy|yy.
 * Mengembalikan <figure> dengan judul di luar SVG; data-* dipakai untuk kursor.
 */
export function plot({ pts, key, scale = 1, title, unit, cls, L, jumps, W = 1000, sym = '' }) {
  const { X0, X1 } = margins(W);
  const H = W < 520 ? 210 : 240, top = 30, bot = H - 30;
  const sx = sxFor(L, X0, X1);
  const data = pts.map((p) => ({ x: p.x, v: p[key] * scale }));
  const { vmin, vmax, sy } = valueScale(data.map((p) => p.v), 0.12, top, bot);
  const id = uid('p');
  let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" class="plot ${cls}" data-key="${key}" data-scale="${scale}" data-unit="${esc(unit)}" data-l="${L}" data-vmin="${vmin}" data-vmax="${vmax}" data-x0="${X0}" data-x1="${X1}" data-w="${W}" data-top="${top}" data-bot="${bot}" role="img" aria-label="${esc(title)}">${defs(id)}`;
  s += axes({ x0: X0, x1: X1, y0: top, y1: bot, sx, sy, xmin: 0, xmax: L, vmin, vmax, yLabel: sym ? `${sym} (${unit})` : unit, yTarget: W < 520 ? 4 : 6 });
  s += signedArea(data, sx, sy, id);
  s += `<polyline points="${data.map((p) => `${r1(sx(p.x))},${r1(sy(p.v))}`).join(' ')}" class="curve"/>`;
  const placed = [];
  (jumps || []).forEach((j) => {
    const v = j.v * scale;
    if (Math.abs(v) < 1e-9) return;
    const px = sx(j.x), py = sy(v) + (v >= 0 ? -9 : 18);
    if (placed.some((q) => Math.abs(q[0] - px) < 50 && Math.abs(q[1] - py) < 15)) return;
    placed.push([px, py]);
    s += `<circle cx="${r1(px)}" cy="${r1(sy(v))}" r="3.4" class="dot"/><text x="${r1(px)}" y="${r1(Math.max(12, Math.min(H - 4, py)))}" class="vlabel" text-anchor="${anchorAt(px, X0, X1)}">${f(v)}</text>`;
  });
  s += `<rect x="${X0}" y="${top}" width="${X1 - X0}" height="${bot - top}" class="hover-zone"/>`;
  s += `<g class="cursor" style="display:none"><line y1="${top}" y2="${bot}" class="cur-line"/><circle r="5" class="cur-dot"/><text class="cur-text" y="${top + 14}"></text></g>`;
  return `<figure class="plot-fig ${cls}"><figcaption><b>${title}</b><span>${esc(unit)}</span></figcaption>${s}</svg></figure>`;
}

// garis pengaruh: il.pts = [{x, v}], il.lo/il.hi = ujung lintasan
export function ilPlot(il, { title, L, labels = [], W = 1000 }) {
  const { X0, X1 } = margins(W);
  const pts = il.pts.map((p) => ({ x: p.x, v: p.v }));
  const full = [{ x: il.lo, v: 0 }, ...pts, { x: il.hi, v: 0 }];
  const H = 230, top = 30, bot = 186;
  const sx = sxFor(L, X0, X1);
  const { vmin, vmax, sy } = valueScale(pts.map((p) => p.v), 0.16, top, bot);
  const id = uid('i');
  let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" class="plot p-il" role="img" aria-label="${esc(title)}">${defs(id)}`;
  s += axes({ x0: X0, x1: X1, y0: top, y1: bot, sx, sy, xmin: 0, xmax: L, vmin, vmax, yLabel: 'ordinat', yTarget: 4 });
  s += signedArea(full, sx, sy, id);
  s += `<polyline points="${pts.map((p) => `${r1(sx(p.x))},${r1(sy(p.v))}`).join(' ')}" class="curve"/>`;
  const y0 = sy(0), placed = [];
  pts.forEach((p) => {
    const px = sx(p.x);
    s += `<line x1="${r1(px)}" y1="${r1(y0)}" x2="${r1(px)}" y2="${r1(sy(p.v))}" class="ord"/>`;
    if (Math.abs(p.v) < 1e-9) return;
    const py = sy(p.v) + (p.v >= 0 ? -8 : 17);
    if (placed.some((q) => Math.abs(q[0] - px) < 46 && Math.abs(q[1] - py) < 14)) return;
    placed.push([px, py]);
    s += `<text x="${r1(px)}" y="${r1(py)}" class="vlabel" text-anchor="${anchorAt(px, X0, X1)}">${f(p.v)}</text>`;
  });
  labels.forEach((q) => { s += `<text x="${r1(sx(q.x))}" y="${H - 6}" class="lbl pt-t" text-anchor="middle">${esc(q.label)}</text>`; });
  return `<figure class="plot-fig p-il"><figcaption><b>${esc(title)}</b></figcaption>${s}</svg></figure>`;
}
