process.env.CORE_TIMEOUT_MS = "150";
process.env.CORE_RETRY_ATTEMPTS = "3";
process.env.CORE_RETRY_BASE_MS = "10";
process.env.CORE_BREAKER_THRESHOLD = "3";
process.env.CORE_BREAKER_RESET_MS = "60000";
const test = require("node:test");
const assert = require("node:assert");
const http = require("http");

test("a hung core-service: first calls time out, then the circuit opens and calls fail in <50ms with 503", async () => {
    const hung = http.createServer(() => {}); // accepts, never answers
    await new Promise((r) => hung.listen(0, r));
    process.env.CORE_SERVICE_URL = `http://127.0.0.1:${hung.address().port}`;
    const client = require("../src/clients/coreServiceClient");

    const t0 = Date.now();
    await assert.rejects(client.getAllProducts(), (e) => e.statusCode === 502 || e.statusCode === 503);
    const slow = Date.now() - t0;
    assert.equal(client._breaker.state, "open");

    const t1 = Date.now();
    await assert.rejects(client.getAllProducts(), (e) => e.statusCode === 503);
    const fast = Date.now() - t1;
    assert.ok(fast < 50, `fail-fast took ${fast}ms (cold path ${slow}ms)`);
    hung.closeAllConnections(); hung.close();
});
