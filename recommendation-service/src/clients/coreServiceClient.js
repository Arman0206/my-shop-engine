const axios = require("axios");
const HttpError = require("../utils/httpError");
const { CircuitBreaker } = require("../utils/circuitBreaker");
const { breakerState, breakerRejected } = require("../metrics");

// Fails fast after repeated outages instead of making every request wait ~3 timeouts.
// Only "dependency is down" counts (no response / 5xx); 404/400 mean core answered.
const breaker = new CircuitBreaker({
    name: "core-service",
    failureThreshold: parseInt(process.env.CORE_BREAKER_THRESHOLD, 10) || 5,
    resetMs: parseInt(process.env.CORE_BREAKER_RESET_MS, 10) || 10000,
    isFailure: (e) => !e.response || e.response.status >= 500,
    onState: (s) => breakerState.set({ name: "core-service" }, { closed: 0, "half-open": 1, open: 2 }[s]),
    onReject: () => breakerRejected.inc({ name: "core-service" }),
});
const BREAKER_ENABLED = process.env.CORE_BREAKER_ENABLED !== "false";
const call = (fn) => (BREAKER_ENABLED ? breaker.exec(fn) : fn());

const coreService = axios.create({
    baseURL: process.env.CORE_SERVICE_URL,
    timeout: parseInt(process.env.CORE_TIMEOUT_MS, 10) || 5000,
});

// ---- Retry with exponential backoff + jitter (GET only: idempotent, safe to repeat)
const MAX_ATTEMPTS = parseInt(process.env.CORE_RETRY_ATTEMPTS, 10) || 3; // total tries
const BASE_DELAY_MS = parseInt(process.env.CORE_RETRY_BASE_MS, 10) || 200;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Retry only failures that can plausibly succeed next time: no response at all
// (timeout, connection reset/refused), 429, or 5xx. Never retry 4xx like 404/400.
const isRetryable = (error) => {
    if (error.circuitOpen) return false;
    if (!error.response) return true;
    const { status } = error.response;
    return status === 429 || status >= 500;
};

const getWithRetry = async (url, config) => {
    for (let attempt = 1; ; attempt++) {
        try {
            return await call(() => coreService.get(url, config));
        } catch (error) {
            if (attempt >= MAX_ATTEMPTS || !isRetryable(error)) throw error;
            // 200ms, 400ms, 800ms ... plus up to 100ms jitter to avoid retry stampedes
            const delay = BASE_DELAY_MS * 2 ** (attempt - 1) + Math.random() * 100;
            console.warn(`core-service GET ${url} failed (attempt ${attempt}/${MAX_ATTEMPTS}), retrying in ${Math.round(delay)}ms`);
            await sleep(delay);
        }
    }
};

// Convert an axios failure into an HttpError with the right status:
//   core says 404            -> 404 (the product really doesn't exist)
//   core says 400            -> 400 (bad id etc.)
//   timeout / refused / 5xx  -> 502 (our dependency is down; not our bug, not the caller's)
const toHttpError = (error, notFoundMessage) => {
    if (error.circuitOpen) return new HttpError(503, "core-service is unavailable (circuit open)");
    if (error.response) {
        if (error.response.status === 404) return new HttpError(404, notFoundMessage);
        if (error.response.status === 400) return new HttpError(400, "Invalid request");
    }
    console.error(`core-service call failed: ${error.code || error.response?.status || error.message}`);
    return new HttpError(502, "core-service is unavailable");
};

const getAllProducts = async () => {
    try {
        const response = await getWithRetry("/products");
        return response.data;
    } catch (error) {
        throw toHttpError(error, "Products not found");
    }
};

const getProductById = async (productId) => {
    try {
        // encodeURIComponent: an id can never change which route we hit
        const response = await getWithRetry(`/products/${encodeURIComponent(productId)}`);
        return response.data;
    } catch (error) {
        throw toHttpError(error, "Product not found");
    }
};

// Candidate products for a selected product, filtered/capped by MongoDB in
// core-service. Tunable via env without code changes:
//   CANDIDATE_LIMIT, CANDIDATE_MAX_PRICE_RATIO, CANDIDATE_SAME_CATEGORY
const getCandidates = async (productId) => {
    const params = {};
    if (process.env.CANDIDATE_LIMIT) params.limit = process.env.CANDIDATE_LIMIT;
    params.maxPriceRatio = process.env.CANDIDATE_MAX_PRICE_RATIO || 2;
    if (process.env.CANDIDATE_SAME_CATEGORY === "true") params.sameCategory = true;

    try {
        const response = await getWithRetry(
            `/products/${encodeURIComponent(productId)}/candidates?${new URLSearchParams(params)}`
        );
        return response.data;
    } catch (error) {
        throw toHttpError(error, "Product not found");
    }
};

// Per-user interaction history for personalization. Forwards the caller's own JWT so core
// enforces auth. Any failure just means "no personalization" -- never an error.
const getUserAffinity = async (token) => {
    try {
        const response = await getWithRetry("/events/me/affinity", { headers: { Authorization: `Bearer ${token}` }, timeout: 1500 });
        return response.data;
    } catch {
        return null;
    }
};

module.exports = {
    _breaker: breaker,
    getUserAffinity,
    getAllProducts,
    getCandidates,
    getProductById,
};
