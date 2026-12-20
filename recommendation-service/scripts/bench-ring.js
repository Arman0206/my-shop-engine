// Key remapping when a 5th node joins a 4-node cache: consistent hashing vs hash % N.
const { HashRing, hash32 } = require("../src/utils/hashRing");
const keys = Array.from({ length: 50000 }, (_, i) => `product text ${i}`);
const nodes = ["n1", "n2", "n3", "n4"];
const modMoved = keys.filter((k) => hash32(k) % 4 !== hash32(k) % 5).length / keys.length;
console.log("modulo (4 -> 5 nodes):          " + (modMoved * 100).toFixed(1) + "% keys remapped");
for (const v of [1, 10, 150]) {
    const ring = new HashRing(nodes, v), before = keys.map((k) => ring.get(k));
    ring.add("n5");
    const moved = keys.filter((k, i) => ring.get(k) !== before[i]).length / keys.length;
    console.log(`consistent ring, ${String(v).padStart(3)} vnodes: ${(moved * 100).toFixed(1)}% keys remapped (ideal 20.0%)`);
}
