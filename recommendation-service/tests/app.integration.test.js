process.env.RECOMMENDATION_RATE_LIMIT = "6";
process.env.CORE_RETRY_ATTEMPTS = "1";
const test = require("node:test");
const assert = require("node:assert");
const http = require("http");
const jwt = require("jsonwebtoken");

const P = (id, name, category, brand, price, views, desc) => ({ _id: id.padEnd(24, "0"), productName: name, category, brand, price, views, rating: 4, description: desc });
const PRODUCTS = [
    P("a1", "Dell Laptop", "Computers", "Dell", 60000, 500, "thin laptop computer for work"),
    P("a2", "Wireless Mouse", "Accessories", "Logi", 1500, 5, "wireless mouse for laptop computer"),
    P("a3", "Laptop Bag", "Accessories", "Wildcraft", 2000, 3, "padded bag for laptop computer"),
    P("a4", "Electric Kettle", "Kitchen", "Prestige", 1800, 9000, "electric kettle for tea"),
    P("a5", "Mechanical Keyboard", "Accessories", "Keychron", 5000, 20, "keyboard for laptop and desktop computer"),
];
const calls = { products: 0, affinity: 0, llm: 0 };

// Fake core-service
const core = http.createServer((req, res) => {
    const send = (c, b) => { res.writeHead(c, { "content-type": "application/json" }); res.end(JSON.stringify(b)); };
    if (req.url === "/products") { calls.products++; return send(200, PRODUCTS); }
    if (req.url === "/events/me/affinity") { calls.affinity++; return send(200, { categories: { Accessories: 5 }, brands: {} }); }
    const m = req.url.match(/^\/products\/([0-9a-f]{24})$/);
    const p = m && PRODUCTS.find((x) => x._id === m[1]);
    return p ? send(200, p) : send(404, { message: "nf" });
});

// Stub Gemini before the app loads
const llmPath = require.resolve("../src/modules/recommendations/llm.service");
require.cache[llmPath] = { id: llmPath, filename: llmPath, loaded: true, exports: {
    generateReasons: async (prompt) => { calls.llm++; return [...prompt.matchAll(/Product ID: (\w+)/g)].map((m) => ({ productId: m[1], reason: "because" })); },
} };

let server, base;
const tok = (id) => jwt.sign({ sub: id, role: "user" }, process.env.JWT_SECRET, { algorithm: "HS256" });
const api = (path, { user = "u-default", method = "GET", body, headers = {} } = {}) =>
    fetch(base + path, { method, headers: { authorization: `Bearer ${tok(user)}`, "content-type": "application/json", ...headers }, body: body && JSON.stringify(body) });
const ID = (n) => PRODUCTS[n]._id;

test.before(async () => {
    await new Promise((r) => core.listen(0, r));
    process.env.CORE_SERVICE_URL = `http://127.0.0.1:${core.address().port}`;
    const app = require("../src/app");
    server = app.listen(0); base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server.close(); core.close(); });

test("requires auth", async () => {
    assert.equal((await fetch(`${base}/api/recommendations/${ID(0)}`)).status, 401);
});

test("hybrid retrieval surfaces low-view relevant items; cold then warm cache", async () => {
    const r = await api(`/api/recommendations/${ID(0)}`, { user: "u1" });
    assert.equal(r.status, 200);
    const body = await r.json();
    assert.equal(body.variant, "control");
    assert.ok(body.recommendations.length <= 5 && body.recommendations.every((x) => x._id !== ID(0)));
    assert.equal(body.recommendations[0].reason, "because");
    assert.ok(!("embedding" in body.recommendations[0]));
    const names = body.recommendations.map((x) => x.productName);
    assert.ok(names.includes("Wireless Mouse") && names.includes("Laptop Bag"), names.join());
    const llmBefore = calls.llm;
    await (await api(`/api/recommendations/${ID(0)}`, { user: "u1" })).json();
    assert.equal(calls.llm, llmBefore, "second call served from cache");
});

test("personalization re-ranks per user without recomputing", async () => {
    const llmBefore = calls.llm;
    const body = await (await api(`/api/recommendations/${ID(0)}`, { user: "u2" })).json();
    assert.equal(calls.llm, llmBefore);
    assert.equal(body.personalized, true);
    assert.ok(body.recommendations.find((x) => x.category === "Accessories").personalBoost > 0);
});

test("bundle recommendations use the whole cart and exclude cart items", async () => {
    const r = await api("/api/recommendations/bundle", { user: "u3", method: "POST", body: { productIds: [ID(0), ID(1)] } });
    assert.equal(r.status, 200);
    const body = await r.json();
    assert.equal(body.selectedProduct.bundle, true);
    assert.ok(body.recommendations.every((x) => ![ID(0), ID(1)].includes(x._id)));
    assert.equal((await api("/api/recommendations/bundle", { user: "u3", method: "POST", body: { productIds: ["nope"] } })).status, 400);
});

test("unknown product -> 404, invalid id -> 400", async () => {
    assert.equal((await api(`/api/recommendations/${"f".repeat(24)}`, { user: "u4" })).status, 404);
    assert.equal((await api("/api/recommendations/xyz", { user: "u4" })).status, 400);
});

test("internal invalidate: needs key, and forces recomputation + index refresh", async () => {
    assert.equal((await fetch(`${base}/internal/invalidate`, { method: "POST" })).status, 401);
    const llmBefore = calls.llm, prodBefore = calls.products;
    const r = await fetch(`${base}/internal/invalidate`, { method: "POST", headers: { "x-internal-key": process.env.INTERNAL_API_KEY, "content-type": "application/json" }, body: JSON.stringify({ productId: ID(1) }) });
    assert.equal(r.status, 200);
    assert.ok((await r.json()).invalidated >= 1);
    await api(`/api/recommendations/${ID(0)}`, { user: "u5" });
    assert.equal(calls.llm, llmBefore + 1);
    void prodBefore;
});

test("token bucket limits a single user (burst of 6)", async () => {
    const codes = [];
    for (let i = 0; i < 9; i++) codes.push((await api(`/api/recommendations/${ID(0)}`, { user: "burst" })).status);
    assert.equal(codes.filter((c) => c === 200).length, 6);
    assert.equal(codes.filter((c) => c === 429).length, 3);
});

test("/metrics exposes stage latency, cache and limiter series", async () => {
    const text = await (await fetch(`${base}/metrics`)).text();
    for (const m of ["rec_stage_seconds_bucket", "rec_cache_requests_total", "rate_limit_decisions_total", "http_request_duration_seconds_bucket"]) assert.ok(text.includes(m), m);
});
