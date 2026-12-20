const crypto = require("crypto");

const hash32 = (s) => crypto.createHash("md5").update(String(s)).digest().readUInt32BE(0);

// Consistent hash ring with virtual nodes: adding/removing a node remaps ~1/N of keys.
class HashRing {
    constructor(nodes = [], vnodes = 150) {
        this.vnodes = vnodes;
        this.points = []; // sorted [hash, node]
        nodes.forEach((n) => this.add(n));
    }

    add(node) {
        for (let i = 0; i < this.vnodes; i++) this.points.push([hash32(`${node}#${i}`), node]);
        this.points.sort((a, b) => a[0] - b[0]);
    }

    remove(node) {
        this.points = this.points.filter((p) => p[1] !== node);
    }

    get(key) {
        if (!this.points.length) return null;
        const h = hash32(key);
        let lo = 0, hi = this.points.length;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (this.points[mid][0] < h) lo = mid + 1; else hi = mid; }
        return this.points[lo % this.points.length][1];
    }
}

module.exports = { HashRing, hash32 };
