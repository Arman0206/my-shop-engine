const STOP = new Set("a an and the of for with to in on is are by or at from".split(" "));
const tokenize = (s) => String(s).toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 1 && !STOP.has(t));

class BM25 {
    constructor(texts, { k1 = 1.5, b = 0.75 } = {}) {
        this.k1 = k1; this.b = b;
        this.docs = texts.map((t) => { const tf = new Map(); const toks = tokenize(t); toks.forEach((w) => tf.set(w, (tf.get(w) || 0) + 1)); return { tf, len: toks.length }; });
        this.avg = this.docs.reduce((s, d) => s + d.len, 0) / (this.docs.length || 1) || 1;
        this.df = new Map();
        this.docs.forEach((d) => d.tf.forEach((_, w) => this.df.set(w, (this.df.get(w) || 0) + 1)));
    }

    // Scores aligned with the constructor's text order.
    scores(query) {
        const N = this.docs.length, q = [...new Set(tokenize(query))];
        return this.docs.map((d) => {
            let s = 0;
            for (const w of q) {
                const f = d.tf.get(w); if (!f) continue;
                const n = this.df.get(w), idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
                s += idf * ((f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + (this.b * d.len) / this.avg)));
            }
            return s;
        });
    }
}

module.exports = { BM25, tokenize };
