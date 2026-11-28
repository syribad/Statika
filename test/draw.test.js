import test from 'node:test';
import assert from 'node:assert';
import { solve, sample } from '../src/core/solver.js';
import { solve as fsolve } from '../src/core/frame.js';
import { beamScheme, plot, ilPlot } from '../src/draw/beam.js';
import { frameScheme, frameDiagram } from '../src/draw/frame.js';

const beam = { unit: 'kN', L: 8, E: 200000, I: 1e8, supports: [{ type: 'pin', x: 0 }, { type: 'roller', x: 8 }], loads: [{ type: 'point', x: 2, P: 20 }, { type: 'udl', x1: 4, x2: 8, w1: 10, w2: 10 }, { type: 'moment', x: 3, M: 15 }], hinges: [] };

test('plot M: sumbu kartesius, isian positif, label maksimum, tanpa NaN', () => {
  const res = solve(beam);
  const s = plot({ pts: sample(res, 80), key: 'M', title: 'M', unit: 'kN·m', cls: 'p-m', L: 8, jumps: [{ x: 2, v: 46.25 }], W: 900 });
  assert.match(s, /axis axis-x/);
  assert.match(s, /area pos/);
  assert.match(s, /46,25/);
  assert.doesNotMatch(s, /NaN|undefined/);
});
test('plot D: punya isian positif dan negatif (arsir)', () => {
  const res = solve(beam);
  const s = plot({ pts: sample(res, 80), key: 'V', title: 'D', unit: 'kN', cls: 'p-v', L: 8, W: 400 });
  assert.match(s, /area pos/);
  assert.match(s, /area neg" fill="url\(#p\d+-neg\)"/);
});
test('kantilever: M seluruhnya negatif tetap tergambar', () => {
  const res = solve({ unit: 'kN', L: 4, supports: [{ type: 'fixed', x: 0 }], loads: [{ type: 'point', x: 4, P: 8 }], hinges: [] });
  const s = plot({ pts: sample(res, 40), key: 'M', title: 'M', unit: 'kN·m', cls: 'p-m', L: 4 });
  assert.match(s, /area neg/);
  assert.doesNotMatch(s, /area pos|NaN/);
});
test('skema balok: tumpuan, beban, label reaksi', () => {
  const res = solve(beam);
  const s = beamScheme(beam, res, { W: 900 });
  assert.match(s, /class="sup"/);
  assert.match(s, /P1 = 20 kN/);
  assert.match(s, /VA = /);
  assert.doesNotMatch(s, /NaN/);
});
test('ilPlot tanpa NaN', () => {
  const s = ilPlot({ pts: [{ x: 0, v: 1 }, { x: 10, v: 0 }], lo: 0, hi: 10 }, { title: 'GP VA', L: 10 });
  assert.match(s, /axis axis-y/);
  assert.doesNotMatch(s, /NaN/);
});

const N = (id, x, y, hinge) => ({ id, x, y, hinge: !!hinge });
const portal = { unit: 'kN', nodes: [N('A', 0, 0), N('C', 0, 5), N('S', 4, 5, true), N('D', 8, 5), N('B', 8, 0)],
  members: [['A', 'C'], ['C', 'S'], ['S', 'D'], ['B', 'D']].map(([i, j], k) => ({ i, j, type: 'frame', name: `S${k + 1}` })),
  supports: [{ node: 'A', type: 'pin' }, { node: 'B', type: 'pin' }],
  nodeLoads: [{ node: 'C', P: 15, angle: 0, M: 0 }], memberLoads: [{ member: 1, q1: 10, q2: 10 }, { member: 2, q1: 10, q2: 10 }] };

test('skema portal: 5 nama titik, sumbu x & y dunia', () => {
  const res = fsolve(portal);
  const s = frameScheme(portal, res, { W: 900 });
  assert.strictEqual((s.match(/class="lbl node-t"/g) || []).length, 5);
  assert.match(s, /axis axis-x/);
  assert.match(s, />y \(m\)</);
  assert.doesNotMatch(s, /NaN/);
});
test('diagram M portal tanpa NaN dan bertanda', () => {
  const res = fsolve(portal);
  const s = frameDiagram(portal, res, 'M', 'M', 'kN·m', { W: 700 });
  assert.match(s, /area (pos|neg)/);
  assert.doesNotMatch(s, /NaN/);
});
