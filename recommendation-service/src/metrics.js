const client = require("prom-client");

const register = new client.Registry();
client.collectDefaultMetrics({ register });
const B = [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
const reg = { registers: [register] };

const stageSeconds = new client.Histogram({ name: "rec_stage_seconds", help: "Pipeline stage latency", labelNames: ["stage"], buckets: B, ...reg });
const httpSeconds = new client.Histogram({ name: "http_request_duration_seconds", help: "HTTP latency", labelNames: ["method", "route", "status"], buckets: B, ...reg });
const cacheRequests = new client.Counter({ name: "rec_cache_requests_total", help: "Result cache lookups by layer", labelNames: ["layer"], ...reg });
const rateDecisions = new client.Counter({ name: "rate_limit_decisions_total", help: "Rate limiter decisions", labelNames: ["decision", "backend"], ...reg });
const breakerState = new client.Gauge({ name: "circuit_breaker_state", help: "0 closed, 1 half-open, 2 open", labelNames: ["name"], ...reg });
const breakerRejected = new client.Counter({ name: "circuit_breaker_rejected_total", help: "Calls failed fast", labelNames: ["name"], ...reg });

const time = async (stage, fn) => {
    const end = stageSeconds.startTimer({ stage });
    try { return await fn(); } finally { end(); }
};

const httpMiddleware = (req, res, next) => {
    const end = httpSeconds.startTimer();
    res.on("finish", () => end({ method: req.method, route: (req.baseUrl || "") + (req.route?.path || "unmatched"), status: res.statusCode }));
    next();
};

module.exports = { register, time, httpMiddleware, cacheRequests, rateDecisions, breakerState, breakerRejected };
