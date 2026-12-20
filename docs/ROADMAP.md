# Production hardening: what was added and how to run it

Run everything: `cp .env.example .env` (fill secrets) then `docker compose up --build`.
Two-instance mode (sharded embedding cache): `docker compose --profile cluster up --build`.

| # | Feature | Where | Key env | Verify |
|---|---------|-------|---------|--------|
| 1 | Tests, CI, compose | `.github/workflows/ci.yml`, `docker-compose.yml`, `*/tests` | `TEST_REDIS_URL` (CI) | `npm test` in each service |
| 2 | L1 + Redis L2 result cache, invalidation by product id | `cache/twoLayerCache.js` | `REDIS_URL`, `RECOMMENDATION_CACHE_TTL_MS` | `rec_cache_requests_total{layer}` on `/metrics`; `npm run loadtest` |
| 3 | Redis token-bucket limiter, memory fallback | `middlewares/tokenBucket.js` | `RECOMMENDATION_RATE_LIMIT` | `npm run bench:ratelimit` |
| 4 | Circuit breakers (core-service, Gemini) | `utils/circuitBreaker.js` | `CORE_BREAKER_*`, `GEMINI_BREAKER_*`, `CORE_TIMEOUT_MS` | `npm run bench:failfast` |
| 5 | Hybrid retrieval (BM25 + MiniLM, RRF) | `retrieval/` | `RETRIEVAL_MODE`, `RETRIEVAL_K` | `npm run eval` |
| 6 | Consistent-hash sharded embedding cache | `utils/hashRing.js`, `embedding.service.js` | `CACHE_NODES`, `SELF_URL`, `INTERNAL_API_KEY` | `npm run bench:ring` |
| 7 | `/metrics`, per-stage latency, load test | `metrics.js`, `loadtest/run.js` | `METRICS_TOKEN` | `npm run loadtest` |
| 8 | Eval harness + CI gate, impression/click/add-to-cart logging | `eval/`, `core-service/src/modules/events` | `eval/thresholds.json` | `npm run eval:gate`; `GET /events/stats` (admin) |

## One-time steps
1. Backfill embeddings (writes go through core-service, admin only):
   `CORE_SERVICE_URL=... ADMIN_TOKEN=<admin jwt> npm run backfill` in `recommendation-service`.
2. Set the same `INTERNAL_API_KEY` (16+ chars) on both services so core can invalidate caches.
3. Replace `eval/data/*.json` with your real catalog export and hand-labelled complement pairs, run `npm run eval`, then set `eval/thresholds.json` just below your measured hybrid nDCG.

## Measured here (dev container, no Mongo/Redis/MiniLM)
- Fail-fast (core hung, 500 ms timeout x 3 attempts): 1727 ms per request -> 0 ms after the circuit opens.
- Rate limiter burst of 200 vs capacity 30: 30 allowed, 170 rejected.
- Adding a 5th node to 4: modulo hashing remaps 79.7% of keys, consistent hashing with 150 virtual nodes 19.8% (ideal 20%).
Numbers needing your environment: L1/L2 hit ratio and p50/p95 cold vs warm (`npm run loadtest`), recall@k / nDCG@k on real labels (`npm run eval`), and CTR per variant (`GET /events/stats`).

## A/B testing weights
`SCORING_VARIANTS='{"control":{"similarity":40,"rating":20,"price":10,"views":30},"b":{"similarity":55,"rating":20,"price":5,"views":20}}'`
Users are bucketed by a hash of their id. Compare `ctr` per variant from `GET /events/stats`.

## Choosing Gemini models
Model availability differs per API key. List what yours can use:
`GET https://generativelanguage.googleapis.com/v1beta/models?key=<key>` (filter for `generateContent`).
Set the order with `GEMINI_MODELS` (comma separated), plus `GEMINI_TIMEOUT_MS` (per attempt, default 10000) and `GEMINI_TOTAL_MS` (whole chain, default 20000). Lite models were fastest for this short JSON task: cold misses of 1.9-5 s with `gemini-3.5-flash-lite`, versus 10 s+ timeouts on the larger "thinking" flash models.
