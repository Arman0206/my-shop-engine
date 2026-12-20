const test = require('node:test');
const assert = require('node:assert');
const { notifyProductChanged } = require('../src/utils/notifyRecommendations');

test('no-op without config; posts with key when configured; never throws', async () => {
  const calls = []; const orig = global.fetch;
  global.fetch = (u, o) => { calls.push([u, o]); return Promise.reject(new Error('down')); };
  delete process.env.RECOMMENDATION_SERVICE_URL; delete process.env.INTERNAL_API_KEY;
  notifyProductChanged('x'); assert.equal(calls.length, 0);
  process.env.RECOMMENDATION_SERVICE_URL = 'http://rec'; process.env.INTERNAL_API_KEY = 'k'.repeat(16);
  notifyProductChanged('abc');
  assert.equal(calls[0][0], 'http://rec/internal/invalidate');
  assert.equal(calls[0][1].headers['x-internal-key'], 'k'.repeat(16));
  assert.equal(JSON.parse(calls[0][1].body).productId, 'abc');
  global.fetch = orig;
});
