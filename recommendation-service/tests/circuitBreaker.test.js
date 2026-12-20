const test = require("node:test");
const assert = require("node:assert");
const { CircuitBreaker, CircuitOpenError } = require("../src/utils/circuitBreaker");

const boom = () => Promise.reject(new Error("down"));
const mk = (o = {}) => { let t = 0; const b = new CircuitBreaker({ name: "x", failureThreshold: 3, resetMs: 1000, now: () => t, ...o }); return { b, tick: (ms) => { t += ms; } }; };

test("opens after threshold and then fails fast without calling fn", async () => {
    const { b } = mk();
    for (let i = 0; i < 3; i++) await assert.rejects(b.exec(boom), /down/);
    let called = false;
    await assert.rejects(b.exec(async () => { called = true; }), CircuitOpenError);
    assert.equal(called, false);
    assert.equal(b.state, "open");
});

test("half-open probe closes on success, reopens on failure", async () => {
    const { b, tick } = mk();
    for (let i = 0; i < 3; i++) await b.exec(boom).catch(() => {});
    tick(1001);
    await b.exec(async () => 1);
    assert.equal(b.state, "closed");
    for (let i = 0; i < 3; i++) await b.exec(boom).catch(() => {});
    tick(1001);
    await b.exec(boom).catch(() => {});
    assert.equal(b.state, "open");
});

test("only one probe is allowed while half-open", async () => {
    const { b, tick } = mk();
    for (let i = 0; i < 3; i++) await b.exec(boom).catch(() => {});
    tick(1001);
    let release; const slow = b.exec(() => new Promise((r) => { release = r; }));
    await assert.rejects(b.exec(async () => 1), CircuitOpenError);
    release(); await slow;
});

test("errors that isFailure rejects (e.g. 404) do not trip the breaker", async () => {
    const { b } = mk({ isFailure: () => false });
    for (let i = 0; i < 10; i++) await b.exec(boom).catch(() => {});
    assert.equal(b.state, "closed");
});
