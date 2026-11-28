/*
 * Statika — kerangka aplikasi: ganti mode, tema, bagikan, cetak, tab HP.
 */
import './styles.css';
import { mountBeam } from './ui/beam.js';
import { mountFrame } from './ui/frame.js';
import { encodeHash, decodeHash } from './ui/share.js';
import { storeGet, storeSet } from './ui/shared.js';

const $ = (s) => document.querySelector(s);
const aside = $('#input');
const results = $('#results');
const MODES = { beam: mountBeam, frame: mountFrame };
let current = null, mode = null;

let toastTimer;
function toast(t) {
  const el = $('#toast');
  el.textContent = t;
  el.hidden = false;
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}
const shell = { toast };

function setMode(m, initial) {
  if (!MODES[m]) m = 'beam';
  if (current) current.destroy();
  mode = m;
  storeSet('statika.mode', m);
  document.querySelectorAll('[data-mode]').forEach((b) => { const on = b.dataset.mode === m; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
  document.title = m === 'beam' ? 'Statika — Balok' : 'Statika — Portal & rangka 2D';
  try {
    current = MODES[m](aside, results, shell, initial);
  } catch (e) {
    if (!initial) throw e;
    toast('Tautan tidak dapat dibaca; memuat soal terakhir.');
    current = MODES[m](aside, results, shell, null);
  }
}

// tema: auto → terang → gelap
const THEMES = ['auto', 'light', 'dark'];
const THEME_LABEL = { auto: 'Tema: otomatis', light: 'Tema: terang', dark: 'Tema: gelap' };
function applyTheme(t) {
  if (t === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  const b = $('#btn-theme');
  b.dataset.state = t;
  b.title = THEME_LABEL[t];
  b.setAttribute('aria-label', THEME_LABEL[t]);
}
let theme = storeGet('statika.theme') || 'auto';
applyTheme(theme);
$('#btn-theme').addEventListener('click', () => {
  theme = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
  storeSet('statika.theme', theme);
  applyTheme(theme);
  toast(THEME_LABEL[theme]);
});

document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { if (b.dataset.mode !== mode) { history.replaceState(null, '', location.pathname); setMode(b.dataset.mode); } }));

$('#btn-share').addEventListener('click', async () => {
  const url = location.origin + location.pathname + encodeHash(mode, current.model());
  history.replaceState(null, '', url);
  try { await navigator.clipboard.writeText(url); toast('Tautan disalin. Orang lain akan melihat soal yang sama.'); }
  catch (e) { toast('Tautan ada di bilah alamat browser.'); }
});
$('#btn-print').addEventListener('click', () => {
  document.querySelectorAll('details.det, details.card').forEach((d) => { d.open = true; });
  document.querySelectorAll('[data-pane]').forEach((p) => p.classList.add('print'));
  window.print();
  document.querySelectorAll('[data-pane]').forEach((p) => p.classList.remove('print'));
});

// tab Input / Hasil di layar sempit
document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => {
  document.body.dataset.view = b.dataset.view;
  document.querySelectorAll('[data-view]').forEach((x) => x.classList.toggle('on', x === b));
  window.scrollTo({ top: 0, behavior: 'smooth' });
}));
document.body.dataset.view = 'results';

const fromLink = decodeHash(location.hash);
const q = new URLSearchParams(location.search).get('mode');
setMode(fromLink ? fromLink.mode : q || storeGet('statika.mode') || 'beam', fromLink ? fromLink.model : null);
