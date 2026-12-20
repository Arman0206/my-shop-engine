const OBJECT_ID = /^[0-9a-fA-F]{24}$/;
const TYPES = new Set(['impression', 'click', 'add_to_cart']);
const MAX_BATCH = 50;

// Returns a clean event or null. Never trusts userId from the body.
const sanitizeEvent = (e, userId) => {
  if (!e || !TYPES.has(e.type) || !OBJECT_ID.test(e.productId || '')) return null;
  const out = { userId, type: e.type, productId: e.productId };
  if (e.sourceProductId != null) {
    if (typeof e.sourceProductId !== 'string' || e.sourceProductId.length > 200) return null;
    out.sourceProductId = e.sourceProductId;
  }
  if (e.position != null) {
    if (!Number.isInteger(e.position) || e.position < 0 || e.position > 100) return null;
    out.position = e.position;
  }
  if (e.variant != null) {
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(e.variant)) return null;
    out.variant = e.variant;
  }
  return out;
};

const sanitizeBatch = (body, userId) => {
  const list = Array.isArray(body?.events) ? body.events : body ? [body] : [];
  if (!list.length || list.length > MAX_BATCH) return null;
  const clean = list.map((e) => sanitizeEvent(e, userId));
  return clean.every(Boolean) ? clean : null;
};

// Pure: events -> CTR per variant. ctr = add_to_cart / impression, click_rate = click / impression.
const summarize = (rows) => {
  const out = {};
  for (const { _id: { variant, type }, n } of rows) {
    out[variant] ||= { impression: 0, click: 0, add_to_cart: 0 };
    out[variant][type] = n;
  }
  for (const v of Object.values(out)) {
    v.click_rate = v.impression ? v.click / v.impression : 0;
    v.ctr = v.impression ? v.add_to_cart / v.impression : 0;
  }
  return out;
};

module.exports = { sanitizeEvent, sanitizeBatch, summarize, MAX_BATCH };
