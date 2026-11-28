/*
 * Statika — mode Portal & rangka 2D.
 */
import * as SFmt from '../core/format.js';
import * as BeamSolver from '../core/solver.js';
import * as FrameSolver from '../core/frame.js';
import * as FrameSteps from '../core/frame-steps.js';
import { frameScheme, frameDiagram } from '../draw/frame.js';
import { ilPlot } from '../draw/beam.js';
import { num, inp, del, card, tip, empty, clone, escA, storeGet, storeSet, resultsShell, bindTabs, drawWidth, onResize } from './shared.js';

const STORE = 'statika.frame.v1';
const fmt = (v, d) => SFmt.fmt(v, d);
const N = (id, x, y, hinge) => ({ id, x, y, hinge: !!hinge });
const T = (pairs) => pairs.map(([i, j]) => ({ i, j, type: 'truss' }));
const Fm = (pairs) => pairs.map(([i, j]) => ({ i, j, type: 'frame' }));

export const PRESETS = [
  { name: 'Portal tiga sendi, beban merata pada balok', m: { unit: 'kN',
    nodes: [N('A', 0, 0), N('C', 0, 5), N('S', 4, 5, true), N('D', 8, 5), N('B', 8, 0)],
    members: Fm([['A', 'C'], ['C', 'S'], ['S', 'D'], ['B', 'D']]),
    supports: [{ node: 'A', type: 'pin' }, { node: 'B', type: 'pin' }],
    nodeLoads: [{ node: 'C', P: 15, angle: 0, M: 0 }],
    memberLoads: [{ member: 1, q1: 10, q2: 10 }, { member: 2, q1: 10, q2: 10 }] } },
  { name: 'Balok miring dengan beban tegak lurus batang', m: { unit: 'kN',
    nodes: [N('A', 0, 0), N('B', 3, 2), N('C', 6, 4), N('D', 9, 4)],
    members: Fm([['A', 'B'], ['B', 'C'], ['C', 'D']]),
    supports: [{ node: 'A', type: 'pin' }, { node: 'D', type: 'roller' }],
    nodeLoads: [{ node: 'B', P: 20, angle: 90, M: 0, perp: 0 }],
    memberLoads: [{ member: 1, q1: 5, q2: 5, dir: 'perp' }, { member: 2, q1: 8, q2: 8 }] } },
  { name: 'Portal jepit–jepit, beban merata', m: { unit: 'kN',
    nodes: [N('A', 0, 0), N('C', 0, 4), N('D', 6, 4), N('B', 6, 0)],
    members: Fm([['A', 'C'], ['C', 'D'], ['B', 'D']]),
    supports: [{ node: 'A', type: 'fixed' }, { node: 'B', type: 'fixed' }],
    nodeLoads: [{ node: 'C', P: 10, angle: 0, M: 0 }],
    memberLoads: [{ member: 1, q1: 15, q2: 15 }] } },
  { name: 'Rangka batang Warren (Ritter + garis pengaruh)', m: { unit: 'kN',
    nodes: [N('A', 0, 0), N('C', 4, 0), N('D', 8, 0), N('B', 12, 0), N('E', 2, 3), N('F', 6, 3), N('G', 10, 3)],
    members: T([['A', 'C'], ['C', 'D'], ['D', 'B'], ['A', 'E'], ['E', 'C'], ['C', 'F'], ['F', 'D'], ['D', 'G'], ['G', 'B'], ['E', 'F'], ['F', 'G']]),
    supports: [{ node: 'A', type: 'pin' }, { node: 'B', type: 'roller' }],
    nodeLoads: [{ node: 'E', P: 20, angle: 90, M: 0 }, { node: 'F', P: 30, angle: 90, M: 0 }, { node: 'G', P: 20, angle: 90, M: 0 }],
    memberLoads: [], opt: { ritter: 'S2 S6 S10', ilm: 'S2 S6 S10', ilpath: 'A C D B' } } },
  { name: 'Rangka atap segitiga (Pratt)', m: { unit: 'kN',
    nodes: [N('A', 0, 0), N('C', 3, 0), N('D', 6, 0), N('B', 9, 0), N('E', 3, 1.5), N('F', 6, 1.5), N('G', 4.5, 2.25)],
    members: T([['A', 'C'], ['C', 'D'], ['D', 'B'], ['A', 'E'], ['E', 'G'], ['G', 'F'], ['F', 'B'], ['C', 'E'], ['D', 'F'], ['E', 'D'], ['G', 'D']]),
    supports: [{ node: 'A', type: 'pin' }, { node: 'B', type: 'roller' }],
    nodeLoads: [{ node: 'E', P: 10, angle: 90, M: 0 }, { node: 'G', P: 10, angle: 90, M: 0 }, { node: 'F', P: 10, angle: 90, M: 0 }],
    memberLoads: [] } },
];

// id titik hanya huruf/angka/simbol aman; mencegah HTML dari tautan bersama
export const cleanId = (v) => String(v ?? '').replace(/[<>&"'`\\]/g, '').trim().slice(0, 12);

export function sanitize(m) {
  const n = (v) => (v === '' || v === null || v === undefined ? NaN : Number.isFinite(+v) ? +v : NaN);
  const arr = (a) => (Array.isArray(a) ? a.filter((q) => q && typeof q === 'object') : []);
  const opt = m.opt && typeof m.opt === 'object' ? m.opt : {};
  return {
    unit: m.unit === 'kN' ? 'kN' : 't',
    nodes: arr(m.nodes).map((q) => ({ id: cleanId(q.id), x: n(q.x), y: n(q.y), hinge: !!q.hinge })),
    members: arr(m.members).map((q) => ({ i: cleanId(q.i), j: cleanId(q.j), type: q.type === 'truss' ? 'truss' : 'frame', hingeI: !!q.hingeI, hingeJ: !!q.hingeJ })),
    supports: arr(m.supports).map((q) => ({ node: cleanId(q.node), type: ['pin', 'roller', 'rollerH', 'fixed'].includes(q.type) ? q.type : 'pin' })),
    nodeLoads: arr(m.nodeLoads).map((q) => ({ node: cleanId(q.node), P: n(q.P) || 0, angle: q.angle === undefined ? 90 : n(q.angle), M: n(q.M) || 0, perp: Number.isInteger(q.perp) && q.perp >= 0 ? q.perp : -1 })),
    memberLoads: arr(m.memberLoads).map((q) => ({ member: +q.member || 0, q1: n(q.q1), q2: n(q.q2), a: n(q.a), b: n(q.b), dir: ['gravity', 'gravityProj', 'perp', 'horizontal'].includes(q.dir) ? q.dir : 'gravity' })),
    opt: { ritter: String(opt.ritter || ''), ilm: String(opt.ilm || ''), ilpath: String(opt.ilpath || '') },
  };
}

const memName = (i) => `S${i + 1}`;
const STYPE = { pin: 'Sendi', roller: 'Rol (V)', rollerH: 'Rol (H)', fixed: 'Jepit' };
const DIRS = { gravity: 'vertikal ↓ (per panjang)', gravityProj: 'vertikal ↓ (per proyeksi)', perp: 'tegak lurus batang ⟂', horizontal: 'horizontal →' };

function inputTemplate() {
  return card('Soal', `<label class="field"><span>Mulai dari contoh</span><select data-field="preset"><option value="">— pilih contoh —</option>${PRESETS.map((p, i) => `<option value="${i}">${p.name}</option>`).join('')}</select></label>
      <label class="field"><span>Satuan</span><select data-field="unit"><option value="t">ton · t, tm, t/m</option><option value="kN">kN · kN, kN·m, kN/m</option></select></label>`) +
    card('Titik', `<div class="list" data-list="nodes"></div><div class="adders"><button type="button" class="chip" data-act="add-node">+ Titik</button></div>${tip('Koordinat dalam meter, y ke atas. Centang “sendi” untuk sendi dalam (momen = 0 di titik itu, mis. portal tiga sendi).')}`) +
    card('Batang', `<div class="list" data-list="members"></div><div class="adders"><button type="button" class="chip" data-add-member="frame">+ Batang portal</button><button type="button" class="chip" data-add-member="truss">+ Batang rangka</button></div><p class="hint">Batang portal menahan momen; batang rangka hanya gaya aksial.</p>`) +
    card('Tumpuan', `<div class="list" data-list="supports"></div><div class="adders"><button type="button" class="chip" data-act="add-support">+ Tumpuan</button></div>`) +
    card('Beban titik', `<div class="list" data-list="nodeLoads"></div><div class="adders"><button type="button" class="chip" data-act="add-nload">+ Beban titik</button></div>${tip('α diukur searah jarum jam dari sumbu +x: 90° = ke bawah, 0° = ke kanan, 180° = ke kiri. M positif searah jarum jam.')}`) +
    card('Beban merata pada batang', `<div class="list" data-list="memberLoads"></div><div class="adders"><button type="button" class="chip" data-act="add-mload">+ Beban merata</button></div>${tip('a dan b = jarak dari titik awal batang, diukur sepanjang batang (kosongkan = seluruh batang). Pilih <b>tegak lurus batang ⟂</b> untuk batang miring: sudutnya dihitung otomatis, beban menekan dari sisi atas (batang tegak: dari kiri). Isi q negatif untuk arah sebaliknya.')}`) +
    `<div data-box="truss" hidden>${card('Opsi rangka batang', `<label class="field"><span>Batang untuk metode Ritter (mis. S2 S8; kosong = semua)</span><input data-opt="ritter" type="text"></label>
      <label class="field"><span>Garis pengaruh untuk batang (mis. S6 S1)</span><input data-opt="ilm" type="text"></label>
      <label class="field"><span>Lintasan beban satuan, urutan titik (mis. A C D B)</span><input data-opt="ilpath" type="text"></label>`)}</div>`;
}

const TABS = [
  { id: 'diagram', label: 'Diagram', html: '<div class="card glass"><div class="surface plots" data-slot="diagrams"></div></div>' },
  { id: 'steps', label: 'Langkah', html: '<div class="card glass steps" data-slot="steps"></div>' },
];

export function mountFrame(aside, results, shell, initial) {
  const ac = new AbortController();
  const { signal } = ac;
  const q = (s) => aside.querySelector(s) || results.querySelector(s);
  const slot = (n) => results.querySelector(`[data-slot="${n}"]`);
  let model = sanitize(initial || storeGet(STORE) || clone(PRESETS[0].m));
  let result = null, timer;
  const U = () => SFmt.units(model.unit);
  const save = () => storeSet(STORE, model);

  aside.innerHTML = inputTemplate();
  results.innerHTML = resultsShell(TABS);
  bindTabs(results, signal);

  const nodeSel = (path, cur) => `<select data-path="${path}" data-kind="str" aria-label="Titik">${model.nodes.map((n) => `<option value="${escA(n.id)}"${n.id === cur ? ' selected' : ''}>${escA(n.id)}</option>`).join('')}</select>`;

  function perpAngle(k) {
    const m = model.members[k];
    if (!m) return NaN;
    const a = model.nodes.find((n) => n.id === m.i), b = model.nodes.find((n) => n.id === m.j);
    if (!a || !b) return NaN;
    let dx = b.x - a.x, dy = b.y - a.y;
    if (dx < -1e-9 || (Math.abs(dx) <= 1e-9 && dy < 0)) { dx = -dx; dy = -dy; }
    const L = Math.hypot(dx, dy);
    if (!(L > 0)) return NaN;
    let ang = (Math.atan2(dx / L, dy / L) * 180) / Math.PI;
    if (ang < 0) ang += 360;
    return Math.round(ang * 1e9) / 1e9;
  }

  function renderInputs() {
    const u = U();
    q('[data-field="unit"]').value = model.unit;
    q('[data-list="nodes"]').innerHTML = model.nodes.map((n, i) => `<div class="row">
        <input class="idbox" type="text" data-path="nodes.${i}.id" data-kind="id" value="${escA(n.id)}" aria-label="Nama titik" size="3">
        ${inp(`nodes.${i}.x`, n.x, 'x', 'm')}${inp(`nodes.${i}.y`, n.y, 'y', 'm')}
        <label class="check sm" title="Sendi dalam"><input type="checkbox" data-path="nodes.${i}.hinge" data-kind="bool"${n.hinge ? ' checked' : ''}>sendi</label>${del(`nodes.${i}`)}</div>`).join('') || empty('Belum ada titik.');

    q('[data-list="members"]').innerHTML = model.members.map((m, i) => `<div class="item t-mem"><div class="item-h"><b>${memName(i)}</b>
        ${nodeSel(`members.${i}.i`, m.i)}<span class="to">→</span>${nodeSel(`members.${i}.j`, m.j)}
        <select data-path="members.${i}.type" data-kind="str" aria-label="Jenis batang"><option value="frame"${m.type === 'frame' ? ' selected' : ''}>portal</option><option value="truss"${m.type === 'truss' ? ' selected' : ''}>rangka</option></select>${del(`members.${i}`)}</div>
        ${m.type === 'frame' ? `<div class="checks"><label class="check sm"><input type="checkbox" data-path="members.${i}.hingeI" data-kind="bool"${m.hingeI ? ' checked' : ''}>sendi ujung awal</label><label class="check sm"><input type="checkbox" data-path="members.${i}.hingeJ" data-kind="bool"${m.hingeJ ? ' checked' : ''}>sendi ujung akhir</label></div>` : ''}</div>`).join('') || empty('Belum ada batang.');

    q('[data-list="supports"]').innerHTML = model.supports.map((s, i) => `<div class="row">${nodeSel(`supports.${i}.node`, s.node)}
        <select data-path="supports.${i}.type" data-kind="str" aria-label="Jenis tumpuan">${Object.entries(STYPE).map(([k, v]) => `<option value="${k}"${k === s.type ? ' selected' : ''}>${v}</option>`).join('')}</select>${del(`supports.${i}`)}</div>`).join('') || empty('Belum ada tumpuan.');

    q('[data-list="nodeLoads"]').innerHTML = model.nodeLoads.map((l, i) => {
      const touch = model.members.map((m, k) => ({ m, k })).filter(({ m }) => m.i === l.node || m.j === l.node);
      const list = touch.length ? touch : model.members.map((m, k) => ({ m, k }));
      const perpOk = l.perp >= 0 && model.members[l.perp];
      const dirSel = `<select class="grow" data-path="nodeLoads.${i}.perp" data-kind="num" aria-label="Arah beban"><option value="-1"${!perpOk ? ' selected' : ''}>arah: sudut α</option>${list.map(({ m, k }) => `<option value="${k}"${perpOk && l.perp === k ? ' selected' : ''}>⟂ ${memName(k)} (${escA(m.i)}–${escA(m.j)})</option>`).join('')}</select>`;
      const ang = perpOk ? perpAngle(l.perp) : null;
      const angField = perpOk ? `<span class="mf ro" title="Dihitung otomatis dari arah batang"><span>α</span><output>${Number.isFinite(ang) ? SFmt.fmtText(ang, 2) : '—'}</output><em>°</em></span>` : inp(`nodeLoads.${i}.angle`, l.angle, 'α', '°');
      return `<div class="item t-point"><div class="item-h"><b>P${i + 1}</b><span>di</span>${nodeSel(`nodeLoads.${i}.node`, l.node)}${dirSel}${del(`nodeLoads.${i}`)}</div>
        <div class="item-f">${inp(`nodeLoads.${i}.P`, l.P, 'P', u.F)}${angField}${inp(`nodeLoads.${i}.M`, l.M, 'M', u.M)}</div></div>`;
    }).join('') || empty('Tidak ada beban titik.');

    q('[data-list="memberLoads"]').innerHTML = model.memberLoads.map((l, i) => `<div class="item t-udl"><div class="item-h"><b>q${i + 1}</b>
        <select data-path="memberLoads.${i}.member" data-kind="num" aria-label="Batang">${model.members.map((m, k) => `<option value="${k}"${k === l.member ? ' selected' : ''}>${memName(k)} (${escA(m.i)}–${escA(m.j)})</option>`).join('')}</select>
        <select class="grow" data-path="memberLoads.${i}.dir" data-kind="str" aria-label="Arah beban">${Object.entries(DIRS).map(([k, v]) => `<option value="${k}"${k === l.dir ? ' selected' : ''}>${v}</option>`).join('')}</select>${del(`memberLoads.${i}`)}</div>
        <div class="item-f">${inp(`memberLoads.${i}.q1`, l.q1, 'q₁', u.q)}${inp(`memberLoads.${i}.q2`, l.q2, 'q₂', u.q)}${inp(`memberLoads.${i}.a`, l.a, 'a', 'm')}${inp(`memberLoads.${i}.b`, l.b, 'b', 'm')}</div></div>`).join('') || empty('Tidak ada beban merata.');

    ['ritter', 'ilm', 'ilpath'].forEach((k) => { q(`[data-opt="${k}"]`).value = model.opt[k]; });
    q('[data-box="truss"]').hidden = !(model.members.length && model.members.every((m) => m.type === 'truss'));
  }

  function setPath(el) {
    const parts = el.dataset.path.split('.');
    let o = model;
    for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]];
    const k = parts[parts.length - 1], kind = el.dataset.kind;
    if (kind === 'bool') o[k] = el.checked;
    else if (kind === 'str') o[k] = el.value;
    else if (kind === 'id') {
      const old = o[k], nw = cleanId(el.value);
      o[k] = nw;
      model.members.forEach((m) => { if (m.i === old) m.i = nw; if (m.j === old) m.j = nw; });
      model.supports.forEach((s) => { if (s.node === old) s.node = nw; });
      model.nodeLoads.forEach((s) => { if (s.node === old) s.node = nw; });
    } else if (kind === 'num') o[k] = +el.value;
    else o[k] = num(el.value);
  }

  function solverModel() {
    const m = clone(model);
    m.memberLoads = m.memberLoads.filter((l) => Number.isFinite(l.q1) || Number.isFinite(l.q2)).map((l) => {
      const o = { member: l.member, q1: Number.isFinite(l.q1) ? l.q1 : 0, q2: Number.isFinite(l.q2) ? l.q2 : (Number.isFinite(l.q1) ? l.q1 : 0), dir: l.dir };
      if (Number.isFinite(l.a)) o.a = l.a;
      if (Number.isFinite(l.b)) o.b = l.b;
      return o;
    });
    m.nodeLoads = m.nodeLoads.map((l) => {
      const o = { node: l.node, P: l.P, M: l.M, angle: Number.isFinite(l.angle) ? l.angle : 90 };
      if (l.perp >= 0 && model.members[l.perp]) { const a = perpAngle(l.perp); if (Number.isFinite(a)) { o.angle = a; o.perpTo = memName(l.perp); } }
      return o;
    });
    m.members = m.members.map((x, i) => ({ ...x, name: memName(i) }));
    delete m.opt;
    return m;
  }

  const namesToIdx = (s) => String(s).split(/[\s,;]+/).map((t) => t.trim().toUpperCase()).filter(Boolean)
    .map((t) => (/^S?\d+$/.test(t) ? +t.replace('S', '') - 1 : -1)).filter((i) => i >= 0 && i < model.members.length);
  const schedule = () => { clearTimeout(timer); timer = setTimeout(update, 180); };

  function update() {
    save();
    const sm = solverModel();
    let res;
    try { res = FrameSolver.solve(sm); } catch (e) { res = { ok: false, errors: ['Data belum lengkap: ' + e.message] }; }
    result = res;
    const W = drawWidth(results);
    slot('scheme').innerHTML = frameScheme(sm, res.ok ? res : null, { forces: res.ok && res.isTruss, W });
    if (!res.ok) {
      slot('messages').innerHTML = `<div class="msg err">${(res.errors || []).map((e) => `<div>${e}</div>`).join('')}</div>`;
      slot('summary').innerHTML = '';
      slot('diagrams').innerHTML = empty('Lengkapi data untuk melihat diagram.');
      slot('steps').innerHTML = '';
      return;
    }
    slot('messages').innerHTML = res.degree > 0 ? `<div class="msg warn">Struktur statis tak tentu derajat ${res.degree}: hasil dihitung dengan metode kekakuan (EI dan EA sama untuk semua batang).</div>` : '';
    renderSummary();
    renderDiagrams(sm, W);
    renderSteps(W);
  }

  function renderSummary() {
    const r = result, u = U();
    const st = (lab, v, unit) => `<div class="stat"><span>${SFmt.sub(lab)}</span><b>${fmt(v, 3)}</b><em>${unit}</em></div>`;
    let reac = '';
    r.supports.forEach((s) => {
      if (s.type !== 'roller') reac += st('H' + s.node, s.H, u.F);
      if (s.type !== 'rollerH') reac += st('V' + s.node, s.V, u.F);
      if (s.type === 'fixed') reac += st('M' + s.node, s.M, u.M);
    });
    let ext = '';
    if (r.isTruss) {
      const mx = r.members.reduce((a, b) => (b.S > a.S ? b : a)), mn = r.members.reduce((a, b) => (b.S < a.S ? b : a));
      ext = `<div class="stat"><span>Tarik maks.</span><b>${fmt(Math.max(0, mx.S), 3)}</b><em>${u.F} · ${mx.name}</em></div><div class="stat"><span>Tekan maks.</span><b>${fmt(Math.min(0, mn.S), 3)}</b><em>${u.F} · ${mn.name}</em></div>`;
    } else {
      let Mx = { v: 0 }, Vx = { v: 0 }, Nx = { v: 0 };
      const P = BeamSolver.poly;
      r.members.forEach((mb) => mb.segs.forEach((sg) => {
        for (let k = 0; k <= 40; k++) {
          const t = sg.a + ((sg.b - sg.a) * k) / 40;
          const M = P.eval(sg.M, t), V = P.eval(sg.V, t), Nn = P.eval(sg.N, t);
          if (Math.abs(M) > Math.abs(Mx.v)) Mx = { v: M, mb };
          if (Math.abs(V) > Math.abs(Vx.v)) Vx = { v: V, mb };
          if (Math.abs(Nn) > Math.abs(Nx.v)) Nx = { v: Nn, mb };
        }
      }));
      const s = (lab, x, unit) => `<div class="stat"><span>${lab}</span><b>${fmt(x.v, 3)}</b><em>${unit}${x.mb ? ` · ${x.mb.label}` : ''}</em></div>`;
      ext = s('|M| maks.', Mx, u.M) + s('|D| maks.', Vx, u.F) + s('|N| maks.', Nx, u.F);
    }
    slot('summary').innerHTML = `
      <div class="sum glass"><h4>Reaksi perletakan</h4><div class="stats">${reac}</div></div>
      <div class="sum glass"><h4>Nilai maksimum</h4><div class="stats">${ext}</div></div>
      <div class="sum glass kind"><h4>Jenis struktur</h4><p>${r.isTruss ? 'Rangka batang' : 'Portal'}, ${r.determinate ? 'statis tertentu' : r.degree > 0 ? `statis tak tentu derajat ${r.degree}` : 'labil'}</p></div>`;
  }

  function renderDiagrams(sm, W) {
    const u = U(), el = slot('diagrams');
    if (result.isTruss) {
      el.innerHTML = `<figure class="plot-fig"><figcaption><b>Gaya batang</b><span>${u.F}</span></figcaption>${frameScheme(sm, result, { forces: true, loads: false, reactions: false, W })}</figure>` +
        '<div class="legend"><span><i class="lg-ten"></i>tarik (+)</span><span><i class="lg-comp"></i>tekan (−), putus-putus</span><span><i class="lg-zero"></i>batang nol</span></div>';
      return;
    }
    el.innerHTML = frameDiagram(sm, result, 'M', 'Bidang momen M (di sisi serat tertarik)', u.M, { W }) +
      frameDiagram(sm, result, 'V', 'Bidang gaya lintang D', u.F, { W }) +
      frameDiagram(sm, result, 'N', 'Bidang gaya normal N, + tarik', u.F, { W }) +
      '<p class="hint">D dan N positif digambar di sisi kiri arah batang (dari titik awal ke titik akhir); nilai negatif diarsir. Nilai lengkap tiap batang ada di tab Langkah.</p>';
  }

  function renderSteps(W = drawWidth(results)) {
    const opts = {};
    if (result.isTruss) {
      const rit = namesToIdx(model.opt.ritter);
      if (rit.length) opts.ritter = rit;
      const ilm = namesToIdx(model.opt.ilm);
      const path = model.opt.ilpath.split(/[\s,;]+/).map((s) => s.trim()).filter((s) => model.nodes.some((n) => n.id === s));
      if (ilm.length && path.length > 1) opts.il = { members: ilm, path };
    }
    const el = slot('steps');
    try { el.innerHTML = FrameSteps.build(result, opts); } catch (e) { el.innerHTML = `<div class="msg err">Langkah perhitungan gagal disusun: ${escA(e.message)}</div>`; return; }
    if (opts.il) {
      el.querySelectorAll('.ilplot[data-til]').forEach((d) => {
        const mi = opts.il.members[+d.dataset.til];
        const pts = FrameSteps.trussIL(result.model, mi, opts.il.path);
        const xs = result.nodes.map((n) => n.x), minX = Math.min(...xs);
        const shift = (x) => x - minX;
        const lo = Math.min(...pts.map((p) => p.x)), hi = Math.max(...pts.map((p) => p.x));
        const il = { pts: pts.map((p) => ({ x: shift(p.x), v: p.v })), lo: shift(lo), hi: shift(hi) };
        d.innerHTML = ilPlot(il, { title: `Garis pengaruh ${memName(mi)}`, L: Math.max(...xs) - minX || 1, labels: pts.map((p) => ({ x: shift(p.x), label: p.id })), W: Math.max(320, W - 24) });
      });
    }
  }

  function nextId() {
    const used = new Set(model.nodes.map((n) => n.id));
    for (let c = 65; c < 91; c++) { const s = String.fromCharCode(c); if (!used.has(s)) return s; }
    let k = 1; while (used.has('N' + k)) k++; return 'N' + k;
  }

  const rerender = () => { renderInputs(); update(); };
  aside.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.opt) { model.opt[t.dataset.opt] = t.value; save(); clearTimeout(timer); timer = setTimeout(() => { if (result && result.ok) renderSteps(); }, 250); return; }
    if (!t.dataset.path || t.tagName !== 'INPUT' || t.type === 'checkbox') return;
    setPath(t);
    if (t.dataset.kind === 'id') { clearTimeout(timer); timer = setTimeout(rerender, 600); } else schedule();
  }, { signal });
  aside.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.field === 'preset' && t.value !== '') {
      const p = PRESETS[+t.value];
      model = sanitize(clone(p.m));
      rerender();
      t.value = '';
      shell.toast(`Contoh dimuat: ${p.name}`);
      return;
    }
    if (t.dataset.field === 'unit') { model.unit = t.value; rerender(); return; }
    if (!t.dataset.path || (t.tagName !== 'SELECT' && t.type !== 'checkbox')) return;
    setPath(t);
    rerender();
  }, { signal });
  aside.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    const d = t.dataset;
    if (d.del) {
      const [arr, i] = d.del.split('.');
      const idx = +i;
      if (arr === 'nodes') {
        const id = model.nodes[idx].id;
        model.members = model.members.filter((m) => m.i !== id && m.j !== id);
        model.supports = model.supports.filter((s) => s.node !== id);
        model.nodeLoads = model.nodeLoads.filter((s) => s.node !== id);
      }
      if (arr === 'members') {
        model.memberLoads = model.memberLoads.filter((l) => l.member !== idx).map((l) => ({ ...l, member: l.member > idx ? l.member - 1 : l.member }));
        model.nodeLoads.forEach((l) => { if (l.perp === idx) l.perp = -1; else if (l.perp > idx) l.perp -= 1; });
      }
      model[arr].splice(idx, 1);
      rerender();
    } else if (d.addMember) {
      if (model.nodes.length < 2) { shell.toast('Tambahkan minimal dua titik terlebih dahulu.'); return; }
      const n = model.nodes;
      model.members.push({ i: n[n.length - 2].id, j: n[n.length - 1].id, type: d.addMember, hingeI: false, hingeJ: false });
      rerender();
    } else if (d.act === 'add-node') {
      const last = model.nodes[model.nodes.length - 1];
      model.nodes.push({ id: nextId(), x: last ? (last.x || 0) + 2 : 0, y: last ? last.y || 0 : 0, hinge: false });
      rerender();
    } else if (d.act === 'add-support') {
      if (!model.nodes.length) return;
      const free = model.nodes.find((n) => !model.supports.some((s) => s.node === n.id)) || model.nodes[0];
      model.supports.push({ node: free.id, type: 'pin' });
      rerender();
    } else if (d.act === 'add-nload') {
      if (!model.nodes.length) return;
      model.nodeLoads.push({ node: model.nodes[model.nodes.length - 1].id, P: model.unit === 't' ? 2 : 10, angle: 90, M: 0, perp: -1 });
      rerender();
    } else if (d.act === 'add-mload') {
      if (!model.members.length) { shell.toast('Tambahkan batang terlebih dahulu.'); return; }
      model.memberLoads.push({ member: 0, q1: model.unit === 't' ? 1 : 10, q2: model.unit === 't' ? 1 : 10, a: NaN, b: NaN, dir: 'gravity' });
      rerender();
    }
  }, { signal });

  onResize(results, () => { if (result) update(); }, signal);
  renderInputs();
  update();

  return {
    destroy() { clearTimeout(timer); ac.abort(); },
    model: () => model,
  };
}
