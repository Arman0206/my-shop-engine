const { BM25 } = require("./bm25");
const { rrf } = require("./rrf");

const DIM = parseInt(process.env.EMBEDDING_DIM, 10) || 384;

const normalize = (v) => { let m = 0; for (const x of v) m += x * x; m = Math.sqrt(m) || 1; return Float32Array.from(v, (x) => x / m); };
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

// In-memory retrieval index over the catalog: BM25 + dense vectors (stored `embedding` field
// when present, computed otherwise). Modes: popularity | dense | bm25 | hybrid (RRF).
class CatalogIndex {
    static async build(products, { embed, buildText }) {
        const items = [];
        let computed = 0;
        for (const p of products) {
            const { embedding, __v, ...product } = p;
            const stored = Array.isArray(embedding) && embedding.length === DIM;
            if (!stored) computed++;
            items.push({ id: String(p._id), product, text: buildText(p), vec: normalize(stored ? embedding : await embed(buildText(p))) });
        }
        const idx = new CatalogIndex(items);
        idx.computed = computed;
        return idx;
    }

    constructor(items) {
        this.items = items;
        this.byId = new Map(items.map((it) => [it.id, it]));
        this.bm25 = new BM25(items.map((i) => i.text));
    }

    get(id) { return this.byId.get(String(id)); }

    // -> [{ product, similarity }] best first. `vector` must be unit length.
    search({ text, vector, excludeIds = [], maxPrice, k = 40, mode = "hybrid", rrfK = 60 }) {
        const ex = new Set(excludeIds.map(String));
        const bmAll = mode === "dense" || mode === "popularity" ? null : this.bm25.scores(text);
        const rows = [];
        this.items.forEach((it, i) => {
            if (ex.has(it.id) || (maxPrice != null && it.product.price > maxPrice)) return;
            rows.push({ it, sim: dot(vector, it.vec), bm: bmAll ? bmAll[i] : 0 });
        });
        const byId = (a, b) => (a.it.id < b.it.id ? -1 : 1);
        let ordered;
        if (mode === "popularity") {
            ordered = rows.sort((a, b) => (b.it.product.views || 0) - (a.it.product.views || 0) || (b.it.product.rating || 0) - (a.it.product.rating || 0) || byId(a, b));
        } else if (mode === "dense") {
            ordered = rows.sort((a, b) => b.sim - a.sim || byId(a, b));
        } else if (mode === "bm25") {
            ordered = rows.filter((r) => r.bm > 0).sort((a, b) => b.bm - a.bm || byId(a, b));
        } else {
            const dense = [...rows].sort((a, b) => b.sim - a.sim || byId(a, b)).map((r) => r.it.id);
            const lex = rows.filter((r) => r.bm > 0).sort((a, b) => b.bm - a.bm || byId(a, b)).map((r) => r.it.id);
            const m = new Map(rows.map((r) => [r.it.id, r]));
            ordered = rrf([dense, lex], rrfK).map((x) => m.get(x.id));
        }
        return ordered.slice(0, k).map((r) => ({ product: r.it.product, similarity: r.sim }));
    }
}

module.exports = { CatalogIndex, normalize, dot };
