const rankProducts = (products, n = 5) => [...products].sort((a, b) => b.score - a.score).slice(0, n);

module.exports = { rankProducts };
