/*
 * Statika — utilitas UI bersama kedua mode.
 */
import { fmtText, fmt } from '../core/format.js';

export const num = (s) => {
  if (typeof s === 'number') return s;
  const t = String(s ?? '').trim().replace(',', '.').replace(/\s/g, '');
  return t === '' ? NaN : Number(t);
};
export const str = (v) => (Number.isFinite(v) ? String(+v.toPrecision(12)).replace('.', ',') : '');
export const numList = (s) => String(s).split(/[;\s]+/).map(num).filter(Number.isFinite);
export const escA = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const clone = (o) => JSON.parse(JSON.stringify(o));

export const inp = (path, value, label, unit = '', cls = '') =>
  `<label class="mf ${cls}"><span>${label}</span><input type="text" inputmode="decimal" autocomplete="off" data-path="${path}" value="${str(value)}">${unit ? `<em>${unit}</em>` : ''}</label>`;

export const del = (path) => `<button type="button" class="del" data-del="${path}" title="Hapus" aria-label="Hapus">×</button>`;

export const card = (title, body, { open = true, tag = '', id = '' } = {}) =>
  `<details class="card glass"${id ? ` id="${id}"` : ''}${open ? ' open' : ''}><summary><span class="card-t">${title}</span>${tag ? `<span class="tag">${tag}</span>` : ''}<i class="chev" aria-hidden="true"></i></summary><div class="card-b">${body}</div></details>`;

export const tip = (html) => `<details class="tip"><summary>Petunjuk</summary><p>${html}</p></details>`;

export const empty = (t) => `<p class="empty">${t}</p>`;

export function storeGet(key) {
  try { const s = localStorage.getItem(key); return s ? JSON.parse(s) : null; } catch (e) { return null; }
}
export function storeSet(key, v) {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* abaikan */ }
}

// sel model berdasarkan path "a.0.b"
export function getParent(model, path) {
  const parts = path.split('.');
  let o = model;
  for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]];
  return [o, parts[parts.length - 1]];
}

// kerangka panel hasil (skema, pesan, ringkasan, tab)
export function resultsShell(tabs) {
  return `<section class="card glass scheme-card"><div class="surface" data-measure><div data-slot="scheme"></div></div><div data-slot="messages"></div></section>
  <div class="summary" data-slot="summary"></div>
  <nav class="pill tabs" role="tablist" aria-label="Tampilan hasil">${tabs.map((t, i) => `<button type="button" role="tab" class="${i ? '' : 'on'}" data-tab="${t.id}" aria-selected="${!i}">${t.label}</button>`).join('')}</nav>
  ${tabs.map((t, i) => `<div class="pane${i ? '' : ' on'}" data-pane="${t.id}">${t.html}</div>`).join('')}`;
}

export function bindTabs(root, signal) {
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b || !root.contains(b)) return;
    root.querySelectorAll('[data-tab]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', String(x === b)); });
    root.querySelectorAll('[data-pane]').forEach((x) => x.classList.toggle('on', x.dataset.pane === b.dataset.tab));
  }, { signal });
}

// lebar gambar (px) = lebar permukaan skema; cadangan saat tersembunyi (tab HP)
export function drawWidth(root) {
  const el = root.querySelector('[data-measure]');
  const w = el ? el.clientWidth : 0;
  return Math.max(320, Math.min(1400, Math.round(w > 40 ? w : (window.innerWidth || 1000) - 40)));
}

// kursor nilai pada diagram balok; at(x) → nilai pada x (sudah diskalakan)
export function attachHover(svg, at, signal) {
  const d = svg.dataset;
  const L = +d.l, X0 = +d.x0, X1 = +d.x1, W = +d.w, top = +d.top, bot = +d.bot, vmin = +d.vmin, vmax = +d.vmax;
  const g = svg.querySelector('.cursor');
  if (!g) return;
  const line = g.querySelector('line'), dot = g.querySelector('circle'), txt = g.querySelector('text');
  const move = (ev) => {
    const pt = ev.touches ? ev.touches[0] : ev;
    const rect = svg.getBoundingClientRect();
    const vx = ((pt.clientX - rect.left) / rect.width) * W;
    const x = Math.min(L, Math.max(0, ((vx - X0) / (X1 - X0)) * L));
    const val = at(x);
    const px = X0 + (x / L) * (X1 - X0);
    const py = top + ((vmax - val) / (vmax - vmin)) * (bot - top);
    g.style.display = '';
    line.setAttribute('x1', px); line.setAttribute('x2', px);
    dot.setAttribute('cx', px); dot.setAttribute('cy', py);
    txt.setAttribute('x', px + (px > W * 0.7 ? -10 : 10));
    txt.setAttribute('text-anchor', px > W * 0.7 ? 'end' : 'start');
    txt.textContent = `x = ${fmtText(x, 2)} m → ${fmtText(val, 3)} ${d.unit}`;
  };
  svg.addEventListener('pointermove', move, { signal });
  svg.addEventListener('touchmove', move, { passive: true, signal });
  svg.addEventListener('pointerleave', () => { g.style.display = 'none'; }, { signal });
}

export const stat = (lab, v, unit, d = 3, sub = (s) => s) =>
  `<div class="stat"><span>${sub(lab)}</span><b>${fmt(v, d)}</b><em>${unit}</em></div>`;

// pasang ulang gambar saat lebar berubah
export function onResize(el, fn, signal) {
  let last = el.clientWidth, t;
  const ro = new ResizeObserver(() => {
    const w = el.clientWidth;
    if (Math.abs(w - last) < 8) return;
    last = w;
    clearTimeout(t);
    t = setTimeout(() => { if (!signal.aborted) fn(); }, 120);
  });
  ro.observe(el);
  signal.addEventListener('abort', () => { clearTimeout(t); ro.disconnect(); });
}
