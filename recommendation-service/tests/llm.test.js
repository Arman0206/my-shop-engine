process.env.GEMINI_API_KEY = "fake";
process.env.GEMINI_MODELS = "slow-model,ok-model";
process.env.GEMINI_TIMEOUT_MS = "100";
process.env.GEMINI_TOTAL_MS = "1000";
const test = require("node:test");
const assert = require("node:assert");

// Stub the SDK: the first model hangs, the second answers.
const sdk = require.resolve("@google/genai");
require.cache[sdk] = { id: sdk, filename: sdk, loaded: true, exports: { GoogleGenAI: class {
    constructor() { this.models = { generateContent: ({ model }) => model === "slow-model" ? new Promise(() => {}) : Promise.resolve({ text: '[{"productId":"p1","reason":"ok"}]' }) }; }
} } };
const { generateReasons } = require("../src/modules/recommendations/llm.service");

test("a hung model is abandoned after the per-call timeout and the next model answers", async () => {
    const t = Date.now();
    const out = await generateReasons("prompt");
    assert.deepEqual(out, [{ productId: "p1", reason: "ok" }]);
    assert.ok(Date.now() - t < 800, `took ${Date.now() - t}ms`);
});
