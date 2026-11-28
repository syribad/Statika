// Jalankan: node --test
import test from 'node:test';
import assert from 'node:assert';
import { solve } from '../src/core/solver.js';

const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} ≠ ${b}`);
const R = (res, label) => res.reactions.find((r) => r.label === label).value;
const EI = 200000 * 1e8 * 1e-9; // E = 200000 MPa, I = 1e8 mm⁴ → 20000 kN·m²
const base = { E: 200000, I: 1e8 };

test('balok sederhana, beban terpusat', () => {
  const res = solve({ ...base, L: 6, supports: [{ type: 'pin', x: 0 }, { type: 'roller', x: 6 }], loads: [{ type: 'point', x: 2, P: 10 }] });
  assert.ok(res.ok && res.determinate);
  near(R(res, 'VA'), 20 / 3);
  near(R(res, 'VB'), 10 / 3);
  near(res.extremes.Mmax.v, 40 / 3);
  near(res.extremes.Mmax.x, 2);
  near(res.at(2).y, -(10 * 4 * 16) / (3 * EI * 6));
});

test('balok sederhana, beban merata penuh', () => {
  const res = solve({ ...base, L: 6, supports: [{ type: 'pin', x: 0 }, { type: 'roller', x: 6 }], loads: [{ type: 'udl', x1: 0, x2: 6, w1: 5, w2: 5 }] });
  near(R(res, 'VA'), 15);
  near(res.extremes.Mmax.v, 22.5);
  near(res.extremes.Mmax.x, 3);
  near(res.extremes.ymin.y, -(5 * 5 * 6 ** 4) / (384 * EI));
});

test('kantilever jepit kiri, beban ujung', () => {
  const res = solve({ ...base, L: 4, supports: [{ type: 'fixed', x: 0 }], loads: [{ type: 'point', x: 4, P: 10 }] });
  assert.ok(res.determinate);
  near(R(res, 'VA'), 10);
  near(R(res, 'MA'), -40);
  near(res.extremes.Mmin.v, -40);
  near(res.at(4).y, -(10 * 64) / (3 * EI));
});

test('kantilever jepit kanan, beban merata', () => {
  const res = solve({ ...base, L: 3, supports: [{ type: 'fixed', x: 3 }], loads: [{ type: 'udl', x1: 0, x2: 3, w1: 4, w2: 4 }] });
  near(R(res, 'VA'), 12);
  near(R(res, 'MA'), 18); // searah jarum jam
  near(res.at(0).y, -(4 * 81) / (8 * EI));
});

test('jepit–rol, beban merata (statis tak tentu)', () => {
  const q = 6, L = 5;
  const res = solve({ ...base, L, supports: [{ type: 'fixed', x: 0 }, { type: 'roller', x: L }], loads: [{ type: 'udl', x1: 0, x2: L, w1: q, w2: q }] });
  assert.strictEqual(res.degree, 1);
  near(R(res, 'VB'), (3 * q * L) / 8);
  near(R(res, 'MA'), -(q * L * L) / 8);
});

test('jepit–jepit, beban merata', () => {
  const q = 10, L = 8;
  const res = solve({ ...base, L, supports: [{ type: 'fixed', x: 0 }, { type: 'fixed', x: L }], loads: [{ type: 'udl', x1: 0, x2: L, w1: q, w2: q }] });
  near(R(res, 'VA'), q * L / 2);
  near(R(res, 'MA'), -(q * L * L) / 12);
  near(R(res, 'MB'), (q * L * L) / 12);
  near(res.extremes.Mmax.v, (q * L * L) / 24);
  near(res.extremes.ymin.y, -(q * L ** 4) / (384 * EI));
});

test('balok menerus dua bentang sama, beban merata', () => {
  const q = 2, l = 4;
  const res = solve({ ...base, L: 2 * l, supports: [{ type: 'pin', x: 0 }, { type: 'roller', x: l }, { type: 'roller', x: 2 * l }], loads: [{ type: 'udl', x1: 0, x2: 2 * l, w1: q, w2: q }] });
  near(R(res, 'VA'), 0.375 * q * l);
  near(R(res, 'VB'), 1.25 * q * l);
  near(res.extremes.Mmin.v, -(q * l * l) / 8);
});

test('beban momen di tengah bentang', () => {
  const res = solve({ ...base, L: 4, supports: [{ type: 'pin', x: 0 }, { type: 'roller', x: 4 }], loads: [{ type: 'moment', x: 2, M: 8 }] });
  near(R(res, 'VA'), -2);
  near(R(res, 'VB'), 2);
  near(res.at(2 - 1e-9, 'L').M, -4);
  near(res.at(2).M, 4);
});

test('beban segitiga 0 → w', () => {
  const w = 9, L = 6;
  const res = solve({ ...base, L, supports: [{ type: 'pin', x: 0 }, { type: 'roller', x: L }], loads: [{ type: 'udl', x1: 0, x2: L, w1: 0, w2: w }] });
  near(R(res, 'VA'), (w * L) / 6);
  near(R(res, 'VB'), (w * L) / 3);
  near(res.extremes.Mmax.v, (w * L * L) / (9 * Math.sqrt(3)));
  near(res.extremes.Mmax.x, L / Math.sqrt(3));
});

test('balok overhang', () => {
  // A di 0, B di 4, beban 6 kN di ujung 6
  const res = solve({ ...base, L: 6, supports: [{ type: 'pin', x: 0 }, { type: 'roller', x: 4 }], loads: [{ type: 'point', x: 6, P: 6 }] });
  near(R(res, 'VB'), 9);
  near(R(res, 'VA'), -3);
  near(res.extremes.Mmin.v, -12);
});

test('struktur labil terdeteksi', () => {
  const res = solve({ ...base, L: 4, supports: [{ type: 'pin', x: 0 }], loads: [] });
  assert.ok(!res.ok);
});

// ---------- Soal dari PDF referensi utama (tugas besar statika) ----------
test('PDF utama no.2: gelagar sederhana dengan beban miring', () => {
  const res = solve({ L: 15, supports: [{ type: 'pin', x: 0 }, { type: 'roller', x: 15 }], loads: [
    { type: 'point', x: 2, P: 3 }, { type: 'point', x: 6, P: 4, angle: 45 }, { type: 'point', x: 8, P: 5 },
    { type: 'point', x: 9, P: 6 }, { type: 'point', x: 11, P: 3 }, { type: 'point', x: 14, P: 5, angle: 30 }] });
  assert.ok(res.ok, res.errors);
  near(R(res, 'VB'), 12.3314, 1e-4); // PDF: 184,97/15 ditulis 12,333 (pembulatan)
  near(R(res, 'VA'), 9.997, 1e-3);
  near(res.supports[0].H, -7.16, 1e-3);
  near(res.at(1).N, 7.16, 1e-3);
  near(res.at(7).N, 4.33, 1e-3);
  near(res.at(14.5).N, 0);
  near(res.at(6).M, 47.988, 1e-3);
  near(res.at(8).M, 56.324, 1e-3);
});

test('PDF utama no.3: muatan tak langsung', () => {
  const res = solve({ L: 18, supports: [{ type: 'pin', x: 0 }, { type: 'roller', x: 18 }],
    indirect: { enabled: true, nodes: [0, 3, 6, 9, 12, 15, 18] },
    loads: [{ type: 'udl', x1: 0, x2: 3, w1: 2, w2: 2 }, { type: 'point', x: 1.5, P: 3 }, { type: 'udl', x1: 3, x2: 6, w1: 4, w2: 4 },
      { type: 'udl', x1: 6, x2: 18, w1: 2, w2: 2 }, { type: 'point', x: 10.5, P: 2 }, { type: 'point', x: 13.5, P: 1 }] });
  assert.ok(res.ok, res.errors);
  assert.deepStrictEqual(res.indirect.nodeLoad.map((v) => +v.toFixed(3)), [4.5, 10.5, 9, 7, 7.5, 6.5, 3]);
  near(R(res, 'VA'), 26.333, 1e-4);
  near(R(res, 'VB'), 21.667, 1e-4);
  near(res.at(9).M, 106.5, 1e-3);
  near(res.at(4).M, 76.83, 1e-3);
});

test('PDF utama no.4: balok gerber', () => {
  const res = solve({ L: 13, hinges: [2, 10], supports: [{ type: 'roller', x: 0 }, { type: 'pin', x: 4 }, { type: 'roller', x: 7 }, { type: 'roller', x: 13 }],
    loads: [{ type: 'udl', x1: 0, x2: 5, w1: 1, w2: 1 }, { type: 'point', x: 6, P: 2 }, { type: 'udl', x1: 8, x2: 13, w1: 1, w2: 1 }] });
  assert.ok(res.ok, res.errors);
  assert.ok(res.determinate);
  near(R(res, 'VA'), 1);
  near(R(res, 'VB'), 3);
  near(R(res, 'VC'), 6.5);
  near(R(res, 'VD'), 1.5);
  near(res.at(4).M, -4);
  near(res.at(6).M, -5.5);
  near(res.at(2).M, 0);
});

test('PDF kedua no.2: gelagar sederhana beban miring 45°', () => {
  const res = solve({ L: 8, supports: [{ type: 'pin', x: 1.5 }, { type: 'roller', x: 6.5 }], loads: [
    { type: 'point', x: 0, P: 3 }, { type: 'udl', x1: 1.5, x2: 3.5, w1: 3.5, w2: 3.5 }, { type: 'point', x: 5.5, P: 4 }, { type: 'point', x: 8, P: 1.5, angle: 135 }] });
  near(R(res, 'VA'), 9.982, 1e-3);
  near(R(res, 'VB'), 5.078, 1e-3);
  near(res.supports[0].H, 1.061, 1e-3);
  near(res.at(2.5).M, 0.732, 1e-2);
});
