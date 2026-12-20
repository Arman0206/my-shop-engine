// How long does a request wait when core-service hangs? Breaker off vs on.
const http = require("http");
process.env.CORE_TIMEOUT_MS ||= "500"; // production default is 5000
process.env.CORE_RETRY_ATTEMPTS ||= "3";
process.env.CORE_RETRY_BASE_MS ||= "50";
process.env.CORE_BREAKER_THRESHOLD ||= "3";
const N = parseInt(process.env.BENCH_CALLS, 10) || 6;

const run = async (enabled) => {
    process.env.CORE_BREAKER_ENABLED = String(enabled);
    delete require.cache[require.resolve("../src/clients/coreServiceClient")];
    const client = require("../src/clients/coreServiceClient");
    const times = [];
    for (let i = 0; i < N; i++) { const t = Date.now(); await client.getAllProducts().catch(() => {}); times.push(Date.now() - t); }
    return times;
};

(async () => {
    const hung = http.createServer(() => {});
    await new Promise((r) => hung.listen(0, r));
    process.env.CORE_SERVICE_URL = `http://127.0.0.1:${hung.address().port}`;
    const off = await run(false), on = await run(true);
    console.log(`core timeout=${process.env.CORE_TIMEOUT_MS}ms x ${process.env.CORE_RETRY_ATTEMPTS} attempts, ${N} sequential requests`);
    console.log("breaker OFF per-request ms:", off.join(", "));
    console.log("breaker ON  per-request ms:", on.join(", "));
    console.log(`steady-state request: ${Math.round(off.at(-1))}ms -> ${on.at(-1)}ms`);
    hung.closeAllConnections(); hung.close(); process.exit(0);
})();
