/*
 * Statika — primitif SVG bersama: sumbu kartesius, panah, tumpuan, pemisah tanda.
 * Semua fungsi mengembalikan string SVG; satuan koordinat = piksel layar
 * (viewBox mengikuti lebar kontainer agar huruf tetap tajam di HP).
 */
import { fmtText } from '../core/format.js';

export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const f = (v, d = 3) => fmtText(v, d);
const r1 = (v) => Math.round(v * 10) / 10;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

let uidN = 0;
export const uid = (p = 'u') => `${p}${++uidN}`;

export function niceStep(range, target = 8) {
  if (!(range > 0) || !Number.isFinite(range)) return 1;
  const raw = range / Math.max(1, target);
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / mag;
  return +((n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag).toPrecision(12);
}

// nilai tick "bagus" di [min, max], dibatasi ≤ 21 buah
export function ticks(min, max, target = 8, step) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0];
  if (max - min <= 0) return [+min.toPrecision(10)];
  let st = step > 0 ? step : niceStep(max - min, target);
  while ((max - min) / st > 20) st *= 2;
  const out = [];
  for (let k = Math.ceil(min / st - 1e-9); k * st <= max + st * 1e-9; k++) out.push(+(k * st).toPrecision(10) || 0);
  return out;
}

// panah lurus, kepala di (x2, y2)
export function arrow(x1, y1, x2, y2, cls, head = 10) {
  const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1;
  const ux = dx / L, uy = dy / L, nx = -uy, ny = ux;
  const bx = x2 - ux * head, by = y2 - uy * head, w = head * 0.5;
  return `<line x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2 - ux * head * 0.8)}" y2="${r1(y2 - uy * head * 0.8)}" class="${cls}"/>` +
    `<path d="M${r1(bx + nx * w)},${r1(by + ny * w)} L${r1(x2)},${r1(y2)} L${r1(bx - nx * w)},${r1(by - ny * w)} Z" class="${cls} head"/>`;
}

/*
 * Bidang kartesius: latar solid, grid minor & mayor, sumbu x (di v = 0) dan
 * sumbu y (di x = 0) tebal berpanah, tick bernomor di tepi bidang.
 * sx: x dunia → px; sy (opsional): nilai → px. Tanpa sy hanya sumbu x.
 */
export function axes({ x0, x1, y0, y1, sx, sy, xmin, xmax, vmin = 0, vmax = 0, xLabel = 'x (m)', yLabel = '', minor = true, xTickLabels = true, xTarget, yTarget = 6, step, showAxes = true }) {
  let g = `<g class="axes"><rect x="${x0}" y="${y0}" width="${r1(x1 - x0)}" height="${r1(y1 - y0)}" class="plot-bg"/>`;
  const xt = ticks(xmin, xmax, xTarget || clamp(Math.round((x1 - x0) / 70), 3, 16), step);
  const yt = sy ? ticks(vmin, vmax, yTarget, step) : [];
  const xs = xt.length > 1 ? xt[1] - xt[0] : 1, ys = yt.length > 1 ? yt[1] - yt[0] : 1;
  if (minor) {
    let m = '';
    const xm = (x1 - x0) / ((xmax - xmin) / (xs / 5)) >= 9 ? xs / 5 : xs / 2;
    for (let k = Math.ceil(xmin / xm - 1e-9); k * xm <= xmax + 1e-9; k++) { const px = r1(sx(k * xm)); m += `<line x1="${px}" y1="${y0}" x2="${px}" y2="${y1}"/>`; }
    if (sy && yt.length > 1) {
      const ym = Math.abs(sy(0) - sy(ys / 5)) >= 9 ? ys / 5 : ys / 2;
      for (let k = Math.ceil(vmin / ym - 1e-9); k * ym <= vmax + 1e-9; k++) { const py = r1(sy(k * ym)); m += `<line x1="${x0}" y1="${py}" x2="${x1}" y2="${py}"/>`; }
    }
    g += `<g class="grid-minor">${m}</g>`;
  }
  let M = '', T = '';
  xt.forEach((x) => {
    const px = r1(sx(x));
    M += `<line x1="${px}" y1="${y0}" x2="${px}" y2="${y1}"/>`;
    if (xTickLabels) T += `<text x="${px}" y="${y1 + 16}" class="tick" text-anchor="middle">${f(x, 6)}</text>`;
  });
  yt.forEach((v) => {
    const py = r1(sy(v));
    M += `<line x1="${x0}" y1="${py}" x2="${x1}" y2="${py}"/>`;
    T += `<text x="${x0 - 8}" y="${py + 4}" class="tick" text-anchor="end">${f(v, 6)}</text>`;
  });
  g += `<g class="grid-major">${M}</g>${T}`;
  if (!showAxes) return g + '</g>';
  // sumbu
  const yA = r1(clamp(sy ? sy(0) : y1, y0, y1));
  const xA = r1(clamp(sx(0), x0, x1));
  g += `<line class="axis axis-x" x1="${x0}" y1="${yA}" x2="${x1 + 14}" y2="${yA}"/>`;
  g += `<path class="axis-head" d="M${x1 + 22},${yA} L${x1 + 11},${yA - 5} L${x1 + 11},${yA + 5} Z"/>`;
  g += `<line class="axis axis-y" x1="${xA}" y1="${y1}" x2="${xA}" y2="${y0 - 14}"/>`;
  g += `<path class="axis-head" d="M${xA},${y0 - 22} L${xA - 5},${y0 - 11} L${xA + 5},${y0 - 11} Z"/>`;
  // tanda tick kecil pada sumbu
  let tk = '';
  xt.forEach((x) => { const px = r1(sx(x)); tk += `<line x1="${px}" y1="${yA - 4}" x2="${px}" y2="${yA + 4}"/>`; });
  yt.forEach((v) => { const py = r1(sy(v)); tk += `<line x1="${xA - 4}" y1="${py}" x2="${xA + 4}" y2="${py}"/>`; });
  g += `<g class="axis-ticks">${tk}</g>`;
  if (xLabel) g += `<text x="${x1 + 22}" y="${yA - 9}" class="axis-label" text-anchor="end">${esc(xLabel)}</text>`;
  if (yLabel) g += `<text x="${xA + 9}" y="${y0 - 12}" class="axis-label">${esc(yLabel)}</text>`;
  return g + '</g>';
}

/*
 * Pisahkan deret {t, v} menjadi potongan bertanda sama; titik potong nol
 * diinterpolasi sehingga isian positif & negatif bisa diwarnai berbeda.
 */
export function signRuns(pts, eps = 1e-12) {
  const sg = (v) => (v > eps ? 1 : v < -eps ? -1 : 0);
  const runs = [];
  let cur = null;
  const push = (p, s) => {
    if (!cur || (s !== 0 && cur.sign !== 0 && s !== cur.sign)) { cur = { sign: s, pts: [] }; runs.push(cur); }
    if (cur.sign === 0 && s !== 0) cur.sign = s;
    cur.pts.push(p);
  };
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], s = sg(p.v);
    if (cur && cur.sign !== 0 && s !== 0 && s !== cur.sign) {
      const q = cur.pts[cur.pts.length - 1];
      const z = Math.abs(p.t - q.t) < 1e-12 ? { t: p.t, v: 0 } : { t: +(q.t + ((p.t - q.t) * q.v) / (q.v - p.v)).toPrecision(12), v: 0 };
      cur.pts.push(z);
      cur = { sign: s, pts: [z] };
      runs.push(cur);
      cur.pts.push(p);
      continue;
    }
    push(p, s);
  }
  return runs.filter((r) => r.sign !== 0 && r.pts.length > 1);
}

// arsiran tanah & arsiran isian negatif
export const defs = (id) => `<defs>
<pattern id="${id}-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="7" class="hatch"/></pattern>
<pattern id="${id}-neg" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><rect width="8" height="8" class="neg-bg"/><line x1="0" y1="0" x2="0" y2="8" class="neg-line"/></pattern>
</defs>`;

// simbol tumpuan, (x, y) = titik tumpu
export function support(type, x, y, id, side = 'left') {
  const H = `url(#${id}-hatch)`;
  if (type === 'pin') return `<path d="M${x},${y} L${x - 13},${y + 22} L${x + 13},${y + 22} Z" class="sup"/><rect x="${x - 19}" y="${y + 22}" width="38" height="8" fill="${H}"/><line x1="${x - 19}" y1="${y + 22}" x2="${x + 19}" y2="${y + 22}" class="sup-line"/>`;
  if (type === 'roller') return `<path d="M${x},${y} L${x - 12},${y + 17} L${x + 12},${y + 17} Z" class="sup"/><circle cx="${x - 6}" cy="${y + 21}" r="3.6" class="sup"/><circle cx="${x + 6}" cy="${y + 21}" r="3.6" class="sup"/><rect x="${x - 19}" y="${y + 25}" width="38" height="8" fill="${H}"/><line x1="${x - 19}" y1="${y + 25}" x2="${x + 19}" y2="${y + 25}" class="sup-line"/>`;
  if (type === 'rollerH') return `<path d="M${x},${y} L${x - 17},${y - 12} L${x - 17},${y + 12} Z" class="sup"/><circle cx="${x - 21}" cy="${y - 6}" r="3.6" class="sup"/><circle cx="${x - 21}" cy="${y + 6}" r="3.6" class="sup"/><rect x="${x - 33}" y="${y - 18}" width="8" height="36" fill="${H}"/><line x1="${x - 25}" y1="${y - 18}" x2="${x - 25}" y2="${y + 18}" class="sup-line"/>`;
  if (type === 'fixedWall') {
    const wx = side === 'left' ? x - 12 : x;
    return `<rect x="${wx}" y="${y - 32}" width="12" height="64" fill="${H}"/><line x1="${x}" y1="${y - 32}" x2="${x}" y2="${y + 32}" class="sup-line thick"/>`;
  }
  return `<rect x="${x - 20}" y="${y}" width="40" height="9" fill="${H}"/><line x1="${x - 20}" y1="${y}" x2="${x + 20}" y2="${y}" class="sup-line thick"/>`;
}

// busur momen terpusat (cw = searah jarum jam)
export function momentArc(x, y, M, r = 22) {
  const cw = M >= 0;
  const p = (a) => [x + r * Math.cos((a * Math.PI) / 180), y - r * Math.sin((a * Math.PI) / 180)];
  const a0 = cw ? 200 : -20, a1 = cw ? -20 : 200;
  const [x0, y0] = p(a0), [x1, y1] = p(a1);
  const tang = cw ? a1 - 90 : a1 + 90;
  const tx = Math.cos((tang * Math.PI) / 180), ty = -Math.sin((tang * Math.PI) / 180);
  const nx = -ty, ny = tx;
  return `<path d="M${r1(x0)},${r1(y0)} A${r},${r} 0 1 ${cw ? 1 : 0} ${r1(x1)},${r1(y1)}" class="mom"/>` +
    `<path d="M${r1(x1 - tx * 10 + nx * 5)},${r1(y1 - ty * 10 + ny * 5)} L${r1(x1)},${r1(y1)} L${r1(x1 - tx * 10 - nx * 5)},${r1(y1 - ty * 10 - ny * 5)} Z" class="mom head"/>`;
}
