const test = require("node:test");
const assert = require("node:assert");
const { BM25 } = require("../src/retrieval/bm25");
const { rrf } = require("../src/retrieval/rrf");
const { CatalogIndex, normalize } = require("../src/retrieval/catalogIndex");
const { getLocalEmbedding } = require("../src/modules/recommendations/embedding.service");
const { buildProductText } = require("../src/modules/recommendations/similarity.service");

test("BM25 ranks the lexically matching doc first", () => {
    const s = new BM25(["wireless mouse for laptop", "steel kettle", "laptop bag"]).scores("wireless laptop mouse");
    assert.ok(s[0] > s[2] && s[2] > s[1]);
});

test("RRF rewards agreement between rankers", () => {
    const out = rrf([["x", "b", "c"], ["y", "b", "d"]]);
    assert.equal(out[0].id, "b"); // 2 x 1/62 beats a single rank-1 vote (1/61)
    assert.deepEqual(out.map((x) => x.id).sort(), ["b", "c", "d", "x", "y"]);
});

const P = (id, name, desc, views, price = 100) => ({ _id: id, productName: name, category: "x", brand: "b", description: desc, views, rating: 4, price });
const catalog = [
    P("1", "Laptop", "thin laptop computer", 500),
    P("2", "Wireless Mouse", "mouse for laptop computer", 1),            // new + unpopular, relevant
    P("3", "Kettle", "electric kettle for tea", 9000),                    // popular, irrelevant
    P("4", "Toaster", "bread toaster", 8000),
];

test("popularity-only buries the new relevant product; hybrid surfaces it", async () => {
    const idx = await CatalogIndex.build(catalog, { embed: getLocalEmbedding, buildText: buildProductText });
    const sel = idx.get("1"), q = { text: sel.text, vector: sel.vec, excludeIds: ["1"], k: 1 };
    assert.equal(idx.search({ ...q, mode: "popularity" })[0].product._id, "3");
    assert.equal(idx.search({ ...q, mode: "hybrid" })[0].product._id, "2");
});

test("stored embeddings are used instead of recomputing", async () => {
    const calls = [];
    const emb = Array(384).fill(0); emb[0] = 1;
    const idx = await CatalogIndex.build([{ ...catalog[0], embedding: emb }], { embed: async (t) => { calls.push(t); return emb; }, buildText: buildProductText });
    assert.equal(calls.length, 0);
    assert.equal(idx.computed, 0);
});

test("maxPrice and excludeIds filters apply", async () => {
    const idx = await CatalogIndex.build([P("1", "a", "a", 1, 10), P("2", "a b", "a", 1, 500), P("3", "a c", "a", 1, 20)], { embed: getLocalEmbedding, buildText: buildProductText });
    const r = idx.search({ text: "a", vector: normalize(new Float32Array(384).fill(1)), excludeIds: ["1"], maxPrice: 100, mode: "hybrid" });
    assert.deepEqual(r.map((x) => x.product._id), ["3"]);
});
