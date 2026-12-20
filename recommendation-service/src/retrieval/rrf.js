// Reciprocal Rank Fusion: score(id) = sum over rankings of 1 / (k + rank).
const rrf = (rankings, k = 60) => {
    const s = new Map();
    for (const list of rankings) list.forEach((id, i) => s.set(id, (s.get(id) || 0) + 1 / (k + i + 1)));
    return [...s].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([id, score]) => ({ id, score }));
};
module.exports = { rrf };
