const test = require('node:test');
const assert = require('node:assert');
const { sanitizeEvent, sanitizeBatch, summarize } = require('../src/modules/events/event.validation');

const id = 'a'.repeat(24);
test('accepts a valid event and ignores a spoofed userId', () => {
  const e = sanitizeEvent({ type: 'click', productId: id, userId: 'evil', position: 2, variant: 'b' }, 'real');
  assert.deepEqual(e, { userId: 'real', type: 'click', productId: id, position: 2, variant: 'b' });
});
test('rejects bad type, id, position, variant', () => {
  for (const bad of [{ type: 'x', productId: id }, { type: 'click', productId: 'nope' }, { type: 'click', productId: id, position: -1 }, { type: 'click', productId: id, variant: 'a b' }])
    assert.equal(sanitizeEvent(bad, 'u'), null);
});
test('batches: array or single, capped at 50, all-or-nothing', () => {
  assert.equal(sanitizeBatch({ events: [{ type: 'impression', productId: id }] }, 'u').length, 1);
  assert.equal(sanitizeBatch({ type: 'click', productId: id }, 'u').length, 1);
  assert.equal(sanitizeBatch({ events: Array(51).fill({ type: 'click', productId: id }) }, 'u'), null);
  assert.equal(sanitizeBatch({ events: [{ type: 'click', productId: id }, { type: 'bad' }] }, 'u'), null);
});
test('summarize computes CTR per variant', () => {
  const s = summarize([{ _id: { variant: 'control', type: 'impression' }, n: 100 }, { _id: { variant: 'control', type: 'add_to_cart' }, n: 8 }, { _id: { variant: 'b', type: 'impression' }, n: 50 }]);
  assert.equal(s.control.ctr, 0.08);
  assert.equal(s.b.ctr, 0);
});
