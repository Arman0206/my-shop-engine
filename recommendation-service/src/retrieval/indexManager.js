const { CatalogIndex } = require("./catalogIndex");
const { getAllProducts } = require("../clients/coreServiceClient");
const { getLocalEmbedding, getEmbedding } = require("../modules/recommendations/embedding.service");
const { buildProductText } = require("../modules/recommendations/similarity.service");

const TTL_MS = parseInt(process.env.INDEX_TTL_MS, 10) || 5 * 60 * 1000;
const MIN_REBUILD_MS = parseInt(process.env.INDEX_MIN_REBUILD_MS, 10) || 5000;

let index = null, builtAt = 0, stale = false, building = null;

const build = async () => {
    const products = await getAllProducts();
    const idx = await CatalogIndex.build(products, { embed: getEmbedding, buildText: buildProductText });
    if (idx.computed) console.warn(`catalog index: ${idx.computed} product(s) had no stored embedding; run "npm run backfill"`);
    index = idx; builtAt = Date.now(); stale = false;
    return idx;
};

// Stale-while-error: if core is down we keep serving the last good index.
const getIndex = async () => {
    const age = Date.now() - builtAt;
    const needs = !index || age > TTL_MS || (stale && age > MIN_REBUILD_MS);
    if (!needs) return index;
    if (!building) building = build().finally(() => { building = null; });
    if (index) return building.catch((e) => { console.error("index refresh failed:", e.message); return index; });
    return building;
};

const invalidateIndex = () => { stale = true; };

module.exports = { getIndex, invalidateIndex, _reset: () => { index = null; builtAt = 0; stale = false; building = null; } };
