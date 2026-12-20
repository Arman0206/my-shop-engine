const test = require("node:test");
const assert = require("node:assert");
const TwoLayerCache = require("../src/cache/twoLayerCache");

// Minimal in-memory stand-in for the ioredis calls the cache makes. Real-Redis coverage: see ci.yml.
class FakeRedis {
    constructor() { this.kv = new Map(); this.sets = new Map(); this.published = []; this.down = false; }
    _chk() { if (this.down) throw new Error("down"); }
    async get(k) { this._chk(); return this.kv.get(k) ?? null; }
    multi() { const ops = []; const m = { set: (k, v) => (ops.push(() => this.kv.set(k, v)), m), sadd: (k, v) => (ops.push(() => { (this.sets.get(k) || this.sets.set(k, new Set()).get(k)).add(v); }), m), expire: () => m, exec: async () => { this._chk(); ops.forEach((o) => o()); } }; return m; }
    async smembers(k) { this._chk(); return [...(this.sets.get(k) || [])]; }
    async del(...ks) { this._chk(); ks.forEach((k) => { this.kv.delete(k); this.sets.delete(k); }); }
    async publish(c, m) { this._chk(); this.published.push([c, m]); }
    duplicate() { return { on() {}, subscribe: async () => {} }; }
}

test("L1 hit, then L2 hit from a second instance, then miss", async () => {
    const redis = new FakeRedis();
    const a = new TwoLayerCache({ redis }), b = new TwoLayerCache({ redis });
    assert.equal(await a.get("k"), undefined);
    await a.set("k", { n: 1 }, ["p1"]);
    assert.deepEqual(await a.get("k"), { n: 1 });   // L1
    assert.deepEqual(await b.get("k"), { n: 1 });   // L2 (shared)
    assert.deepEqual(await b.get("k"), { n: 1 });   // now L1 on b
    assert.deepEqual([a.stats.l1, a.stats.l2, a.stats.miss], [1, 0, 1]);
    assert.deepEqual([b.stats.l1, b.stats.l2], [1, 1]);
});

test("invalidate(productId) removes every result that mentions it, in both layers", async () => {
    const redis = new FakeRedis(), c = new TwoLayerCache({ redis });
    await c.set("control:A", { v: 1 }, ["A", "X"]);
    await c.set("control:B", { v: 2 }, ["B", "X"]);
    await c.set("control:C", { v: 3 }, ["C"]);
    assert.equal(await c.invalidate("X"), 2);
    const fresh = new TwoLayerCache({ redis });
    assert.equal(await c.get("control:A"), undefined);
    assert.equal(await fresh.get("control:B"), undefined);
    assert.deepEqual(await fresh.get("control:C"), { v: 3 });
    assert.equal(redis.published.length, 1);
});

test("Redis outage degrades to L1-only without throwing", async () => {
    const redis = new FakeRedis(), c = new TwoLayerCache({ redis });
    redis.down = true;
    await c.set("k", 1, ["p"]);
    assert.equal(await c.get("k"), 1);
    await c.invalidate("p");
    assert.equal(await c.get("k"), undefined);
});

test("L1 TTL expiry and LRU bound", async () => {
    const c = new TwoLayerCache({ l1Max: 2, l1TtlMs: 5 });
    await c.set("a", 1); await c.set("b", 2); await c.set("c", 3);
    assert.equal(await c.get("a"), undefined);
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(await c.get("c"), undefined);
});
