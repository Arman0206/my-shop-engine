const { CircuitBreaker } = require("../../utils/circuitBreaker");
const { breakerState, breakerRejected } = require("../../metrics");

let ai = null;
const getAi = () => {
    if (!process.env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY not set");
    if (!ai) { const { GoogleGenAI } = require("@google/genai"); ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY }); }
    return ai;
};

const MODELS = ["gemini-3.6-flash", "gemini-3.5-flash", "gemini-2.0-flash", "gemini-2.0-flash-lite"];

// When Gemini is down or out of quota, stop paying for 4 failed model attempts per request:
// open the circuit and serve the generic fallback reason immediately.
const breaker = new CircuitBreaker({
    name: "gemini",
    failureThreshold: parseInt(process.env.GEMINI_BREAKER_THRESHOLD, 10) || 3,
    resetMs: parseInt(process.env.GEMINI_BREAKER_RESET_MS, 10) || 30000,
    onState: (s) => breakerState.set({ name: "gemini" }, { closed: 0, "half-open": 1, open: 2 }[s]),
    onReject: () => breakerRejected.inc({ name: "gemini" }),
});

const tryModels = async (prompt) => {
    for (const model of MODELS) {
        try {
            const response = await getAi().models.generateContent({ model, contents: prompt });
            const text = response.text.trim().replace(/```json/gi, "").replace(/```/g, "").trim();
            return JSON.parse(text);
        } catch (error) {
            console.log(`${model} failed: ${error.status || error.message}`);
        }
    }
    throw new Error("all Gemini models failed");
};

const generateReasons = async (prompt) => {
    try {
        return await breaker.exec(() => tryModels(prompt));
    } catch {
        return []; // caller falls back to the generic reason and does not cache the result
    }
};

module.exports = { generateReasons, _breaker: breaker };
