const LRU = require("../utils/lruCache");
const { cacheRequests } = require("../metrics");

// L1 = in-process LRU, L2 = Redis. Entries remember which product ids they contain
// ("related"), so invalidate(productId) drops every cached result mentioning it.
class TwoLayerCache {
    constructor({ redis = null, l1Max = 500, l1TtlMs, l2TtlSec = 300, prefix = "rec", channel = "rec:invalidate", onInvalidate = () => {} } = {}) {
        this.redis = redis;
        this.l1 = new LRU(l1Max);
        this.l2TtlSec = l2TtlSec;
        // With Redis, keep L1 short so a missed pub/sub message cannot leave stale data for long.
        this.l1TtlMs = l1TtlMs || (redis ? 60000 : l2TtlSec * 1000);
        this.prefix = prefix;
        this.channel = channel;
        this.onInvalidate = onInvalidate;
        this.stats = { l1: 0, l2: 0, miss: 0 };
        if (redis) this._subscribe();
    }

    _k(key) { return `${this.prefix}:${key}`; }
    _i(id) { return `${this.prefix}idx:${id}`; }

    _subscribe() {
        try {
            this.sub = this.redis.duplicate({ enableOfflineQueue: true });
            this.sub.on("error", () => {});
            this.sub.subscribe(this.channel).catch(() => {});
            this.sub.on("message", (_c, msg) => {
                try { const ids = JSON.parse(msg); this._dropLocal(ids); this.onInvalidate(ids); } catch { /* ignore */ }
            });
        } catch { /* no pub/sub: TTL is the backstop */ }
    }

    _dropLocal(ids) {
        const set = new Set(ids);
        for (const [k, e] of [...this.l1.map]) if (e.related.some((r) => set.has(r))) this.l1.delete(k);
    }

    _count(layer) { this.stats[layer]++; cacheRequests.inc({ layer }); }

    async get(key) {
        const e = this.l1.get(key);
        if (e && e.exp > Date.now()) { this._count("l1"); return e.value; }
        if (e) this.l1.delete(key);
        if (this.redis) {
            try {
                const raw = await this.redis.get(this._k(key));
                if (raw) {
                    const { v, r } = JSON.parse(raw);
                    this.l1.set(key, { value: v, related: r, exp: Date.now() + this.l1TtlMs });
                    this._count("l2");
                    return v;
                }
            } catch { /* Redis down: behave as L1-only */ }
        }
        this._count("miss");
        return undefined;
    }

    async set(key, value, related = []) {
        this.l1.set(key, { value, related, exp: Date.now() + this.l1TtlMs });
        if (!this.redis) return;
        try {
            const p = this.redis.multi().set(this._k(key), JSON.stringify({ v: value, r: related }), "EX", this.l2TtlSec);
            for (const r of related) { p.sadd(this._i(r), key); p.expire(this._i(r), this.l2TtlSec * 2); }
            await p.exec();
        } catch { /* best effort */ }
    }

    async invalidate(id) {
        id = String(id);
        const keys = new Set();
        for (const [k, e] of this.l1.map) if (e.related.includes(id)) keys.add(k);
        this._dropLocal([id]);
        if (this.redis) {
            try {
                (await this.redis.smembers(this._i(id))).forEach((k) => keys.add(k));
                if (keys.size) await this.redis.del(...[...keys].map((k) => this._k(k)));
                await this.redis.del(this._i(id));
                await this.redis.publish(this.channel, JSON.stringify([id]));
            } catch { /* best effort */ }
        }
        return keys.size;
    }

    async flush() {
        this.l1.clear();
        if (!this.redis) return;
        try {
            const stream = this.redis.scanStream({ match: `${this.prefix}*`, count: 200 });
            for await (const keys of stream) if (keys.length) await this.redis.del(...keys);
        } catch { /* best effort */ }
    }

    hitRatios() {
        const { l1, l2, miss } = this.stats, total = l1 + l2 + miss || 1;
        return { l1: l1 / total, l2: l2 / total, overall: (l1 + l2) / total, ...this.stats };
    }
}

module.exports = TwoLayerCache;
