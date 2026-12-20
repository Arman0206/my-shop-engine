// Optional Redis. No REDIS_URL -> null, and every caller falls back to in-process behaviour.
let client;
const getRedis = () => {
    if (!process.env.REDIS_URL) return null;
    if (!client) {
        const Redis = require("ioredis");
        client = new Redis(process.env.REDIS_URL, {
            enableOfflineQueue: false, // fail fast while disconnected instead of queueing
            maxRetriesPerRequest: 1,
            commandTimeout: 300,
            retryStrategy: (n) => Math.min(n * 200, 5000),
        });
        client.on("error", () => {});
    }
    return client;
};
module.exports = { getRedis };
