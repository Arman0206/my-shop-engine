const mongoose = require('mongoose');

// One row per impression / click / add-to-cart on a recommendation. `variant` is the
// scoring-weights experiment arm the shopper was in, so CTR can be compared per variant.
const eventSchema = new mongoose.Schema({
  userId: { type: String, required: true },
  type: { type: String, enum: ['impression', 'click', 'add_to_cart'], required: true },
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  sourceProductId: { type: String },
  position: { type: Number },
  variant: { type: String, default: 'control' },
  createdAt: { type: Date, default: Date.now }
});
eventSchema.index({ userId: 1, createdAt: -1 });
eventSchema.index({ variant: 1, type: 1 });

module.exports = mongoose.model('Event', eventSchema);
