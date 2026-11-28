/*
 * Statika — gambar struktur 2D (portal / rangka batang) dan diagram M, D, N
 * di atas bidang kartesius dunia (x → kanan, y → atas, meter).
 */
import { units } from '../core/format.js';
import { poly } from '../core/solver.js';
import { esc, f, uid, arrow, axes, signRuns, defs, support, momentArc, niceStep } from './svg.js';

const r1 = (v) => Math.round(v * 10) / 10;
const along = (a, b, t, L) => ({ x: a.x + ((b.x - a.x) * t) / L, y: a.y + ((b.y - a.y) * t) / L });

// transformasi dunia → layar dengan skala sama di x dan y
function frameOf(nodes, W, padX, padTop, padBot, capH = 460) {
  const xs = nodes.map((n) => n.x), ys = nodes.map((n) => n.y);
  const minX = Math.min(...xs, 0), maxX = Math.max(...xs), minY = Math.min(...ys, 0), maxY = Math.max(...ys);
  const spanX = Math.max(maxX - minX, 1e-6), spanY = Math.max(maxY - minY, 1e-6);
  const maxH = Math.min(capH, Math.max(200, W * 0.55));
  const sc = Math.min((W - 2 * padX) / spanX, spanY > 1e-6 ? maxH / spanY : Infinity, 150);
  const H = spanY * sc + padTop + padBot;
  const ox = (W - spanX * sc) / 2;
  return {
    sc, H, minX, maxX, minY, maxY,
    X: (x) => ox + (x - minX) * sc,
    Y: (y) => padTop + (maxY - y) * sc,
    iX: (px) => minX + (px - ox) / sc,
    iY: (py) => maxY - (py - padTop) / sc,
  };
}

function grid(T, W, top, bot, left = 44, right = W - 34) {
  const xmin = T.iX(left), xmax = T.iX(right), vmin = T.iY(bot), vmax = T.iY(top);
  const step = niceStep(Math.max(xmax - xmin, vmax - vmin), Math.max(4, Math.round(Math.max(right - left, bot - top) / 70)));
  return axes({ x0: left, x1: right, y0: top, y1: bot, sx: T.X, sy: T.Y, xmin, xmax, vmin, vmax, step, yLabel: 'y (m)' });
}

export function frameScheme(model, res, opts = {}) {
  const W = opts.W || 1000;
  const U = units(model.unit);
  const nodes = model.nodes.filter((n) => Number.isFinite(n.x) && Number.isFinite(n.y));
  if (!nodes.length) return '<p class="empty">Belum ada titik.</p>';
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
  const T = frameOf(nodes, W, W < 520 ? 64 : 100, 90, 92, 380);
  const { X, Y } = T;
  const id = uid('f');
  let s = `<svg viewBox="0 0 ${W} ${r1(T.H)}" width="${W}" height="${r1(T.H)}" class="scheme s2d" role="img" aria-label="Skema struktur">${defs(id)}`;
  s += grid(T, W, 24, T.H - 30);

  model.members.forEach((mb, mi) => {
    const a = byId[mb.i], b = byId[mb.j];
    if (!a || !b) return;
    const truss = mb.type === 'truss';
    let cls = truss ? 'm-truss' : 'm-frame';
    if (opts.forces && res && res.ok) {
      const S = res.members[mi].S;
      cls += S > 1e-9 ? ' m-ten' : S < -1e-9 ? ' m-comp' : ' m-zero';
    }
    s += `<line x1="${r1(X(a.x))}" y1="${r1(Y(a.y))}" x2="${r1(X(b.x))}" y2="${r1(Y(b.y))}" class="${cls}"/>`;
    const mx = (X(a.x) + X(b.x)) / 2, my = (Y(a.y) + Y(b.y)) / 2;
    let lab = esc(mb.name || `S${mi + 1}`);
    if (opts.forces && res && res.ok) lab += ` = ${f(res.members[mi].S)}`;
    if (opts.labels !== false) s += `<text x="${r1(mx)}" y="${r1(my - 7)}" class="lbl mname" text-anchor="middle">${lab}</text>`;
    if (!truss) {
      const L = Math.hypot(b.x - a.x, b.y - a.y) || 1, off = 10 / T.sc;
      if (mb.hingeI) { const p = along(a, b, off, L); s += `<circle cx="${r1(X(p.x))}" cy="${r1(Y(p.y))}" r="4.8" class="hinge"/>`; }
      if (mb.hingeJ) { const p = along(b, a, off, L); s += `<circle cx="${r1(X(p.x))}" cy="${r1(Y(p.y))}" r="4.8" class="hinge"/>`; }
    }
  });

  if (opts.loads !== false) {
    const qs = model.memberLoads.filter((l) => model.members[l.member]);
    const qmax = Math.max(1e-9, ...qs.map((l) => Math.max(Math.abs(l.q1 || 0), Math.abs(l.q2 || 0))));
    qs.forEach((l) => {
      const mb = model.members[l.member];
      const a = byId[mb.i], b = byId[mb.j];
      if (!a || !b) return;
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      const t0 = Number.isFinite(l.a) ? l.a : 0, t1 = Number.isFinite(l.b) ? l.b : L;
      if (!(t1 > t0)) return;
      const dir = l.dir || 'gravity';
      let d;
      if (dir === 'horizontal') d = [1, 0];
      else if (dir === 'perp') { const ex = (b.x - a.x) / L, ey = (b.y - a.y) / L; d = [ey, ex]; }
      else d = [0, 1];
      const N = Math.max(2, Math.round(((t1 - t0) * T.sc) / 24));
      const hgt = (q) => 10 + (34 * Math.abs(q)) / qmax;
      const pts = [];
      for (let k = 0; k <= N; k++) {
        const t = t0 + ((t1 - t0) * k) / N;
        const p = along(a, b, t, L);
        const q = (l.q1 || 0) + ((l.q2 || 0) - (l.q1 || 0)) * ((t - t0) / (t1 - t0));
        const h = hgt(q) * Math.sign(q || 1);
        const px = X(p.x), py = Y(p.y), tx = px - d[0] * h, ty = py - d[1] * h;
        pts.push([px, py, tx, ty]);
        if (Math.abs(h) > 12) s += arrow(tx, ty, px - d[0] * 2, py - d[1] * 2, 'load thin', 7);
      }
      s += `<polygon points="${pts.map((p) => `${r1(p[0])},${r1(p[1])}`).join(' ')} ${pts.slice().reverse().map((p) => `${r1(p[2])},${r1(p[3])}`).join(' ')}" class="udl-fill"/>`;
      s += `<polyline points="${pts.map((p) => `${r1(p[2])},${r1(p[3])}`).join(' ')}" class="load" fill="none"/>`;
      const m = pts[Math.floor(pts.length / 2)];
      const lab = Math.abs((l.q1 || 0) - (l.q2 || 0)) < 1e-9 ? `${f(l.q1)} ${U.q}` : `${f(l.q1)} → ${f(l.q2)} ${U.q}`;
      s += `<text x="${r1(m[2])}" y="${r1(m[3] - 7)}" class="lbl load-t" text-anchor="middle">${lab}</text>`;
    });
  }

  nodes.forEach((n) => { s += n.hinge ? `<circle cx="${r1(X(n.x))}" cy="${r1(Y(n.y))}" r="6.2" class="hinge"/>` : `<circle cx="${r1(X(n.x))}" cy="${r1(Y(n.y))}" r="3.6" class="node-pt"/>`; });
  model.supports.forEach((sp) => { const n = byId[sp.node]; if (n) s += support(sp.type, r1(X(n.x)), r1(Y(n.y)), id); });
  nodes.forEach((n) => { s += `<text x="${r1(X(n.x) + 9)}" y="${r1(Y(n.y) - 9)}" class="lbl node-t">${esc(n.id)}</text>`; });

  if (opts.loads !== false) {
    model.nodeLoads.forEach((l, i) => {
      const n = byId[l.node];
      if (!n) return;
      const x = X(n.x), y = Y(n.y);
      if (Number.isFinite(l.P) && Math.abs(l.P) > 1e-12) {
        const a = ((Number.isFinite(l.angle) ? l.angle : 90) * Math.PI) / 180;
        let ux = Math.cos(a), uy = Math.sin(a);
        if (l.P < 0) { ux = -ux; uy = -uy; }
        const len = 64;
        s += arrow(x - ux * len, y - uy * len, x - ux * 3, y - uy * 3, 'load');
        s += `<text x="${r1(x - ux * (len + 8))}" y="${r1(y - uy * (len + 8) + 4)}" class="lbl load-t" text-anchor="${ux > 0.3 ? 'end' : ux < -0.3 ? 'start' : 'middle'}">P${i + 1} = ${f(Math.abs(l.P))} ${U.F}</text>`;
      }
      if (Number.isFinite(l.M) && Math.abs(l.M) > 1e-12) {
        s += momentArc(x, y, l.M, 20);
        s += `<text x="${r1(x)}" y="${r1(y - 30)}" class="lbl mom-t" text-anchor="middle">${f(Math.abs(l.M))} ${U.M} ${l.M >= 0 ? '↻' : '↺'}</text>`;
      }
    });
  }

  if (res && res.ok && opts.reactions !== false) {
    res.supports.forEach((sp) => {
      const n = byId[sp.node];
      if (!n) return;
      const parts = [];
      if (sp.type !== 'roller') parts.push(`H${sp.node} = ${f(sp.H)}`);
      if (sp.type !== 'rollerH') parts.push(`V${sp.node} = ${f(sp.V)}`);
      if (sp.type === 'fixed') parts.push(`M${sp.node} = ${f(sp.M)}`);
      const x = X(n.x);
      s += `<text x="${r1(x)}" y="${r1(Y(n.y) + 50)}" class="lbl react-t" text-anchor="${x < 120 ? 'start' : x > W - 120 ? 'end' : 'middle'}">${parts.join(' · ')}</text>`;
    });
  }
  return s + '</svg>';
}

// diagram gaya dalam sepanjang batang: key = 'M' | 'V' | 'N'
export function frameDiagram(model, res, key, title, unit, { W = 1000 } = {}) {
  const T = frameOf(res.nodes, W, W < 520 ? 64 : 100, 76, 66, 300);
  const { X, Y } = T;
  const id = uid('d');
  let vmax = 0;
  const samples = res.members.map((mb) => {
    const list = [];
    mb.segs.forEach((sg) => {
      for (let k = 0; k <= 24; k++) {
        const t = sg.a + ((sg.b - sg.a) * k) / 24;
        const v = poly.eval(sg[key], t);
        list.push({ t, v });
        vmax = Math.max(vmax, Math.abs(v));
      }
    });
    return list;
  });
  if (vmax < 1e-9) vmax = 1;
  const scale = Math.min(50, 0.1 * Math.min(W, T.H + 200)) / vmax;
  let s = `<svg viewBox="0 0 ${W} ${r1(T.H)}" width="${W}" height="${r1(T.H)}" class="plot2d k-${key}" role="img" aria-label="${esc(title)}">${defs(id)}`;
  s += grid(T, W, 24, T.H - 30);
  const placed = [];
  const label = (x, y, v) => {
    if (Math.abs(v) < 1e-6) return;
    if (placed.some((q) => Math.abs(q[0] - x) < 44 && Math.abs(q[1] - y) < 15)) return;
    placed.push([x, y]);
    s += `<text x="${r1(x)}" y="${r1(y)}" class="vlabel" text-anchor="middle">${f(v)}</text>`;
  };
  const sgn = key === 'M' ? -1 : 1; // M di sisi serat tertarik; D, N positif ke +n
  res.members.forEach((mb, mi) => {
    const nx = mb.n[0] * sgn, ny = mb.n[1] * sgn;
    const at = (t, v) => { const p = along(mb.a, mb.b, t, mb.L); return [X(p.x) + nx * v * scale, Y(p.y) - ny * v * scale, X(p.x), Y(p.y)]; };
    signRuns(samples[mi]).forEach((run) => {
      const pts = run.pts.map((p) => at(p.t, p.v));
      const b0 = at(run.pts[0].t, 0), b1 = at(run.pts[run.pts.length - 1].t, 0);
      s += `<polygon points="${r1(b0[0])},${r1(b0[1])} ${pts.map((p) => `${r1(p[0])},${r1(p[1])}`).join(' ')} ${r1(b1[0])},${r1(b1[1])}" class="area ${run.sign > 0 ? 'pos' : 'neg'}"${run.sign < 0 ? ` fill="url(#${id}-neg)"` : ''}/>`;
    });
    const pts = samples[mi].map(({ t, v }) => [...at(t, v), v, t]);
    s += `<polyline points="${pts.map((p) => `${r1(p[0])},${r1(p[1])}`).join(' ')}" class="curve"/>`;
    const lab = (p) => { const dx = p[0] - p[2], dy = p[1] - p[3], d = Math.hypot(dx, dy) || 1; label(p[0] + (dx / d) * 13, p[1] + (dy / d) * 13 + 4, p[4]); };
    lab(pts[0]); lab(pts[pts.length - 1]);
    for (let k = 1; k < pts.length - 1; k++) {
      const v0 = pts[k - 1][4], v1 = pts[k][4], v2 = pts[k + 1][4];
      if ((v1 > v0 + 1e-9 && v1 >= v2) || (v1 < v0 - 1e-9 && v1 <= v2)) lab(pts[k]);
      if (Math.abs(pts[k][5] - pts[k - 1][5]) < 1e-9) { lab(pts[k - 1]); lab(pts[k]); }
    }
  });
  res.members.forEach((mb) => { s += `<line x1="${r1(X(mb.a.x))}" y1="${r1(Y(mb.a.y))}" x2="${r1(X(mb.b.x))}" y2="${r1(Y(mb.b.y))}" class="m-base"/>`; });
  res.nodes.forEach((n) => { s += `<text x="${r1(X(n.x) + 8)}" y="${r1(Y(n.y) - 8)}" class="lbl node-t">${esc(n.id)}</text>`; });
  return `<figure class="plot-fig k-${key}"><figcaption><b>${esc(title)}</b><span>${esc(unit)}</span></figcaption>${s}</svg></figure>`;
}
