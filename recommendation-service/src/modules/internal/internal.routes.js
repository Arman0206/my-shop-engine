const crypto = require("crypto");
const express = require("express");
const { getLocalEmbedding } = require("../recommendations/embedding.service");
const { cache } = require("../recommendations/recommendation.service");
const { invalidateIndex } = require("../../retrieval/indexManager");

const router = express.Router();

// Service-to-service only: shared secret in x-internal-key (constant-time compare).
const requireInternal = (req, res, next) => {
    const key = process.env.INTERNAL_API_KEY || "";
    const got = req.get("x-internal-key") || "";
    const ok = key.length >= 16 && got.length === key.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(key));
    return ok ? next() : res.status(401).json({ message: "Unauthorized" });
};
router.use(requireInternal);

// Embedding-cache shard owner endpoint (see embedding.service.js).
router.post("/embedding", async (req, res, next) => {
    try {
        const { text } = req.body || {};
        if (typeof text !== "string" || !text || text.length > 5000) return res.status(400).json({ message: "text required" });
        res.json({ embedding: Array.from(await getLocalEmbedding(text)) });
    } catch (e) { next(e); }
});

// Called by core-service after a product is created/updated/deleted.
router.post("/invalidate", async (req, res, next) => {
    try {
        const { productId } = req.body || {};
        if (!/^[0-9a-fA-F]{24}$/.test(productId || "")) return res.status(400).json({ message: "productId required" });
        invalidateIndex();
        res.json({ invalidated: await cache.invalidate(productId) });
    } catch (e) { next(e); }
});

router.post("/flush", async (req, res, next) => {
    try { await cache.flush(); invalidateIndex(); res.json({ flushed: true }); } catch (e) { next(e); }
});

module.exports = router;
