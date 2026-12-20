const test = require("node:test");
const assert = require("node:assert");
const { createRateLimiter, MemoryBucket } = require("../src/middlewares/tokenBucket");

test("burst: capacity allowed, the rest rejected, then refills over time", async () => {
    let t = 0; const mb = new MemoryBucket(10, 1, () => t);
    const burst = Array.from({ length: 50 }, () => mb.take("u").ok);
    assert.equal(burst.filter(Boolean).length, 10);
    t += 3000;
    assert.equal(Array.from({ length: 5 }, () => mb.take("u").ok).filter(Boolean).length, 3);
});

test("keys are independent", () => {
    const mb = new MemoryBucket(1, 0.001);
    assert.ok(mb.take("a").ok); assert.ok(!mb.take("a").ok); assert.ok(mb.take("b").ok);
});

test("falls back to memory when Redis errors", async () => {
    const redis = { defineCommand() {}, tokenBucket: async () => { throw new Error("ECONNREFUSED"); } };
    const lim = createRateLimiter({ capacity: 3, refillPerSec: 0.001, keyFn: () => "k", redis });
    const r = [await lim.check("k"), await lim.check("k"), await lim.check("k"), await lim.check("k")];
    assert.deepEqual(r.map((x) => x.ok), [true, true, true, false]);
    assert.ok(r.every((x) => x.backend === "memory"));
});

test("uses Redis result when available", async () => {
    const redis = { defineCommand() {}, tokenBucket: async () => [0, "0"] };
    const lim = createRateLimiter({ capacity: 3, refillPerSec: 1, keyFn: () => "k", redis });
    const r = await lim.check("k");
    assert.equal(r.ok, false); assert.equal(r.backend, "redis");
});

test("middleware answers 429 with Retry-After", async () => {
    const lim = createRateLimiter({ capacity: 1, refillPerSec: 0.5, keyFn: () => "k", redis: null });
    const res = { h: {}, set(k, v) { this.h[k] = v; return this; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; } };
    let nexts = 0; const next = () => nexts++;
    await lim({}, res, next); await lim({}, res, next);
    assert.equal(nexts, 1); assert.equal(res.code, 429); assert.equal(res.h["Retry-After"], "2");
});
