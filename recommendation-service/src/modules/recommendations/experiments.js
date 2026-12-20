const { hash32 } = require("../../utils/hashRing");
const { loadVariants } = require("../../config/weights");

const variants = loadVariants();
const names = Object.keys(variants);

// Deterministic per-user bucketing, so a shopper always sees the same variant.
const assignVariant = (userId) => (names.length === 1 ? names[0] : names[hash32(`exp:${userId}`) % names.length]);

module.exports = { assignVariant, variants, names };
