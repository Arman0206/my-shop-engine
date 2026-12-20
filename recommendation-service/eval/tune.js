// Grid-searches scoring weights (sum = 100, step 10; guard-rails: similarity >= 20, views <= 30 so it can't drop relevance or chase popularity) for the best nDCG@5 on the labelled set.
// Prints a ready-to-paste SCORING_VARIANTS value. Small label sets overfit: validate with A/B (CTR) before shipping.
const { load, evaluate } = require("./lib");
const { DEFAULT_WEIGHTS } = require("../src/config/weights");

(async () => {
    const data = await load(), results = [];
    for (let s = 20; s <= 100; s += 10) for (let r = 0; r <= 100 - s; r += 10) for (let p = 0; p <= 100 - s - r; p += 10) {
        const weights = { similarity: s, rating: r, price: p, views: 100 - s - r - p };
        if (weights.views > 30) continue;
        results.push({ weights, ...evaluate(data, { mode: "hybrid", weights }) });
    }
    results.sort((a, b) => b.ndcg - a.ndcg || b.recall - a.recall);
    const base = evaluate(data, { mode: "hybrid", weights: DEFAULT_WEIGHTS });
    console.log(`default 40/20/10/30  nDCG@5=${base.ndcg.toFixed(3)} recall@5=${base.recall.toFixed(3)}`);
    results.slice(0, 5).forEach((x) => console.log(`${JSON.stringify(x.weights)}  nDCG@5=${x.ndcg.toFixed(3)} recall@5=${x.recall.toFixed(3)}`));
    console.log("\nSCORING_VARIANTS=" + JSON.stringify({ control: DEFAULT_WEIGHTS, tuned: results[0].weights }));
})();
