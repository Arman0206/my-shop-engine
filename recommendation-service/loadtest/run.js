// Cold vs warm latency + throughput with autocannon.
//   JWT_SECRET=... INTERNAL_API_KEY=... TARGET=http://localhost:5002 PRODUCT_IDS=id1,id2,... npm run loadtest
// Start the service with RECOMMENDATION_RATE_LIMIT=100000 so the limiter does not throttle the test.
const autocannon = require("autocannon");
const jwt = require("jsonwebtoken");
const { TARGET = "http://localhost:5002", PRODUCT_IDS = "", JWT_SECRET, INTERNAL_API_KEY } = process.env;
const ids = PRODUCT_IDS.split(",").filter(Boolean);
if (!ids.length || !JWT_SECRET) { console.error("Set PRODUCT_IDS and JWT_SECRET"); process.exit(1); }
const token = jwt.sign({ sub: "loadtest", role: "user" }, JWT_SECRET, { algorithm: "HS256" });
const headers = { authorization: `Bearer ${token}` };
const requests = ids.map((id) => ({ method: "GET", path: `/api/recommendations/${id}`, headers }));

const run = (title, opts) => new Promise((resolve) => autocannon({ url: TARGET, requests, ...opts }, (err, r) => {
    if (err) throw err;
    console.log(`${title.padEnd(5)} p50=${r.latency.p50}ms p95=${r.latency.p97_5 ?? r.latency.p99}ms(p97.5) p99=${r.latency.p99}ms  req/s=${r.requests.average}  non2xx=${r.non2xx}`);
    resolve(r);
}));

(async () => {
    if (INTERNAL_API_KEY) await fetch(`${TARGET}/internal/flush`, { method: "POST", headers: { "x-internal-key": INTERNAL_API_KEY } });
    await run("cold", { connections: 1, amount: ids.length });           // one request per product, empty cache
    await run("warm", { connections: 20, duration: 10 });                // everything cached
})();
