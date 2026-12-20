// Burst test: 200 instant requests from one user against a 30-token bucket (memory backend, or Redis if REDIS_URL set).
const { createRateLimiter } = require("../src/middlewares/tokenBucket");
(async () => {
    const lim = createRateLimiter({ capacity: 30, refillPerSec: 0.5, keyFn: () => "u" });
    let allowed = 0, rejected = 0, backend = "";
    for (let i = 0; i < 200; i++) { const r = await lim.check("burst-user"); r.ok ? allowed++ : rejected++; backend = r.backend; }
    console.log(`backend=${backend} burst=200 capacity=30 -> allowed=${allowed} rejected=${rejected}`);
    process.exit(0);
})();
