const test = require("node:test");
const assert = require("node:assert");
const { scoreProduct } = require("../src/modules/recommendations/scoring.service");
const { personalize, boostFor } = require("../src/modules/recommendations/personalization.service");
const { loadVariants } = require("../src/config/weights");

const sel = { price: 1000 };
test("default weights reproduce the original 40/20/10/30 formula", () => {
    assert.equal(scoreProduct(sel, { rating: 5, price: 1500, views: 2000 }, { similarity: 0.5 }), 20 + 20 + 10 + 30);
    assert.equal(scoreProduct(sel, { rating: 0, price: 9000, views: 0 }, { similarity: 1 }), 40);
});

test("custom weights change the score", () => {
    const w = { similarity: 100, rating: 0, price: 0, views: 0 };
    assert.equal(scoreProduct(sel, { rating: 5, price: 1, views: 9999 }, { similarity: 0.25, weights: w }), 25);
});

test("personalization boosts affinity categories and is a no-op without history", () => {
    const items = [{ _id: "a", category: "Toys", brand: "x", score: 50 }, { _id: "b", category: "Electronics", brand: "Dell", score: 48 }];
    assert.deepEqual(personalize(items, null, 5).map((i) => i._id), ["a", "b"]);
    const aff = { categories: { Electronics: 4 }, brands: { Dell: 2 } };
    assert.equal(boostFor(items[1], aff, 10), 10);
    assert.deepEqual(personalize(items, aff, 5).map((i) => i._id), ["b", "a"]);
});

test("SCORING_VARIANTS is validated", () => {
    assert.throws(() => loadVariants('{"b":{"similarity":1}}'), /must be a number/);
    assert.ok(loadVariants('{"b":{"similarity":1,"rating":1,"price":1,"views":1}}').b);
});
