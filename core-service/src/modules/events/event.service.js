const Event = require('./event.model');
const Product = require('../products/product.model');
const Cart = require('../cart/cart.model');
const { summarize } = require('./event.validation');

const record = (events) => Event.insertMany(events, { ordered: false });

const stats = async () => summarize(await Event.aggregate([{ $group: { _id: { variant: '$variant', type: '$type' }, n: { $sum: 1 } } }]));

// Interaction history -> { categories, brands } counts. add_to_cart = 3, cart row = 2, click = 1.
const affinity = async (userId) => {
  const since = new Date(Date.now() - 90 * 24 * 3600 * 1000);
  const [events, cart] = await Promise.all([
    Event.find({ userId, type: { $in: ['click', 'add_to_cart'] }, createdAt: { $gte: since } }).sort({ createdAt: -1 }).limit(500).select('productId type').lean(),
    Cart.find({ userId }).select('productId').lean()
  ]);
  const weights = new Map();
  const add = (id, w) => weights.set(String(id), (weights.get(String(id)) || 0) + w);
  events.forEach((e) => add(e.productId, e.type === 'add_to_cart' ? 3 : 1));
  cart.forEach((c) => add(c.productId, 2));
  if (!weights.size) return { categories: {}, brands: {} };
  const products = await Product.find({ _id: { $in: [...weights.keys()] } }).select('category brand').lean();
  const out = { categories: {}, brands: {} };
  for (const p of products) {
    const w = weights.get(String(p._id));
    if (p.category) out.categories[p.category] = (out.categories[p.category] || 0) + w;
    if (p.brand) out.brands[p.brand] = (out.brands[p.brand] || 0) + w;
  }
  return out;
};

module.exports = { record, stats, affinity };
