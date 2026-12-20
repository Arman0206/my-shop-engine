const { getProductById, getUserAffinity } = require("../../clients/coreServiceClient");
const { getIndex, invalidateIndex } = require("../../retrieval/indexManager");
const { normalize } = require("../../retrieval/catalogIndex");
const { scoreProduct } = require("./scoring.service");
const { rankProducts } = require("./ranking.service");
const { generateRecommendationReasons } = require("./reason.service");
const { personalize } = require("./personalization.service");
const { assignVariant, variants } = require("./experiments");
const { getEmbedding } = require("./embedding.service");
const { buildProductText } = require("./similarity.service");
const TwoLayerCache = require("../../cache/twoLayerCache");
const LRUCache = require("../../utils/lruCache");
const { getRedis } = require("../../cache/redis");
const { time } = require("../../metrics");

const MODE = process.env.RETRIEVAL_MODE || "hybrid"; // hybrid | dense | bm25 | popularity
const POOL_K = parseInt(process.env.RETRIEVAL_K, 10) || 40;
const BASE_N = 10; // cached per product/variant; each user's top 5 is re-ranked from these
const PRICE_RATIO = parseFloat(process.env.CANDIDATE_MAX_PRICE_RATIO) || 2;
const FALLBACK_REASON = "Recommended based on AI semantic similarity.";

// L1 (in-process) + L2 (Redis, shared by all instances). Invalidated by product id.
const cache = new TwoLayerCache({
    redis: getRedis(),
    l1Max: parseInt(process.env.RECOMMENDATION_CACHE_MAX, 10) || 500,
    l2TtlSec: Math.round((parseInt(process.env.RECOMMENDATION_CACHE_TTL_MS, 10) || 5 * 60 * 1000) / 1000),
    onInvalidate: invalidateIndex, // another instance saw the change: refresh our catalog index too
});
const inflight = new Map(); // single-flight: concurrent misses share one computation
const affinityCache = new LRUCache(1000);

const strip = ({ embedding, __v, ...rest }) => rest;
const uniq = (arr) => [...new Set(arr.filter(Boolean))];
const mean = (arr) => arr.reduce((a, b) => a + (b || 0), 0) / (arr.length || 1);

// Index hit -> no inference at all (stored embedding). Miss (brand-new product) -> ask core + embed.
const resolveItem = async (index, id) => {
    const it = index.get(id);
    if (it) return it;
    const p = await getProductById(id); // throws 404 for a product that really does not exist
    const text = buildProductText(p);
    return { id, product: strip(p), text, vec: normalize(await getEmbedding(text)) };
};

const computeBase = async (ids, weights) => {
    const index = await time("index", getIndex);
    const items = await Promise.all(ids.map((id) => resolveItem(index, id)));
    const prods = items.map((i) => i.product);

    // One product: itself. Several (cart): a pseudo product = their centroid embedding + mean price.
    const selected = prods.length === 1 ? strip(prods[0]) : {
        _id: "bundle", bundle: true, productName: prods.map((p) => p.productName).join(" + "),
        category: uniq(prods.map((p) => p.category)).join(", "), brand: uniq(prods.map((p) => p.brand)).join(", "),
        price: mean(prods.map((p) => p.price)), rating: Number(mean(prods.map((p) => p.rating)).toFixed(2)),
    };
    const dim = items[0].vec.length, sum = new Float32Array(dim);
    items.forEach((i) => i.vec.forEach((x, k) => { sum[k] += x; }));
    const vector = items.length === 1 ? items[0].vec : normalize(sum);

    const pool = await time("retrieve", async () => index.search({
        text: items.map((i) => i.text).join(" "), vector, excludeIds: ids, k: POOL_K, mode: MODE,
        maxPrice: selected.price > 0 ? selected.price * PRICE_RATIO : undefined,
    }));
    const scored = await time("score", async () => pool.map(({ product, similarity }) => ({ ...product, score: scoreProduct(selected, product, { similarity, weights }) })));
    const ranked = await time("rank", async () => rankProducts(scored, BASE_N));
    const reasons = ranked.length ? await time("llm", () => generateRecommendationReasons(selected, ranked)) : [];

    return {
        value: {
            selectedProduct: selected,
            items: ranked.map((p) => ({ ...p, reason: reasons.find((r) => r.productId === p._id)?.reason || FALLBACK_REASON })),
        },
        degraded: ranked.length > 0 && reasons.length === 0, // never cache a Gemini-less answer
    };
};

const getAffinity = (ctx) => {
    if (!ctx.token) return null;
    const hit = affinityCache.get(ctx.userId);
    if (hit && hit.exp > Date.now()) return hit.promise;
    const entry = { exp: Date.now() + 60000, promise: getUserAffinity(ctx.token) };
    affinityCache.set(ctx.userId, entry);
    return entry.promise;
};

// ids: one product id (classic) or several (cart bundle). ctx: { userId, token }
const getRecommendations = async (ids, ctx = {}) => {
    ids = uniq(ids.map(String)).sort();
    const variant = assignVariant(ctx.userId ?? "anon");
    const key = `${variant}:${ids.length > 1 ? "b:" : ""}${ids.join(",")}`;

    let base = await cache.get(key);
    if (!base) {
        if (!inflight.has(key)) {
            const p = computeBase(ids, variants[variant])
                .then(async ({ value, degraded }) => {
                    if (!degraded) await cache.set(key, value, [...ids, ...value.items.map((i) => i._id)]);
                    return value;
                })
                .finally(() => inflight.delete(key));
            inflight.set(key, p);
        }
        base = await inflight.get(key);
    }

    const affinity = await getAffinity(ctx);
    const recommendations = personalize(base.items, affinity, 5);
    return {
        selectedProduct: base.selectedProduct,
        recommendations,
        variant,
        personalized: recommendations.some((r) => r.personalBoost > 0),
    };
};

module.exports = { getRecommendations, cache };
