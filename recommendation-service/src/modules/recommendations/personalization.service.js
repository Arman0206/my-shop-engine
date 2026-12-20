const POINTS = parseFloat(process.env.PERSONALIZATION_POINTS) || 10; // max extra score points

// affinity: { categories: { Electronics: 7 }, brands: { Dell: 3 } } from core-service (/events/me/affinity)
const boostFor = (item, aff, points = POINTS) => {
    if (!aff) return 0;
    const maxC = Math.max(1, ...Object.values(aff.categories || {}));
    const maxB = Math.max(1, ...Object.values(aff.brands || {}));
    const c = (aff.categories?.[item.category] || 0) / maxC;
    const b = (aff.brands?.[item.brand] || 0) / maxB;
    return Number((points * (0.6 * c + 0.4 * b)).toFixed(2));
};

// Re-ranks the shared (cached) candidate list for one user. Cheap: no I/O, no LLM.
const personalize = (items, aff, n = 5, points = POINTS) =>
    items
        .map((i) => { const personalBoost = boostFor(i, aff, points); return { ...i, personalBoost, score: Number((i.score + personalBoost).toFixed(2)) }; })
        .sort((a, b) => b.score - a.score)
        .slice(0, n);

module.exports = { personalize, boostFor };
