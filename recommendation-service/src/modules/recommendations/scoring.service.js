const { calculateSimilarity } = require("./similarity.service");
const { DEFAULT_WEIGHTS } = require("../../config/weights");

const PRICE_BAND = parseFloat(process.env.PRICE_BAND) || 1000;

// Pure scoring: weights are config (see config/weights.js), not constants.
const scoreProduct = (selected, candidate, { similarity, weights = DEFAULT_WEIGHTS }) => {
    let score = similarity * weights.similarity;
    score += ((candidate.rating || 0) / 5) * weights.rating;
    if (Math.abs(selected.price - candidate.price) <= PRICE_BAND) score += weights.price;
    score += Math.min(((candidate.views || 0) / 1000) * weights.views, weights.views);
    return Number(score.toFixed(2));
};

// Backwards compatible entry point (computes similarity itself when not supplied).
const calculateScore = async (selected, candidate, opts = {}) => {
    const similarity = opts.similarity ?? (await calculateSimilarity(selected, candidate));
    return scoreProduct(selected, candidate, { ...opts, similarity });
};

module.exports = { calculateScore, scoreProduct };
