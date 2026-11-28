import test from 'node:test';
import assert from 'node:assert';
import { ticks, niceStep, axes, signRuns, arrow, esc } from '../src/draw/svg.js';

test('ticks: rentang 0–8 memberi bilangan bulat', () => {
  assert.deepStrictEqual(ticks(0, 8, 8), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
});
test('ticks: rentang sangat kecil tetap ≤ 21 tick dan tanpa noise float', () => {
  const t = ticks(0, 1e-6, 6);
  assert.ok(t.length >= 2 && t.length <= 21, `jumlah tick ${t.length}`);
  t.forEach((v) => assert.strictEqual(v, +v.toPrecision(10)));
});
test('ticks: data negatif saja tetap memuat 0', () => {
  assert.ok(ticks(-5, 0, 6).includes(0));
});
test('ticks: rentang nol tidak menghasilkan NaN', () => {
  const t = ticks(3, 3, 6);
  assert.ok(t.length >= 1 && t.every(Number.isFinite));
});
test('niceStep memilih 1, 2, 2.5, 5, 10 × 10^n', () => {
  assert.strictEqual(niceStep(10, 10), 1);
  assert.strictEqual(niceStep(100, 8), 20);
});

const box = { x0: 60, x1: 940, y0: 30, y1: 200 };
const lin = (a, b, c, d) => (v) => c + ((v - a) / (b - a)) * (d - c);
test('axes: sumbu x & y berpanah, origin 0, label sumbu', () => {
  const s = axes({ ...box, xmin: 0, xmax: 8, vmin: -10, vmax: 20, sx: lin(0, 8, 60, 940), sy: lin(20, -10, 30, 200), yLabel: 'M (kN·m)' });
  assert.match(s, /class="axis axis-x"/);
  assert.match(s, /class="axis axis-y"/);
  assert.strictEqual((s.match(/class="axis-head"/g) || []).length, 2);
  assert.match(s, />0</);
  assert.match(s, />x \(m\)</);
  assert.match(s, /M \(kN·m\)/);
  assert.doesNotMatch(s, /NaN/);
});
test('axes: semua negatif (vmax = 0) — sumbu x tetap di dalam bidang', () => {
  const sy = lin(0, -5, 30, 200);
  const s = axes({ ...box, xmin: 0, xmax: 4, vmin: -5, vmax: 0, sx: lin(0, 4, 60, 940), sy });
  const m = s.match(/class="axis axis-x" x1="[\d.]+" y1="([\d.]+)"/);
  assert.ok(m && +m[1] >= 30 && +m[1] <= 200);
});

test('signRuns: memisah di titik nol dengan interpolasi', () => {
  const r = signRuns([{ t: 0, v: 1 }, { t: 1, v: -1 }]);
  assert.strictEqual(r.length, 2);
  assert.strictEqual(r[0].sign, 1);
  assert.strictEqual(r[1].sign, -1);
  assert.deepStrictEqual(r[0].pts.at(-1), { t: 0.5, v: 0 });
  assert.deepStrictEqual(r[1].pts[0], { t: 0.5, v: 0 });
});
test('signRuns: loncatan (t sama) tidak menyisipkan titik ganda', () => {
  const r = signRuns([{ t: 0, v: 2 }, { t: 1, v: 2 }, { t: 1, v: -3 }, { t: 2, v: -3 }]);
  assert.strictEqual(r.length, 2);
  assert.ok(r.every((q) => q.pts.every((p) => Number.isFinite(p.t) && Number.isFinite(p.v))));
});
test('arrow & esc', () => {
  assert.match(arrow(0, 0, 0, 50, 'load'), /class="load head"/);
  assert.strictEqual(esc('<a&"'), '&lt;a&amp;&quot;');
});
