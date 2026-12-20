// Tells recommendation-service a product changed so cached recommendations mentioning it are dropped.
// Fire-and-forget: if it is down, the cache TTL is the backstop. Needs RECOMMENDATION_SERVICE_URL + INTERNAL_API_KEY.
const notifyProductChanged = (productId) => {
  const url = process.env.RECOMMENDATION_SERVICE_URL;
  const key = process.env.INTERNAL_API_KEY;
  if (!url || !key) return;
  fetch(`${url}/internal/invalidate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-internal-key': key },
    body: JSON.stringify({ productId: String(productId) }),
    signal: AbortSignal.timeout(2000)
  }).catch(() => {});
};
module.exports = { notifyProductChanged };
