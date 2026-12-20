const DEFAULT_WEIGHTS = { similarity: 40, rating: 20, price: 10, views: 30 };
const KEYS = Object.keys(DEFAULT_WEIGHTS);

// SCORING_VARIANTS='{"control":{"similarity":40,"rating":20,"price":10,"views":30},"b":{"similarity":55,"rating":20,"price":5,"views":20}}'
const loadVariants = (raw = process.env.SCORING_VARIANTS) => {
    if (!raw) return { control: DEFAULT_WEIGHTS };
    const v = JSON.parse(raw);
    for (const [name, w] of Object.entries(v)) {
        for (const k of KEYS) if (typeof w[k] !== "number" || w[k] < 0) throw new Error(`SCORING_VARIANTS.${name}.${k} must be a number >= 0`);
    }
    if (!Object.keys(v).length) throw new Error("SCORING_VARIANTS is empty");
    return v;
};

module.exports = { DEFAULT_WEIGHTS, loadVariants };
