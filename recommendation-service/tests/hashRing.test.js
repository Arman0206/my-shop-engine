const test = require("node:test");
const assert = require("node:assert");
const { HashRing } = require("../src/utils/hashRing");
const { hash32 } = require("../src/utils/hashRing");

const keys = Array.from({ length: 10000 }, (_, i) => `product text ${i}`);
const nodes4 = ["a", "b", "c", "d"];

test("adding a node remaps ~1/N of keys, far fewer than modulo hashing", () => {
    const ring = new HashRing(nodes4, 150);
    const before = keys.map((k) => ring.get(k));
    ring.add("e");
    const ringRemap = keys.filter((k, i) => ring.get(k) !== before[i]).length / keys.length;
    const modRemap = keys.filter((k) => hash32(k) % 4 !== hash32(k) % 5).length / keys.length;
    assert.ok(ringRemap < 0.3, `ring remap ${ringRemap}`);
    assert.ok(modRemap > 0.7, `modulo remap ${modRemap}`);
});

test("keys spread reasonably evenly with virtual nodes", () => {
    const ring = new HashRing(nodes4, 150), c = {};
    keys.forEach((k) => { const n = ring.get(k); c[n] = (c[n] || 0) + 1; });
    Object.values(c).forEach((n) => assert.ok(n > 1500 && n < 3500, JSON.stringify(c)));
});

test("removing a node only moves that node's keys", () => {
    const ring = new HashRing(nodes4);
    const before = keys.map((k) => ring.get(k));
    ring.remove("d");
    keys.forEach((k, i) => { if (before[i] !== "d") assert.equal(ring.get(k), before[i]); });
});
