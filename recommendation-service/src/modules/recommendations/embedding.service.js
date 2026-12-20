const { loadModel } = require("./model.service");
const axios = require("axios");
const LRUCache = require("../../utils/lruCache");
const { HashRing } = require("../../utils/hashRing");

// Optional sharding of the embedding cache across instances (consistent hashing, virtual nodes).
// CACHE_NODES="http://rec-1:5002,http://rec-2:5002"  SELF_URL="http://rec-1:5002"
// Each text is owned by exactly one node, so N instances hold ~1/N of the cache each.
const NODES = (process.env.CACHE_NODES || "").split(",").map((s) => s.trim()).filter(Boolean);
const SELF = process.env.SELF_URL;
const ring = NODES.length > 1 && SELF ? new HashRing(NODES, parseInt(process.env.CACHE_VNODES, 10) || 150) : null;

// Cap memory: each entry is a 384-dim Float32Array (~1.5 KB) plus its key text,
// so the default 5000 entries is on the order of 10-15 MB.
const MAX_ENTRIES = parseInt(process.env.EMBEDDING_CACHE_MAX, 10) || 5000;

// Maps input text -> Promise<Float32Array>.
// Caching the *promise* (not just the result) means concurrent requests for the
// same text share one inference instead of each starting their own.
const embeddingCache = new LRUCache(MAX_ENTRIES);

const computeEmbedding = async (text) => {
    const extractor = await loadModel();
    const output = await extractor(text, {
        pooling: "mean",
        normalize: true,
    });
    // Copy: don't keep a view into the tensor's underlying buffer alive.
    return new Float32Array(output.data);
};

const getLocalEmbedding = (text) => {
    const cached = embeddingCache.get(text);
    if (cached) return cached;

    const promise = computeEmbedding(text);
    embeddingCache.set(text, promise);

    // Never keep a failed computation cached, or one transient error would
    // poison that text until it gets evicted.
    promise.catch(() => {
        if (embeddingCache.peek(text) === promise) {
            embeddingCache.delete(text);
        }
    });

    return promise;
};

const remoteEmbedding = async (owner, text) => {
    const { data } = await axios.post(`${owner}/internal/embedding`, { text }, {
        headers: { "x-internal-key": process.env.INTERNAL_API_KEY || "" },
        timeout: 1500,
    });
    return Float32Array.from(data.embedding);
};

// Owner computes and caches; if the owner is unreachable we compute locally (uncached) so
// a dead peer degrades performance, never correctness.
const getEmbedding = (text) => {
    const owner = ring && ring.get(text);
    if (!owner || owner === SELF) return getLocalEmbedding(text);
    return remoteEmbedding(owner, text).catch(() => computeEmbedding(text));
};

module.exports = {
    getEmbedding,
    getLocalEmbedding,
    _ring: ring,
    // exposed for tests / diagnostics
    _cache: embeddingCache,
};
