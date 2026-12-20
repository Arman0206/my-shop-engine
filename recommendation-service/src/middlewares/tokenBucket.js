const { getRedis } = require("../cache/redis");
const { rateDecisions } = require("../metrics");

// Atomic refill+take in Redis. Uses Redis TIME so instances with skewed clocks agree.
const LUA = `
local t = redis.call('TIME'); local now = t[1]*1000 + math.floor(t[2]/1000)
local cap = tonumber(ARGV[1]); local rate = tonumber(ARGV[2])
local d = redis.call('HMGET', KEYS[1], 'tokens', 'ts')
local tokens = tonumber(d[1]); local ts = tonumber(d[2])
if tokens == nil then tokens = cap; ts = now end
tokens = math.min(cap, tokens + (now - ts) * rate / 1000)
local ok = 0
if tokens >= 1 then tokens = tokens - 1; ok = 1 end
redis.call('HSET', KEYS[1], 'tokens', tostring(tokens), 'ts', now)
redis.call('PEXPIRE', KEYS[1], math.ceil(cap / rate * 1000) * 2)
return {ok, tostring(tokens)}`;

class MemoryBucket {
    constructor(capacity, refillPerSec, now = Date.now) { Object.assign(this, { capacity, refillPerSec, now }); this.map = new Map(); }
    take(key) {
        const now = this.now();
        const b = this.map.get(key) || { tokens: this.capacity, ts: now };
        b.tokens = Math.min(this.capacity, b.tokens + ((now - b.ts) * this.refillPerSec) / 1000);
        b.ts = now;
        const ok = b.tokens >= 1;
        if (ok) b.tokens -= 1;
        this.map.set(key, b);
        if (this.map.size > 10000) for (const [k, v] of this.map) if (now - v.ts > 60000) this.map.delete(k);
        return { ok, tokens: b.tokens };
    }
}

const createRateLimiter = ({ capacity, refillPerSec, keyFn, redis = getRedis(), now = Date.now }) => {
    const memory = new MemoryBucket(capacity, refillPerSec, now);
    if (redis && !redis.tokenBucket) redis.defineCommand("tokenBucket", { numberOfKeys: 1, lua: LUA });
    const stats = { allowed: 0, rejected: 0, redis: 0, memory: 0 };

    const check = async (key) => {
        if (redis) {
            try {
                const [ok, tokens] = await redis.tokenBucket(`rl:${key}`, capacity, refillPerSec);
                stats.redis++;
                return { ok: ok === 1, tokens: Number(tokens), backend: "redis" };
            } catch { /* Redis unavailable: per-instance fallback */ }
        }
        stats.memory++;
        return { ...memory.take(key), backend: "memory" };
    };

    const middleware = async (req, res, next) => {
        const r = await check(keyFn(req));
        stats[r.ok ? "allowed" : "rejected"]++;
        rateDecisions.inc({ decision: r.ok ? "allowed" : "rejected", backend: r.backend });
        res.set("X-RateLimit-Limit", String(capacity)).set("X-RateLimit-Remaining", String(Math.floor(r.tokens)));
        if (r.ok) return next();
        res.set("Retry-After", String(Math.ceil(1 / refillPerSec)));
        res.status(429).json({ message: "Too many requests, please slow down" });
    };
    middleware.check = check;
    middleware.stats = stats;
    return middleware;
};

module.exports = { createRateLimiter, MemoryBucket, LUA };
