import test from 'node:test';
import assert from 'node:assert';
import { sanitize } from '../src/ui/frame.js';

test('id titik dari tautan tidak bisa menyisipkan HTML', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const m = sanitize({ nodes: [{ id: evil, x: 0, y: 0 }], members: [{ i: evil, j: 'B' }], supports: [{ node: evil, type: 'pin' }], nodeLoads: [{ node: evil, P: 1 }] });
  for (const s of [m.nodes[0].id, m.members[0].i, m.supports[0].node, m.nodeLoads[0].node]) assert.doesNotMatch(s, /[<>"'&]/);
  assert.strictEqual(m.nodes[0].id, m.supports[0].node);
});
test('array rusak dari tautan tidak membuat sanitize crash', () => {
  assert.doesNotThrow(() => sanitize({ nodes: 'x', members: [null], supports: [null], nodeLoads: 5 }));
});
