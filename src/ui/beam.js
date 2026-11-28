/*
 * Statika — mode Balok: input, ringkasan, diagram, langkah, garis pengaruh, cek titik.
 */
import * as SFmt from '../core/format.js';
import * as BeamSolver from '../core/solver.js';
import * as BeamIL from '../core/influence.js';
import * as BeamSteps from '../core/steps.js';
import { beamScheme, plot, ilPlot } from '../draw/beam.js';
import { num, str, numList, inp, del, card, tip, empty, clone, storeGet, storeSet, getParent, resultsShell, bindTabs, drawWidth, attachHover, onResize } from './shared.js';

const STORE = 'statika.model.v2';
const fmt = (v, d) => SFmt.fmt(v, d);
const DEFAULT_EI = { E: 200000, I: 1e8 };

export const PRESETS = [
  { name: 'Balok sederhana — beban terpusat', m: { unit: 'kN', L: 6, supports: [{ type: 'pin', x: 0 }, { type: 'roller', x: 6 }], loads: [{ type: 'point', x: 2, P: 10 }] } },
  { name: 'Balok sederhana — beban merata penuh', m: { unit: 'kN', L: 6, supports: [{ type: 'pin', x: 0 }, { type: 'roller', x: 6 }], loads: [{ type: 'udl', x1: 0, x2: 6, w1: 5, w2: 5 }] } },
  { name: 'Balok sederhana — kombinasi beban', m: { unit: 'kN', L: 8, supports: [{ type: 'pin', x: 0 }, { type: 'roller', x: 8 }], loads: [{ type: 'point', x: 2, P: 20 }, { type: 'udl', x1: 4, x2: 8, w1: 10, w2: 10 }, { type: 'moment', x: 3, M: 15 }] } },
  { name: 'Balok dengan beban miring', m: { unit: 'kN', L: 10, supports: [{ type: 'pin', x: 0 }, { type: 'roller', x: 10 }], loads: [{ type: 'point', x: 3, P: 20, angle: 60 }, { type: 'point', x: 7, P: 15, angle: 120 }] } },
  { name: 'Balok Gerber satu sendi', m: { unit: 'kN', L: 12, hinges: [8], supports: [{ type: 'pin', x: 0 }, { type: 'roller', x: 6 }, { type: 'roller', x: 12 }], loads: [{ type: 'udl', x1: 0, x2: 12, w1: 10, w2: 10 }] } },
  { name: 'Muatan tak langsung (gelagar melintang tiap 4 m)', m: { unit: 'kN', L: 16, supports: [{ type: 'pin', x: 0 }, { type: 'roller', x: 16 }], indirect: { enabled: true, nodes: [0, 4, 8, 12, 16] }, loads: [{ type: 'udl', x1: 0, x2: 16, w1: 8, w2: 8 }, { type: 'point', x: 6, P: 30, angle: 90 }] } },
  { name: 'Garis pengaruh + beban berjalan truk', m: { unit: 'kN', L: 20, supports: [{ type: 'pin', x: 0 }, { type: 'roller', x: 20 }], loads: [{ type: 'udl', x1: 0, x2: 20, w1: 5, w2: 5 }],
    ilcfg: { x: 8, R: true, M: true, D: true, direct: false, train: { points: [{ d: 0, P: 50 }, { d: 4, P: 100 }, { d: 8, P: 100 }], udls: [] } } } },
  { name: 'Balok sederhana — beban segitiga', m: { unit: 'kN', L: 6, supports: [{ type: 'pin', x: 0 }, { type: 'roller', x: 6 }], loads: [{ type: 'udl', x1: 0, x2: 6, w1: 0, w2: 12 }] } },
  { name: 'Kantilever — beban ujung + merata', m: { unit: 'kN', L: 4, supports: [{ type: 'fixed', x: 0 }], loads: [{ type: 'point', x: 4, P: 8 }, { type: 'udl', x1: 0, x2: 4, w1: 3, w2: 3 }] } },
  { name: 'Balok overhang (kantilever dua sisi)', m: { unit: 'kN', L: 10, supports: [{ type: 'pin', x: 2 }, { type: 'roller', x: 8 }], loads: [{ type: 'point', x: 0, P: 5 }, { type: 'point', x: 10, P: 5 }, { type: 'udl', x1: 2, x2: 8, w1: 4, w2: 4 }] } },
  { name: 'Jepit – rol (statis tak tentu)', m: { unit: 'kN', L: 6, supports: [{ type: 'fixed', x: 0 }, { type: 'roller', x: 6 }], loads: [{ type: 'udl', x1: 0, x2: 6, w1: 8, w2: 8 }] } },
  { name: 'Jepit – jepit, beban terpusat', m: { unit: 'kN', L: 6, supports: [{ type: 'fixed', x: 0 }, { type: 'fixed', x: 6 }], loads: [{ type: 'point', x: 2, P: 30 }] } },
  { name: 'Balok menerus dua bentang', m: { unit: 'kN', L: 10, supports: [{ type: 'pin', x: 0 }, { type: 'roller', x: 5 }, { type: 'roller', x: 10 }], loads: [{ type: 'udl', x1: 0, x2: 10, w1: 6, w2: 6 }, { type: 'point', x: 7.5, P: 12 }] } },
];

export function sanitize(m) {
  const n = (v) => (v === '' || v === null || v === undefined ? NaN : Number.isFinite(+v) ? +v : NaN);
  const arr = (a) => (Array.isArray(a) ? a.filter((q) => q && typeof q === 'object') : []);
  const il = m.ilcfg && typeof m.ilcfg === 'object' ? m.ilcfg : {}, tr = il.train && typeof il.train === 'object' ? il.train : {};
  return {
    unit: m.unit === 'kN' ? 'kN' : 't',
    L: n(m.L),
    E: m.E === undefined ? DEFAULT_EI.E : n(m.E),
    I: m.I === undefined ? DEFAULT_EI.I : n(m.I),
    supports: arr(m.supports).filter((s) => ['pin', 'roller', 'fixed'].includes(s.type)).map((s) => ({ type: s.type, x: n(s.x) })),
    hinges: (Array.isArray(m.hinges) ? m.hinges : []).map(n),
    loads: arr(m.loads).filter((l) => ['point', 'udl', 'moment'].includes(l.type)).map((l) =>
      l.type === 'point' ? { type: 'point', x: n(l.x), P: n(l.P), angle: l.angle === undefined ? 90 : n(l.angle) }
        : l.type === 'moment' ? { type: 'moment', x: n(l.x), M: n(l.M) }
          : { type: 'udl', x1: n(l.x1), x2: n(l.x2), w1: n(l.w1), w2: n(l.w2) }),
    indirect: { enabled: !!(m.indirect && m.indirect.enabled), nodes: (m.indirect && Array.isArray(m.indirect.nodes) ? m.indirect.nodes : []).map(n).filter(Number.isFinite) },
    ilcfg: {
      x: il.x === undefined ? n(m.L) / 2 : n(il.x),
      R: il.R !== false, M: il.M !== false, D: il.D !== false, direct: !!il.direct,
      train: { points: arr(tr.points).map((q) => ({ d: n(q.d), P: n(q.P) })), udls: arr(tr.udls).map((q) => ({ d1: n(q.d1), d2: n(q.d2), q: n(q.q) })) },
    },
  };
}

const SUP = { pin: 'Sendi', roller: 'Rol', fixed: 'Jepit' };
const LOADN = { point: 'Terpusat', udl: 'Merata', moment: 'Momen' };
const unitSel = '<select data-field="unit" aria-label="Satuan gaya"><option value="t">ton · t, tm, t/m</option><option value="kN">kN · kN, kN·m, kN/m</option></select>';

function inputTemplate() {
  return card('Soal', `
      <label class="field"><span>Mulai dari contoh</span><select data-field="preset"><option value="">— pilih contoh —</option>${PRESETS.map((p, i) => `<option value="${i}">${p.name}</option>`).join('')}</select></label>
      <div class="grid2"><label class="field"><span>Panjang balok L (m)</span><input data-field="L" type="text" inputmode="decimal"></label>
      <label class="field"><span>Satuan</span>${unitSel}</label></div>`) +
    card('Tumpuan', `<div class="list" data-list="supports"></div><div class="adders"><button type="button" class="chip" data-add-support="pin">+ Sendi</button><button type="button" class="chip" data-add-support="roller">+ Rol</button><button type="button" class="chip" data-add-support="fixed">+ Jepit</button></div>`) +
    card('Beban', `<div class="list" data-list="loads"></div><div class="adders"><button type="button" class="chip" data-add-load="point">+ Terpusat</button><button type="button" class="chip" data-add-load="udl">+ Merata</button><button type="button" class="chip" data-add-load="moment">+ Momen</button></div>
      ${tip('Beban positif ke bawah. α diukur searah jarum jam dari sumbu +x: 90° = tegak ke bawah, 45° = miring ke kanan bawah, 135° = miring ke kiri bawah, 0° = horizontal ke kanan. Momen positif searah jarum jam (↻). Beban segitiga/trapesium: isi q awal dan q akhir berbeda.')}`) +
    card('Sendi Gerber', `<div class="list" data-list="hinges"></div><div class="adders"><button type="button" class="chip" data-act="add-hinge">+ Sendi dalam (S)</button></div>${tip('Sendi dalam meneruskan gaya lintang tetapi momennya nol. Langkah perhitungan memisahkan balok anak dan balok induk.')}`, { open: false, tag: 'balok Gerber', id: 'c-hinge' }) +
    card('Muatan tak langsung', `<label class="check"><input type="checkbox" data-field="ind-on"> Beban lewat gelagar memanjang &amp; melintang</label>
      <div data-box="ind" hidden>
        <label class="field"><span>Posisi gelagar melintang x (m), pisahkan dengan spasi atau ;</span><input data-field="ind-nodes" type="text"></label>
        <div class="row-inline"><label class="mf"><span>λ</span><input data-field="ind-step" type="text" inputmode="decimal" placeholder="3"><em>m</em></label><button type="button" class="chip" data-act="ind-fill">Isi otomatis 0 … L</button></div>
        ${tip('Tiap panel gelagar memanjang dihitung sebagai balok sederhana, lalu reaksinya menjadi beban titik pada gelagar induk.')}
      </div>`, { open: false, tag: 'gelagar melintang', id: 'c-ind' }) +
    card('Material & penampang', `<div class="grid2"><label class="field"><span>E (MPa)</span><input data-field="E" type="text" inputmode="decimal"></label><label class="field"><span>I (mm⁴)</span><input data-field="I" type="text" inputmode="decimal"></label></div>
      <div class="row-inline"><label class="mf"><span>b</span><input data-field="rb" type="text" inputmode="decimal" value="300"><em>mm</em></label><label class="mf"><span>h</span><input data-field="rh" type="text" inputmode="decimal" value="500"><em>mm</em></label><button type="button" class="chip" data-act="rect">I = b·h³/12</button></div>
      <p class="hint">Beton: E = 4700√f′c MPa (SNI 2847). Baja: E = 200 000 MPa.</p>`, { open: false, tag: 'untuk lendutan' });
}

const TABS = [
  { id: 'diagram', label: 'Diagram', html: '<div class="card glass"><div class="surface plots" data-slot="diagrams"></div></div>' },
  { id: 'steps', label: 'Langkah', html: '<div class="card glass steps" data-slot="steps"></div>' },
  { id: 'il', label: 'Garis pengaruh', html: `<div class="card glass il-cfg">
      <div class="row-inline wrap"><label class="mf"><span>Titik X</span><input data-field="il-x" type="text" inputmode="decimal"><em>m</em></label>
      <label class="check"><input type="checkbox" data-il="R"> Reaksi</label><label class="check"><input type="checkbox" data-il="M"> <span>M<sub>X</sub></span></label><label class="check"><input type="checkbox" data-il="D"> <span>D<sub>X</sub></span></label>
      <label class="check" data-box="il-direct"><input type="checkbox" data-il="direct"> Abaikan gelagar melintang</label></div>
      <details class="sub-d"><summary>Beban berjalan (opsional)</summary>
        ${tip('Jarak d diukur dari beban terdepan (paling kiri saat rangkaian bergerak). Contoh: tiga roda 2 t berjarak 3 m → d = 0, 3, 6.')}
        <div class="list" data-list="train-pts"></div><div class="list" data-list="train-udls"></div>
        <div class="adders"><button type="button" class="chip" data-act="add-tp">+ Beban terpusat</button><button type="button" class="chip" data-act="add-tu">+ Beban merata</button><button type="button" class="chip ghost" data-act="clr-train">Kosongkan</button></div>
      </details></div><div class="card glass steps" data-slot="il-out"></div>` },
  { id: 'probe', label: 'Cek titik', html: '<div class="card glass"><label class="mf wide"><span>Posisi x</span><input data-field="probe-x" type="text" inputmode="decimal" value="0"><em>m</em></label><div data-slot="probe"></div></div>' },
];

export function mountBeam(aside, results, shell, initial) {
  const ac = new AbortController();
  const { signal } = ac;
  const q = (s) => aside.querySelector(s) || results.querySelector(s);
  const slot = (n) => results.querySelector(`[data-slot="${n}"]`);
  let model = initial ? sanitize(initial) : sanitize(storeGet(STORE) || { ...PRESETS[2].m, ...DEFAULT_EI });
  let result = null, timer = null;
  const U = () => SFmt.units(model.unit);
  const save = () => storeSet(STORE, model);

  aside.innerHTML = inputTemplate();
  results.innerHTML = resultsShell(TABS);
  bindTabs(results, signal);

  function renderInputs() {
    const u = U();
    q('[data-field="L"]').value = str(model.L);
    q('[data-field="unit"]').value = model.unit;
    q('[data-field="E"]').value = str(model.E);
    q('[data-field="I"]').value = str(model.I);
    q('[data-list="supports"]').innerHTML = model.supports.map((s, i) => `<div class="row">
        <select data-path="supports.${i}.type" aria-label="Jenis tumpuan">${Object.entries(SUP).map(([k, v]) => `<option value="${k}"${k === s.type ? ' selected' : ''}>${v}</option>`).join('')}</select>
        ${inp(`supports.${i}.x`, s.x, 'x', 'm')}${del(`supports.${i}`)}</div>`).join('') || empty('Belum ada tumpuan.');
    q('[data-list="hinges"]').innerHTML = model.hinges.map((h, i) => `<div class="row"><b class="badge">S${i + 1}</b>${inp(`hinges.${i}`, h, 'x', 'm')}${del(`hinges.${i}`)}</div>`).join('') || empty('Tidak ada sendi dalam.');
    if (model.hinges.length) q('#c-hinge').open = true;
    const cnt = { point: 0, udl: 0, moment: 0 }, pre = { point: 'P', udl: 'q', moment: 'M' };
    q('[data-list="loads"]').innerHTML = model.loads.map((l, i) => {
      const lab = pre[l.type] + ++cnt[l.type];
      let fl;
      if (l.type === 'point') fl = inp(`loads.${i}.P`, l.P, 'P', u.F) + inp(`loads.${i}.x`, l.x, 'x', 'm') + inp(`loads.${i}.angle`, l.angle, 'α', '°');
      else if (l.type === 'moment') fl = inp(`loads.${i}.M`, l.M, 'M', u.M) + inp(`loads.${i}.x`, l.x, 'x', 'm');
      else fl = inp(`loads.${i}.w1`, l.w1, 'q₁', u.q) + inp(`loads.${i}.w2`, l.w2, 'q₂', u.q) + inp(`loads.${i}.x1`, l.x1, 'x₁', 'm') + inp(`loads.${i}.x2`, l.x2, 'x₂', 'm');
      return `<div class="item t-${l.type}"><div class="item-h"><b>${lab}</b><span>${LOADN[l.type]}</span>${del(`loads.${i}`)}</div><div class="item-f">${fl}</div></div>`;
    }).join('') || empty('Belum ada beban.');
    q('[data-field="ind-on"]').checked = model.indirect.enabled;
    q('[data-box="ind"]').hidden = !model.indirect.enabled;
    if (model.indirect.enabled) q('#c-ind').open = true;
    q('[data-field="ind-nodes"]').value = model.indirect.nodes.map(str).join('; ');
    const c = model.ilcfg;
    q('[data-field="il-x"]').value = str(c.x);
    ['R', 'M', 'D', 'direct'].forEach((k) => { q(`[data-il="${k}"]`).checked = c[k]; });
    q('[data-box="il-direct"]').hidden = !model.indirect.enabled;
    q('[data-list="train-pts"]').innerHTML = c.train.points.map((p, i) => `<div class="row"><b class="badge">P${i + 1}</b>${inp(`ilcfg.train.points.${i}.P`, p.P, 'P', u.F)}${inp(`ilcfg.train.points.${i}.d`, p.d, 'd', 'm')}${del(`ilcfg.train.points.${i}`)}</div>`).join('');
    q('[data-list="train-udls"]').innerHTML = c.train.udls.map((p, i) => `<div class="row"><b class="badge">q</b>${inp(`ilcfg.train.udls.${i}.q`, p.q, 'q', u.q)}${inp(`ilcfg.train.udls.${i}.d1`, p.d1, 'd₁', 'm')}${inp(`ilcfg.train.udls.${i}.d2`, p.d2, 'd₂', 'm')}${del(`ilcfg.train.udls.${i}`)}</div>`).join('');
  }

  const schedule = () => { clearTimeout(timer); timer = setTimeout(update, 150); };
  function solverModel() {
    const m = clone(model);
    delete m.ilcfg;
    m.hinges = m.hinges.filter(Number.isFinite);
    return m;
  }

  function update() {
    save();
    const sm = solverModel();
    result = BeamSolver.solve(sm);
    const W = drawWidth(results);
    slot('scheme').innerHTML = beamScheme(sm, result, { W });
    if (!result.ok) {
      slot('messages').innerHTML = `<div class="msg err">${result.errors.map((e) => `<div>${e}</div>`).join('')}</div>`;
      slot('summary').innerHTML = '';
      slot('diagrams').innerHTML = empty('Lengkapi data untuk melihat diagram.');
      slot('steps').innerHTML = empty('Lengkapi data untuk melihat langkah perhitungan.');
      slot('il-out').innerHTML = '';
      slot('probe').innerHTML = '';
      return;
    }
    slot('messages').innerHTML = result.warnings.map((w) => `<div class="msg warn">${w}</div>`).join('');
    renderSummary();
    renderDiagrams(W);
    slot('steps').innerHTML = BeamSteps.build(result);
    renderIL(W);
    renderProbe();
  }

  function renderSummary() {
    const r = result, e = r.extremes, u = U();
    const st = (lab, v, unit, d = 3) => `<div class="stat"><span>${SFmt.sub(lab)}</span><b>${fmt(v, d)}</b><em>${unit}</em></div>`;
    let reac = r.reactions.map((x) => st(x.label, x.value, x.kind === 'R' ? u.F : u.M)).join('');
    r.supports.forEach((x) => { if (Math.abs(x.H || 0) > 1e-9) reac += st('H' + x.label, x.H, u.F); });
    const mst = (t, x, ok) => `<div class="stat"><span>${t}</span><b>${ok(x.v) ? fmt(x.v, 3) : '—'}</b><em>${ok(x.v) ? `${u.M} @ ${fmt(x.x, 2)} m` : 'tidak ada'}</em></div>`;
    const worst = Math.abs(e.ymin.v) >= Math.abs(e.ymax.v) ? e.ymin : e.ymax;
    const kN = r.unit === 't' ? 9.80665 : 1;
    const defl = r.EI ? `<div class="stat"><span>Lendutan maks.</span><b>${fmt((worst.v * kN / r.EI) * 1000, 2)}</b><em>mm @ ${fmt(worst.x, 2)} m</em></div>` : '';
    const kind = [r.determinate ? 'Statis tertentu' : `Statis tak tentu derajat ${r.degree}`];
    if (r.hinges && r.hinges.length) kind.push(`balok Gerber (${r.hinges.length} sendi)`);
    if (r.indirect && r.indirect.nodes) kind.push('muatan tak langsung');
    slot('summary').innerHTML = `
      <div class="sum glass"><h4>Reaksi tumpuan</h4><div class="stats">${reac}</div></div>
      <div class="sum glass"><h4>Nilai maksimum</h4><div class="stats">
        <div class="stat"><span>|D| maks.</span><b>${fmt(Math.max(Math.abs(e.Vmax.v), Math.abs(e.Vmin.v)), 3)}</b><em>${u.F}</em></div>
        ${mst('M maks. (+)', e.Mmax, (v) => v > 1e-9)}${mst('M maks. (−)', e.Mmin, (v) => v < -1e-9)}${defl}</div></div>
      <div class="sum glass kind"><h4>Jenis struktur</h4><p>${kind.join(', ')}</p></div>`;
  }

  function keyPoints(key) {
    const out = [], Pl = BeamSolver.poly;
    const kN = result.unit === 't' ? 9.80665 : 1;
    result.segs.forEach((s) => {
      const p = s[key === 'y' ? 'EIy' : key];
      const div = key === 'y' ? (result.EI || 1) / kN : 1;
      (key === 'M' ? s.Vzero || [] : []).forEach((x) => out.unshift({ x, v: Pl.eval(p, x) / div }));
      out.push({ x: s.a, v: Pl.eval(p, s.a) / div }, { x: s.b, v: Pl.eval(p, s.b) / div });
    });
    if (key === 'y') {
      const e = result.extremes;
      [e.ymin, e.ymax].forEach((x) => { if (Math.abs(x.v) > 1e-12) out.unshift({ x: x.x, v: (x.v * kN) / (result.EI || 1) }); });
    }
    return out.filter((x) => Number.isFinite(x.v));
  }

  function renderDiagrams(W) {
    const pts = BeamSolver.sample(result, 120);
    const L = result.L, u = U(), hasEI = !!result.EI;
    const kN = result.unit === 't' ? 9.80665 : 1;
    if (hasEI) pts.forEach((p) => { p.yy = p.y * kN; });
    const hasN = result.segs.some((s) => Math.abs(s.N[0]) > 1e-9);
    const el = slot('diagrams');
    el.innerHTML =
      plot({ pts, key: 'M', title: 'Bidang momen M(x)', sym: 'M', unit: u.M, cls: 'p-m', L, jumps: keyPoints('M'), W }) +
      plot({ pts, key: 'V', title: 'Bidang gaya lintang D(x)', sym: 'D', unit: u.F, cls: 'p-v', L, jumps: keyPoints('V'), W }) +
      (hasN ? plot({ pts, key: 'N', title: 'Bidang gaya normal N(x), + tarik', sym: 'N', unit: u.F, cls: 'p-n', L, jumps: keyPoints('N'), W }) : '') +
      plot({ pts, key: hasEI ? 'yy' : 'EIy', scale: hasEI ? 1000 : 1, title: hasEI ? 'Lendutan y(x)' : 'EI·y(x)', sym: 'y', unit: hasEI ? 'mm' : `${u.M}·m²`, cls: 'p-y', L, jumps: hasEI ? keyPoints('y') : [], W }) +
      '<p class="hint">Geser kursor atau jari di atas diagram untuk membaca nilai di setiap titik. M positif (serat bawah tertarik) digambar di atas sumbu x; nilai negatif diarsir.</p>';
    el.querySelectorAll('svg.plot').forEach((svg) => {
      const key = svg.dataset.key, sc = +svg.dataset.scale;
      attachHover(svg, (x) => { const v = result.at(x); return (key === 'yy' ? v.y * kN : v[key]) * sc; }, signal);
    });
  }

  function renderIL(W = drawWidth(results)) {
    const out = slot('il-out');
    const c = model.ilcfg;
    const sm = solverModel();
    sm.il = { direct: c.direct };
    const items = [];
    const lab = (x) => result.labelAt(x) || 'X';
    if (c.R) result.supports.forEach((s) => {
      items.push({ name: `V<sub>${s.label}</sub>`, qty: { type: 'R', x: s.x }, moving: true });
      if (s.type === 'fixed') items.push({ name: `M<sub>${s.label}</sub>`, qty: { type: 'MR', x: s.x }, moving: true });
    });
    const X = c.x;
    const xOk = Number.isFinite(X) && X >= 0 && X <= result.L;
    if (xOk) {
      const xl = lab(X);
      if (c.M) items.push({ name: `M<sub>${xl}</sub>`, qty: { type: 'M', x: X }, moving: true });
      if (c.D) items.push({ name: `D<sub>${xl}</sub>`, qty: { type: 'D', x: X }, moving: true });
    }
    if (!items.length) { out.innerHTML = empty(xOk ? 'Pilih minimal satu besaran.' : `Isi titik tinjau X antara 0 dan ${fmt(result.L)} m.`); return; }
    for (const it of items) {
      const il = BeamIL.influenceLine(sm, it.qty);
      if (!il.ok) { out.innerHTML = `<div class="msg err">${(il.errors || ['Garis pengaruh tidak dapat dihitung.']).join('<br>')}</div>`; return; }
      it.il = il;
    }
    const tr = c.train;
    const clean = { points: tr.points.filter((p) => Number.isFinite(p.P) && Number.isFinite(p.d)), udls: tr.udls.filter((p) => [p.q, p.d1, p.d2].every(Number.isFinite) && p.d2 > p.d1) };
    const hasTrain = clean.points.length || clean.udls.length;
    out.innerHTML = (xOk ? `<p class="note">Titik tinjau X di x = ${fmt(X)} m${result.labelAt(X) ? ` (titik ${result.labelAt(X)})` : ''}.</p>` : '') +
      BeamSteps.buildIL(result, items, hasTrain ? clean : null);
    const w = Math.max(320, W - 24);
    out.querySelectorAll('.ilplot').forEach((el) => {
      const it = items[+el.dataset.il];
      el.innerHTML = ilPlot(it.il, { title: `Garis pengaruh ${it.name.replace(/<\/?sub>/g, '')}`, L: result.L, labels: result.labels || [], W: w });
    });
  }

  function renderProbe() {
    if (!result || !result.ok) return;
    const u = U();
    const x = num(q('[data-field="probe-x"]').value);
    const out = slot('probe');
    if (!Number.isFinite(x) || x < 0 || x > result.L) { out.innerHTML = `<p class="msg warn">Isi x antara 0 dan ${fmt(result.L)} m.</p>`; return; }
    const l = result.at(x, 'L'), r = result.at(x, 'R');
    const two = (a, b, d = 3) => (Math.abs(a - b) > 1e-9 ? `${fmt(a, d)} (kiri) / ${fmt(b, d)} (kanan)` : fmt(b, d));
    const lx = x <= 1e-12 ? r : l, rx = x >= result.L - 1e-12 ? l : r;
    const kN = result.unit === 't' ? 9.80665 : 1;
    out.innerHTML = `<table class="tbl probe"><tbody>
      <tr><td>Momen M</td><td><b>${two(lx.M, rx.M)}</b> ${u.M}</td></tr>
      <tr><td>Gaya lintang D</td><td><b>${two(lx.V, rx.V)}</b> ${u.F}</td></tr>
      <tr><td>Gaya normal N</td><td><b>${two(lx.N, rx.N)}</b> ${u.F}</td></tr>
      ${result.EI ? `<tr><td>Putaran sudut θ</td><td><b>${fmt(rx.th * kN, 6)}</b> rad</td></tr><tr><td>Lendutan y</td><td><b>${fmt(rx.y * kN * 1000, 3)}</b> mm</td></tr>`
        : `<tr><td>EI·y</td><td><b>${fmt(rx.EIy, 3)}</b> ${u.M}·m²</td></tr>`}</tbody></table>`;
  }

  // ---------- event ----------
  const rerender = () => { renderInputs(); update(); };
  const onAll = (type, fn) => { aside.addEventListener(type, fn, { signal }); results.addEventListener(type, fn, { signal }); };

  onAll('input', (e) => {
    const t = e.target, fld = t.dataset.field;
    if (t.dataset.path && t.tagName === 'INPUT') { const [o, k] = getParent(model, t.dataset.path); o[k] = num(t.value); schedule(); return; }
    if (fld === 'L') { model.L = num(t.value); schedule(); }
    else if (fld === 'E') { model.E = num(t.value); schedule(); }
    else if (fld === 'I') { model.I = num(t.value); schedule(); }
    else if (fld === 'ind-nodes') { model.indirect.nodes = numList(t.value); schedule(); }
    else if (fld === 'il-x') { model.ilcfg.x = num(t.value); clearTimeout(timer); timer = setTimeout(() => { save(); if (result && result.ok) renderIL(); }, 200); }
    else if (fld === 'probe-x') renderProbe();
  });
  onAll('change', (e) => {
    const t = e.target, fld = t.dataset.field;
    if (t.dataset.path && t.tagName === 'SELECT') { const [o, k] = getParent(model, t.dataset.path); o[k] = t.value; update(); return; }
    if (t.dataset.il) { model.ilcfg[t.dataset.il] = t.checked; save(); if (result && result.ok) renderIL(); return; }
    if (fld === 'preset' && t.value !== '') {
      const p = PRESETS[+t.value];
      model = sanitize({ ...clone(p.m), E: model.E, I: model.I });
      rerender();
      t.value = '';
      shell.toast(`Contoh dimuat: ${p.name}`);
    } else if (fld === 'unit') { model.unit = t.value; rerender(); }
    else if (fld === 'ind-on') {
      model.indirect.enabled = t.checked;
      if (model.indirect.enabled && model.indirect.nodes.length < 2 && Number.isFinite(model.L)) {
        const n = Math.max(2, Math.round(model.L / 3));
        model.indirect.nodes = Array.from({ length: n + 1 }, (_, i) => +((model.L * i) / n).toFixed(6));
      }
      rerender();
    }
  });
  onAll('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    const d = t.dataset;
    if (d.del) { const [o, k] = getParent(model, d.del); o.splice(+k, 1); rerender(); }
    else if (d.addSupport) {
      const L = Number.isFinite(model.L) ? model.L : 0, used = model.supports.map((s) => s.x);
      model.supports.push({ type: d.addSupport, x: !used.includes(0) ? 0 : !used.includes(L) ? L : L / 2 });
      rerender();
    } else if (d.addLoad) {
      const L = Number.isFinite(model.L) ? model.L : 1, big = model.unit === 't' ? 1 : 10, ty = d.addLoad;
      model.loads.push(ty === 'point' ? { type: 'point', x: L / 2, P: 2 * big, angle: 90 } : ty === 'moment' ? { type: 'moment', x: L / 2, M: 2 * big } : { type: 'udl', x1: 0, x2: L, w1: big, w2: big });
      rerender();
    } else if (d.act === 'add-hinge') { model.hinges.push(Number.isFinite(model.L) ? model.L / 2 : 0); rerender(); }
    else if (d.act === 'ind-fill') {
      const st = num(q('[data-field="ind-step"]').value);
      if (!(st > 0) || !(model.L > 0)) { shell.toast('Isi jarak λ dan panjang balok terlebih dahulu.'); return; }
      const nodes = [];
      for (let x = 0; x < model.L - 1e-9; x += st) nodes.push(+x.toFixed(6));
      nodes.push(model.L);
      model.indirect.nodes = nodes;
      rerender();
    } else if (d.act === 'rect') {
      const b = num(q('[data-field="rb"]').value), h = num(q('[data-field="rh"]').value);
      if (b > 0 && h > 0) { model.I = (b * h ** 3) / 12; q('[data-field="I"]').value = str(model.I); update(); shell.toast(`I = ${SFmt.fmtText(model.I, 0)} mm⁴`); }
    } else if (d.act === 'add-tp') {
      const pts = model.ilcfg.train.points, last = pts.length ? pts[pts.length - 1].d : -2;
      pts.push({ d: (Number.isFinite(last) ? last : 0) + 2, P: model.unit === 't' ? 2 : 20 });
      rerender();
    } else if (d.act === 'add-tu') { model.ilcfg.train.udls.push({ d1: 0, d2: 3, q: model.unit === 't' ? 1.5 : 15 }); rerender(); }
    else if (d.act === 'clr-train') { model.ilcfg.train = { points: [], udls: [] }; rerender(); }
  });

  onResize(results, () => { if (result) update(); }, signal);
  renderInputs();
  update();

  return {
    destroy() { clearTimeout(timer); ac.abort(); },
    model: () => model,
  };
}
