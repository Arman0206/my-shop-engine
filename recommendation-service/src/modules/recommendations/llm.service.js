const { CircuitBreaker } = require("../../utils/circuitBreaker");
const { breakerState, breakerRejected } = require("../../metrics");

let ai = null;
const getAi = () => {
    if (!process.env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY not set");
    if (!ai) { const { GoogleGenAI } = require("@google/genai"); ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY }); }
    return ai;
};

// GEMINI_MODELS="a,b,c" overrides the order. Each attempt is capped (GEMINI_TIMEOUT_MS) and the
// whole chain has a deadline (GEMINI_TOTAL_MS), so an overloaded model cannot stall a request for minutes.
const MODELS = (process.env.GEMINI_MODELS || "gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-2.5-flash-lite,gemini-2.5-flash").split(",").map((m) => m.trim()).filter(Boolean);
const PER_CALL_MS = parseInt(process.env.GEMINI_TIMEOUT_MS, 10) || 10000;
const TOTAL_MS = parseInt(process.env.GEMINI_TOTAL_MS, 10) || 20000;

const withTimeout = (promise, ms) => {
    let timer;
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms); });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
};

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
    const deadline = Date.now() + TOTAL_MS;
    for (const model of MODELS) {
        const left = deadline - Date.now();
        if (left <= 0) break;
        try {
            const response = await withTimeout(getAi().models.generateContent({ model, contents: prompt }), Math.min(PER_CALL_MS, left));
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
