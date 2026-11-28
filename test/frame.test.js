import test from 'node:test';
import assert from 'node:assert';
import { solve } from '../src/core/frame.js';
import * as FSteps from '../src/core/frame-steps.js';
const near = (a, b, tol = 1e-3) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} ≠ ${b}`);
const sup = (res, id) => res.supports.find((s) => s.node === id);
const mem = (res, i, j) => res.members.find((m) => (m.i === i && m.j === j) || (m.i === j && m.j === i));

test('PDF utama no.1: resultan gaya (batang miring + balok)', () => {
  const res = solve({
    nodes: [{ id: 'A', x: 0, y: 0 }, { id: 'P', x: 1.5, y: 2 }, { id: 'C', x: 3, y: 4 }, { id: 'B', x: 11, y: 4 }, { id: 'D', x: 14, y: 4 }],
    members: [{ i: 'A', j: 'P' }, { i: 'P', j: 'C' }, { i: 'C', j: 'B' }, { i: 'B', j: 'D' }],
    supports: [{ node: 'A', type: 'pin' }, { node: 'B', type: 'roller' }],
    nodeLoads: [{ node: 'P', P: 4, angle: 53.13010235415598 }],
    memberLoads: [{ member: 2, q1: 2.5, q2: 2.5 }],
  });
  assert.ok(res.ok, res.errors);
  assert.strictEqual(res.degree, 0);
  near(sup(res, 'A').V, 9.6);
  near(sup(res, 'B').V, 13.6);
  near(sup(res, 'A').H, -2.4);
});

test('PDF utama no.5: portal tiga sendi', () => {
  const res = solve({
    nodes: [{ id: 'C', x: 0, y: 4 }, { id: 'D', x: 2, y: 4 }, { id: 'S', x: 3, y: 4, hinge: true }, { id: 'E', x: 4, y: 4 }, { id: 'F', x: 6, y: 4 }, { id: 'A', x: 0, y: 1 }, { id: 'B', x: 4, y: 0 }],
    members: [{ i: 'C', j: 'D' }, { i: 'D', j: 'S' }, { i: 'S', j: 'E' }, { i: 'E', j: 'F' }, { i: 'A', j: 'D' }, { i: 'B', j: 'E' }],
    supports: [{ node: 'A', type: 'pin' }, { node: 'B', type: 'pin' }],
    nodeLoads: [{ node: 'F', P: 2 }],
    memberLoads: [{ member: 0, q1: 2, q2: 2 }, { member: 1, q1: 2, q2: 2 }, { member: 2, q1: 2, q2: 2 }, { member: 3, q1: 2, q2: 2, a: 0, b: 1 }],
  });
  assert.ok(res.ok, res.errors);
  assert.strictEqual(res.degree, 0);
  near(sup(res, 'A').V, 2.8);
  near(sup(res, 'B').V, 9.2);
  near(sup(res, 'B').H, 0.2);
  near(sup(res, 'A').H, -0.2);
  const ad = mem(res, 'A', 'D');
  near(ad.at(ad.L).M, 6.2, 2e-3);
  near(ad.at(0).N, -2.22, 5e-3);
  near(ad.at(0).V, 1.72, 5e-3);
});

test('PDF utama no.6: rangka batang', () => {
  const N = (id, x, y) => ({ id, x, y });
  const res = solve({
    nodes: [N('A', 0, 0), N('C', 3, 0), N('D', 6, 0), N('E', 9, 0), N('B', 12, 0), N('F', 0, 4), N('G', 3, 4), N('H', 6, 4), N('I', 9, 4), N('J', 12, 4)],
    members: [['A', 'C'], ['C', 'D'], ['D', 'E'], ['E', 'B'], ['A', 'F'], ['A', 'G'], ['C', 'G'], ['C', 'H'], ['D', 'H'], ['H', 'E'], ['E', 'I'], ['I', 'B'], ['B', 'J'], ['F', 'G'], ['G', 'H'], ['H', 'I'], ['I', 'J']].map(([i, j]) => ({ i, j, type: 'truss' })),
    supports: [{ node: 'A', type: 'pin' }, { node: 'B', type: 'roller' }],
    nodeLoads: [{ node: 'C', P: 3 }, { node: 'D', P: 4 }, { node: 'E', P: 3 }],
  });
  assert.ok(res.ok, res.errors);
  assert.strictEqual(res.degree, 0);
  const exp = [3.75, 5.25, 5.25, 3.75, 0, -6.25, 5, -2.5, 4, -2.5, 5, -6.25, 0, 0, -3.75, -3.75, 0];
  res.members.forEach((m, i) => near(m.S, exp[i], 1e-6));
});

test('PDF kedua no.5: portal dengan kaki miring', () => {
  const res = solve({
    nodes: [{ id: 'A', x: 2, y: 0 }, { id: 'C', x: 2, y: 1 }, { id: 'D', x: 2, y: 3 }, { id: 'F', x: 2, y: 5 }, { id: 'E', x: 0, y: 5 }, { id: 'G', x: 7, y: 5 }, { id: 'H', x: 8.5, y: 5 }, { id: 'B', x: 8.5, y: 1 }],
    members: [{ i: 'A', j: 'C' }, { i: 'C', j: 'D' }, { i: 'D', j: 'F' }, { i: 'E', j: 'F' }, { i: 'F', j: 'G' }, { i: 'G', j: 'H' }, { i: 'B', j: 'G' }],
    supports: [{ node: 'A', type: 'pin' }, { node: 'B', type: 'roller' }],
    nodeLoads: [{ node: 'E', P: 3 }, { node: 'H', P: 1.5 }, { node: 'D', P: 4, angle: 0 }, { node: 'C', P: 1, angle: 180 }],
    memberLoads: [{ member: 4, q1: 2, q2: 2 }],
  });
  assert.ok(res.ok, res.errors);
  near(sup(res, 'A').V, 8.385);
  near(sup(res, 'B').V, 6.115);
  near(sup(res, 'A').H, -3);
  const fg = mem(res, 'F', 'G');
  near(fg.at(0).M, 5, 2e-3);
  near(fg.at(5).M, 6.925, 3e-3);
});

test('PDF kedua no.1: batang miring + balok', () => {
  const res = solve({
    nodes: [{ id: 'A', x: 0, y: 0 }, { id: 'P', x: 1, y: 2 }, { id: 'C', x: 2, y: 4 }, { id: 'B', x: 7, y: 4 }, { id: 'D', x: 8, y: 4 }],
    members: [{ i: 'A', j: 'P' }, { i: 'P', j: 'C' }, { i: 'C', j: 'B' }, { i: 'B', j: 'D' }],
    supports: [{ node: 'A', type: 'pin' }, { node: 'B', type: 'roller' }],
    nodeLoads: [{ node: 'P', P: 2.5, angle: 0 }, { node: 'D', P: 1.5 }],
    memberLoads: [{ member: 2, q1: 1.5, q2: 1.5, a: 0, b: 2 }],
  });
  near(sup(res, 'A').V, 0.785, 2e-3);
  near(sup(res, 'B').V, 3.714, 1e-3);
  near(sup(res, 'A').H, -2.5);
});

test('PDF kedua no.6: rangka batang 16 m', () => {
  const N = (id, x, y) => ({ id, x, y });
  const res = solve({
    nodes: [N('A', 0, 0), N('F', 4, 0), N('G', 8, 0), N('H', 12, 0), N('B', 16, 0), N('C', 4, -4), N('D', 8, -4), N('E', 12, -4)],
    members: [['A', 'F'], ['F', 'G'], ['G', 'H'], ['H', 'B'], ['C', 'D'], ['D', 'E'], ['A', 'C'], ['F', 'C'], ['F', 'D'], ['G', 'D'], ['D', 'H'], ['H', 'E'], ['E', 'B']].map(([i, j]) => ({ i, j, type: 'truss' })),
    supports: [{ node: 'A', type: 'pin' }, { node: 'B', type: 'roller' }],
    nodeLoads: [{ node: 'F', P: 2 }, { node: 'G', P: 4 }, { node: 'H', P: 2 }],
  });
  near(res.members[6].S, 4 * Math.SQRT2); // PDF: 5,718 (sin α dibulatkan 0,7)
  near(res.members[1].S, -6);
  near(res.members[4].S, 4);
});

test('langkah 2D tersusun (portal & rangka, Ritter, garis pengaruh)', () => {
  const FS = FSteps;
  const N = (id, x, y) => ({ id, x, y });
  const model = {
    unit: 't',
    nodes: [N('A', 0, 0), N('C', 3, 0), N('D', 6, 0), N('E', 9, 0), N('B', 12, 0), N('F', 0, 4), N('G', 3, 4), N('H', 6, 4), N('I', 9, 4), N('J', 12, 4)],
    members: [['A', 'C'], ['C', 'D'], ['D', 'E'], ['E', 'B'], ['A', 'F'], ['A', 'G'], ['C', 'G'], ['C', 'H'], ['D', 'H'], ['H', 'E'], ['E', 'I'], ['I', 'B'], ['B', 'J'], ['F', 'G'], ['G', 'H'], ['H', 'I'], ['I', 'J']].map(([i, j]) => ({ i, j, type: 'truss' })),
    supports: [{ node: 'A', type: 'pin' }, { node: 'B', type: 'roller' }],
    nodeLoads: [{ node: 'C', P: 3 }, { node: 'D', P: 4 }, { node: 'E', P: 3 }],
  };
  const html = FS.build(solve(model), { ritter: [1, 7, 14], il: { members: [5, 0, 6], path: ['A', 'C', 'D', 'E', 'B'] } });
  assert.ok(html.includes('titik buhul'));
  assert.ok(html.includes('Ritter'));
  const il = FS.trussIL(model, 0, ['A', 'C', 'D', 'E', 'B']);
  near(il[1].v, 0.5625);
});

test('beban tegak lurus batang miring, arah batang tidak berpengaruh', () => {
  [['A', 'B'], ['B', 'A']].forEach(([i, j]) => {
    const res = solve({ nodes: [{ id: 'A', x: 0, y: 0 }, { id: 'B', x: 3, y: 4 }], members: [{ i, j }],
      supports: [{ node: 'A', type: 'pin' }, { node: 'B', type: 'roller' }],
      memberLoads: [{ member: 0, q1: 1, q2: 1, dir: 'perp' }] });
    near(sup(res, 'A').H, -4);
    near(sup(res, 'B').V, 25 / 6);
    near(res.members[0].at(2.5).M, 3.125);
  });
});

test('tabel batang miring memakai proyeksi horizontal (0–1,5 lalu 1,5–3)', () => {
  const FS = FSteps;
  const res = solve({ unit: 't', nodes: [{ id: 'A', x: 0, y: 0 }, { id: 'B', x: 1.5, y: 2 }, { id: 'C', x: 3, y: 4 }],
    members: [{ i: 'A', j: 'B' }, { i: 'B', j: 'C' }], supports: [{ node: 'A', type: 'fixed' }], nodeLoads: [{ node: 'C', P: 1 }] });
  const html = FS.build(res);
  assert.ok(html.includes('0 ≤ x ≤ 1,5'));
  assert.ok(html.includes('1,5 ≤ x ≤ 3'));
});
