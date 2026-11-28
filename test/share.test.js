import test from 'node:test';
import assert from 'node:assert';
import { encodeHash, decodeHash } from '../src/ui/share.js';

const legacy = (m) => '#m=' + btoa(encodeURIComponent(JSON.stringify(m)));

test('tautan lama #m= (balok) terbuka di mode Balok', () => {
  const r = decodeHash(legacy({ unit: 'kN', L: 6, supports: [], loads: [] }));
  assert.strictEqual(r.mode, 'beam');
  assert.strictEqual(r.model.L, 6);
});
test('tautan lama #m= dari halaman portal terbuka di mode Portal', () => {
  const r = decodeHash(legacy({ unit: 'kN', nodes: [{ id: 'A', x: 0, y: 0 }], members: [] }));
  assert.strictEqual(r.mode, 'frame');
});
test('roundtrip encode/decode dengan huruf non-ASCII', () => {
  const m = { unit: 't', nodes: [{ id: 'Á', x: 1, y: 2 }], note: 'θ ⟂' };
  const r = decodeHash(encodeHash('frame', m));
  assert.deepStrictEqual(r, { mode: 'frame', model: m });
});
test('hash rusak atau kosong → null', () => {
  assert.strictEqual(decodeHash(''), null);
  assert.strictEqual(decodeHash('#beam=%%%'), null);
});
