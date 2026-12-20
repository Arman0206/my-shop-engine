// Offline retrieval eval on a labelled set of complement pairs. `--gate` exits 1 if thresholds fail.
const fs = require("fs");
const path = require("path");
const { load, evaluate, read } = require("./lib");
const { DEFAULT_WEIGHTS } = require("../src/config/weights");

(async () => {
    const data = await load(), K = 5;
    const rows = {
        "popularity-only": evaluate(data, { mode: "popularity" }),
        "dense (MiniLM)": evaluate(data, { mode: "dense" }),
        "bm25": evaluate(data, { mode: "bm25" }),
        "hybrid (RRF)": evaluate(data, { mode: "hybrid" }),
        "hybrid + score (40/20/10/30)": evaluate(data, { mode: "hybrid", weights: DEFAULT_WEIGHTS }),
    };
    console.log(`queries=${data.queries.length} products=${data.idx.items.length} k=${K}`);
    console.log("method".padEnd(32) + `recall@${K}`.padEnd(11) + `nDCG@${K}`);
    for (const [n, r] of Object.entries(rows)) console.log(n.padEnd(32) + r.recall.toFixed(3).padEnd(11) + r.ndcg.toFixed(3));
    fs.writeFileSync(path.join(__dirname, "report.json"), JSON.stringify({ k: K, rows }, null, 2));

    if (process.argv.includes("--gate")) {
        const t = read("thresholds.json"), h = rows["hybrid (RRF)"].ndcg, p = rows["popularity-only"].ndcg;
        const fails = [];
        if (h < t.minHybridNdcg) fails.push(`hybrid nDCG ${h.toFixed(3)} < ${t.minHybridNdcg}`);
        if (h - p < t.minLiftOverPopularity) fails.push(`hybrid lift over popularity ${(h - p).toFixed(3)} < ${t.minLiftOverPopularity}`);
        if (fails.length) { console.error("EVAL GATE FAILED:\n- " + fails.join("\n- ")); process.exit(1); }
        console.log("EVAL GATE PASSED");
    }
})();
