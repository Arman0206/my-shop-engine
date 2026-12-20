// EMBEDDING_STUB=true swaps MiniLM for a hashed bag-of-words encoder: no model download,
// deterministic, used by unit tests and CI. Never enable it in production.
const stubExtractor = async (text) => {
    const v = new Float32Array(384);
    for (const w of String(text).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)) {
        let h = 2166136261;
        for (const ch of w) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
        v[h % 384] += 1;
    }
    const n = Math.sqrt(v.reduce((a, x) => a + x * x, 0)) || 1;
    return { data: v.map((x) => x / n) };
};

// Holds the *promise* of the loaded model, not the model itself.
// The old code checked `if (!extractor)` and then awaited the (slow) load, so
// every request arriving during that window started its own load. Storing the
// promise synchronously, before any await, means all concurrent callers share
// exactly one load.
let modelPromise = null;

const loadModel = () => {
    if (process.env.EMBEDDING_STUB === "true") return Promise.resolve(stubExtractor);
    const { pipeline } = require("@xenova/transformers");
    if (!modelPromise) {
        console.log("Loading embedding model...");
        modelPromise = pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2")
            .then((extractor) => {
                console.log("Embedding model loaded.");
                return extractor;
            })
            .catch((error) => {
                // Don't cache a failure: let the next request retry the load.
                modelPromise = null;
                throw error;
            });
    }
    return modelPromise;
};

module.exports = {
    loadModel,
};
