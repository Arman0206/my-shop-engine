const express = require("express");
const router = express.Router();

const { recommendProducts, recommendBundle } = require("./recommendation.controller");
const { requireAuth } = require("../../middlewares/auth");
const { createRateLimiter } = require("../../middlewares/tokenBucket");

// Token bucket per user (Redis when REDIS_URL is set, in-process fallback otherwise):
// `limit` requests of burst, refilled at limit/60 per second.
const limit = parseInt(process.env.RECOMMENDATION_RATE_LIMIT, 10) || 30;
const recommendationLimiter = createRateLimiter({ capacity: limit, refillPerSec: limit / 60, keyFn: (req) => req.user.id });

router.get("/:productId", requireAuth, recommendationLimiter, recommendProducts);
router.post("/bundle", requireAuth, recommendationLimiter, recommendBundle);

module.exports = router;
module.exports.limiter = recommendationLimiter;
