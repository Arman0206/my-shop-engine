// Runs only when TEST_REDIS_URL is set (CI provides a Redis service). Skipped locally otherwise.
const test = require("node:test");
const assert = require("node:assert");
const url = process.env.TEST_REDIS_URL;

test("real Redis: token bucket is atomic and shared; cache invalidation propagates", { skip: !url && "TEST_REDIS_URL not set" }, async () => {
    const Redis = require("ioredis");
    const { createRateLimiter } = require("../src/middlewares/tokenBucket");
    const TwoLayerCache = require("../src/cache/twoLayerCache");
    const mk = () => new Redis(url, { enableOfflineQueue: false });
    const r1 = mk(), r2 = mk();
    await new Promise((r) => setTimeout(r, 200));
    await r1.flushdb();

    // Two "instances" share one 10-token bucket: exactly 10 of 40 concurrent requests pass.
    const a = createRateLimiter({ capacity: 10, refillPerSec: 0.001, keyFn: () => "x", redis: r1 });
    const b = createRateLimiter({ capacity: 10, refillPerSec: 0.001, keyFn: () => "x", redis: r2 });
    const res = await Promise.all(Array.from({ length: 40 }, (_, i) => (i % 2 ? a : b).check("u1")));
    assert.equal(res.filter((x) => x.ok).length, 10);
    assert.ok(res.every((x) => x.backend === "redis"));

    // Instance A caches, instance B sees it via L2, invalidation by product id clears both.
    const c1 = new TwoLayerCache({ redis: r1, prefix: "t" }), c2 = new TwoLayerCache({ redis: r2, prefix: "t" });
    await new Promise((r) => setTimeout(r, 200));
    await c1.set("control:A", { v: 1 }, ["A", "X"]);
    assert.deepEqual(await c2.get("control:A"), { v: 1 });
    await c1.invalidate("X");
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(await c2.get("control:A"), undefined);
    assert.equal(await c1.get("control:A"), undefined);
    r1.disconnect(); r2.disconnect(); c1.sub?.disconnect(); c2.sub?.disconnect();
});
