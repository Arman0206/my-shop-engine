const fs = require("fs");
const path = require("path");
const { CatalogIndex } = require("../src/retrieval/catalogIndex");
const { getLocalEmbedding } = require("../src/modules/recommendations/embedding.service");
const { buildProductText } = require("../src/modules/recommendations/similarity.service");
const { scoreProduct } = require("../src/modules/recommendations/scoring.service");
const { recallAtK, ndcgAtK } = require("./metrics");

if (process.env.EVAL_ENCODER === "stub") process.env.EMBEDDING_STUB = "true"; // offline smoke runs only

const read = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, f), "utf8"));
const load = async () => {
    const products = read("data/products.json"), labels = read("data/labels.json");
    const idx = await CatalogIndex.build(products, { embed: getLocalEmbedding, buildText: buildProductText });
    const byName = new Map(products.map((p) => [p.productName, p._id]));
    const queries = Object.entries(labels).map(([q, rel]) => ({ id: byName.get(q), relevant: new Set(rel.map((n) => byName.get(n))) }));
    return { idx, queries };
};

// ranker(query item) -> ranked ids. `weights` => full pipeline (retrieve pool of 40, score, take top-k).
const evaluate = ({ idx, queries }, { mode, weights, k = 5 }) => {
    let recall = 0, ndcg = 0;
    for (const q of queries) {
        const sel = idx.get(q.id);
        const maxPrice = sel.product.price * 2;
        const hits = idx.search({ text: sel.text, vector: sel.vec, excludeIds: [q.id], maxPrice, mode, k: weights ? 40 : k });
        const ranked = (weights
            ? hits.map((h) => ({ id: h.product._id, s: scoreProduct(sel.product, h.product, { similarity: h.similarity, weights }) })).sort((a, b) => b.s - a.s)
            : hits.map((h) => ({ id: h.product._id }))).map((x) => x.id);
        recall += recallAtK(ranked, q.relevant, k);
        ndcg += ndcgAtK(ranked, q.relevant, k);
    }
    return { recall: recall / queries.length, ndcg: ndcg / queries.length };
};

module.exports = { load, evaluate, read };
