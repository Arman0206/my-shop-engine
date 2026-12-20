// Binary-relevance ranking metrics. `ranked` = ids best-first, `relevant` = Set of ids.
const recallAtK = (ranked, relevant, k) => ranked.slice(0, k).filter((id) => relevant.has(id)).length / (relevant.size || 1);
const ndcgAtK = (ranked, relevant, k) => {
    let dcg = 0;
    ranked.slice(0, k).forEach((id, i) => { if (relevant.has(id)) dcg += 1 / Math.log2(i + 2); });
    let ideal = 0;
    for (let i = 0; i < Math.min(k, relevant.size); i++) ideal += 1 / Math.log2(i + 2);
    return ideal ? dcg / ideal : 0;
};
module.exports = { recallAtK, ndcgAtK };
