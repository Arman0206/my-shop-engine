# Smart Cart Optimization Engine

![CI](https://github.com/Arman0206/my-shop-engine/actions/workflows/ci.yml/badge.svg)

**Keywords:** e-commerce, recommendation systems, semantic embeddings, transformer models, cosine similarity, hybrid scoring, large language models, microservices, MongoDB, retrieve-then-explain pipelines.

---

## Abstract

Online retail platforms increasingly rely on **cross-sell recommendation** to raise average order value, but naive similarity-only engines surface suggestions that are semantically related yet commercially irrelevant, while manually curated rule sets do not scale across large catalogs. This repository implements an **end-to-end microservices pipeline** that

1. Represents each product as a dense vector via a locally-run **sentence-transformer** (`Xenova/all-MiniLM-L6-v2`, ONNX runtime, no external inference cost), persisted in the product record;
2. Retrieves candidates with **hybrid lexical + dense search** (BM25 and cosine similarity fused by Reciprocal Rank Fusion), so unpopular and new products can surface;
3. Combines **cosine similarity** with three deterministic business signals — rating, price compatibility, and view-based popularity — into a single weighted score per candidate, with weights that are configurable and A/B-testable;
4. Caches a shared top-10 per product, **personalizes** it per user from interaction history into a top-5, and supports **whole-cart** queries;
5. Delegates natural-language justification to a **large language model** (Google Gemini) via a single batched prompt per request, with a prioritized model fallback chain, per-call timeouts and a circuit breaker; and
6. Serves the ranked, explained list through a REST API with a two-layer cache (in-process + Redis), distributed rate limiting and Prometheus metrics, consumed by a React frontend that also logs impressions, clicks and add-to-carts.

The design emphasizes **separation of concerns**: the recommendation pipeline never writes to the shared database, all similarity computation happens in-process without external ML infrastructure, and the LLM is used strictly as a explanation layer over pre-computed, deterministic scores — never as the source of the ranking itself.

---

## 1. Motivation and Problem Statement

E-commerce platforms want customers to purchase more than one item per order, but customers typically leave with only the single product they came for — even when relevant, complementary items exist elsewhere in the catalog (a shopper adding a laptop who would plausibly also want a mouse, a bag, or a keyboard).

Three requirements follow from this gap:

1. **Automatic relevance discovery** — candidate products must be identified from unstructured text (name, category, brand, description) without hand-authored rules for every product pair.
2. **Commercial soundness** — semantic relatedness alone is insufficient; a recommendation must also be affordable relative to the cart, well-rated, and reasonably popular to be worth surfacing.
3. **Interpretability** — a ranked list without justification reads as arbitrary to the shopper; each suggestion needs a short, human-readable reason.

This repository provides a working reference implementation addressing all three requirements as a set of independently deployable services.

---

## 2. System Architecture

### 2.1 Logical Layers

- **Presentation layer.** A React + Vite frontend renders the product catalog, cart, recommendation cards, and an analytics dashboard, calling both backend services directly over HTTP.
- **Core data layer (`core-service`).** An Express + Mongoose API that owns all product, cart and interaction-event data in MongoDB. This is the single source of truth; no other service writes to it.
- **Recommendation layer (`recommendation-service`).** A service that holds no persistent state of its own. It builds a retrieval index from `core-service` data, retrieves candidates with hybrid BM25 + dense search, scores and ranks them, personalizes the shortlist per user, and calls Gemini for reasoning text. Its caches live in process memory and, optionally, Redis.
- **Shared cache layer.** Redis (optional) holds cached results, invalidation messages and rate-limit buckets so that several recommendation instances behave consistently.
- **External inference.** Embedding inference runs locally inside the recommendation service process (ONNX Runtime); only the reasoning step calls an external API (Gemini).

### 2.2 Architecture Diagram

```

```

### 2.3 Design Invariant

> *`recommendation-service` never writes to shared state.* It is a pure read-and-compute service: it reads products from `core-service` over HTTP, computes embeddings and scores entirely in-process, and calls Gemini only for text generation over already-ranked candidates. All persistent writes to products and cart data flow exclusively through `core-service`. The one offline exception is `npm run backfill`, which stores embeddings by calling core-service's admin-only `PUT /products/:id`.

---

## 3. Data Sources

| Entity | Owned by | Role | Storage |
|---|---|---|---|
| Products | `core-service` | Name, category, brand, description, price, rating, views — the substrate for both similarity and business-signal scoring | MongoDB Atlas, `Products` collection |
| Cart | `core-service` | Per-user cart entries referencing product IDs | MongoDB Atlas, `Cart` collection |
| View counts | `core-service` (accumulated), read by `recommendation-service` | Popularity proxy used in the scoring formula | `Products.views` field |

Full field-level schemas are documented in [`docs/DATABASE_SCHEMA.md`](./docs/DATABASE_SCHEMA.md).

---

## 4. Methodology

### 4.1 Embedding Generation

Each product's `productName`, `category`, `brand`, and `description` are concatenated into a single text string (`similarity.service.js: buildProductText`) and passed through `Xenova/all-MiniLM-L6-v2`, loaded once per process (`model.service.js`) and run via `onnxruntime-node`. Mean-pooled, normalized 384-dimensional vectors are persisted in each product's `embedding` field by `npm run backfill` (written through core-service). Products without a stored vector are embedded on demand and cached by input text; with `CACHE_NODES` set, that cache is sharded across instances by consistent hashing (`embedding.service.js`).

### 4.2 Candidate Retrieval

`retrieval/` builds an in-memory index of the whole catalog (refreshed every 5 minutes, or when a product changes). Candidates for a selected product are retrieved by two rankers and fused with Reciprocal Rank Fusion ($k = 60$): dense cosine similarity over the stored embeddings, and BM25 over the product text. Candidates above twice the selected product's price are dropped. Retrieval no longer depends on popularity, so new or rarely viewed products can surface. `RETRIEVAL_MODE` switches between `hybrid`, `dense`, `bm25` and a popularity-only baseline for comparison.

### 4.3 Similarity Scoring

For two products with embeddings $a$ and $b$, cosine similarity is computed as:

$$\text{sim}(a, b) = \frac{a \cdot b}{\lVert a \rVert \, \lVert b \rVert}$$

producing a value in $[0, 1]$ for normalized embeddings.

### 4.4 Hybrid Business Scoring

`scoring.service.js` combines four signals into a single score out of 100 for each candidate product relative to the selected product. The default weights are:

| Signal | Weight | Formula |
|---|---|---|
| Semantic similarity | 40 | $\text{sim}(a,b) \times 40$ |
| Rating | 20 | $(\text{rating} / 5) \times 20$ |
| Price compatibility | 10 | $+10$ if $\lvert \text{price}_a - \text{price}_b \rvert \le 1000$, else $0$ |
| Popularity (views) | 30 | $\min\!\big((\text{views}/1000) \times 30,\ 30\big)$ |

The weights are configuration, not constants: `SCORING_VARIANTS` defines named weight sets, each user is bucketed into one deterministically (hash of the user id), and the variant is returned in the response and logged with every impression, click and add-to-cart so CTR can be compared per variant. The price-compatibility term is a flat bonus rather than a continuous function, keeping the score robust to outlier price differences.

### 4.5 Ranking and Personalization

`ranking.service.js` keeps the top 10 scored candidates per product and variant; this shared list is what the cache stores. Per request, `personalization.service.js` re-ranks it for the caller: each candidate gains up to `PERSONALIZATION_POINTS` (default 10) in proportion to the caller's category (60%) and brand (40%) affinity, computed by core-service from their clicks, add-to-carts and cart rows over the last 90 days. The best 5 are returned. A user with no history, or an unreachable core-service, gets the unmodified ranking.

### 4.6 Reason Generation

`prompt.service.js` constructs a single prompt containing the selected product and the ranked candidates with their scores. `llm.service.js` sends it to Gemini, trying the models in `GEMINI_MODELS` in order (default `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, `gemini-2.5-flash-lite`, `gemini-2.5-flash`), each capped at `GEMINI_TIMEOUT_MS` (10 s) with a `GEMINI_TOTAL_MS` (20 s) deadline, and parses the response as strict JSON. Model availability differs per API key; `docs/ROADMAP.md` shows how to list yours. A circuit breaker stops calling Gemini after repeated failures. If no model answers, each product gets a generic similarity-based reason, and that degraded answer is not cached.

### 4.7 Whole-Cart Recommendations

`POST /api/recommendations/bundle` treats the cart as one query: the vector is the normalized mean of the cart items' embeddings, the text is their concatenation (for BM25), the reference price is their mean price, and the cart items are excluded from the candidates. The rest of the pipeline (scoring, ranking, personalization, reasons, caching) is shared with the single-product path. The Recommendations page uses this endpoint when the cart has more than one item.


---

## 5. Infrastructure

### 5.1 Services

| Service | Runtime | Port | Purpose |
|---|---|---|---|
| `frontend` | React 19, Vite | 5173 | Catalog, cart, recommendations, analytics UI |
| `core-service` | Node.js, Express 5, Mongoose | 5001 | Owns products, cart data and recommendation events |
| `recommendation-service` | Node.js, Express 5, `@xenova/transformers`, `onnxruntime-node`, `@google/genai`, `ioredis`, `prom-client` | 5002 | Hybrid retrieval, scoring, ranking, personalization, LLM reasoning, caching |
| MongoDB Atlas | Managed cloud MongoDB | — | Shared `smartcart` database |
| Redis | Redis 7 (optional) | 6379 | Shared result cache, cache invalidation pub/sub, distributed rate limiting |
| Gemini API | Google-hosted LLM | — | Natural-language reason generation |

### 5.2 Inter-Service Communication

`recommendation-service` communicates with `core-service` exclusively through a dedicated HTTP client (`clients/coreServiceClient.js`, built on Axios, with retries, timeouts and a circuit breaker), exposing `getAllProducts()`, `getProductById(id)` and `getUserAffinity(token)` (which forwards the caller's own JWT). In the other direction core-service notifies `recommendation-service` over `POST /internal/invalidate` when a product changes. The services share no code, no in-memory state and no database connection.

### 5.3 Environment Configuration

Each service reads its configuration from its own `.env` file:

| Service | Required variables |
|---|---|
| `core-service` | `PORT`, `MONGO_URI`, `JWT_SECRET` (>= 32 chars), `CORS_ORIGIN`; optional `RECOMMENDATION_SERVICE_URL` + `INTERNAL_API_KEY` (cache invalidation hook) |
| `recommendation-service` | `PORT`, `MONGO_URI`, `CORE_SERVICE_URL`, `JWT_SECRET` (identical to core-service), `CORS_ORIGIN`; `INTERNAL_API_KEY` (16+ chars, same value as core-service); `GEMINI_API_KEY` (optional: without it answers use a generic reason and are not cached) |
| `recommendation-service` (optional) | `REDIS_URL`, `RECOMMENDATION_CACHE_TTL_MS`, `RECOMMENDATION_RATE_LIMIT`, `RETRIEVAL_MODE` (`hybrid` default, `dense`, `bm25`, `popularity`), `RETRIEVAL_K`, `GEMINI_MODELS`, `GEMINI_TIMEOUT_MS`, `GEMINI_TOTAL_MS`, `SCORING_VARIANTS`, `PERSONALIZATION_POINTS`, `CORE_TIMEOUT_MS`, `CORE_BREAKER_THRESHOLD`, `CORE_BREAKER_RESET_MS`, `CACHE_NODES`, `SELF_URL`, `METRICS_TOKEN` |
| `frontend` | `VITE_CORE_SERVICE_URL`, `VITE_RECOMMENDATION_SERVICE_URL` |

---

### 5.4 Authentication

`core-service` issues HS256 JWTs (`POST /auth/register`, `POST /auth/login`). The frontend sends them as `Authorization: Bearer <token>`; both backends verify them with the shared `JWT_SECRET`. Cart routes act on the authenticated user only, product writes and `/cart/popularity` require the `admin` role (create one with `node scripts/createAdmin.js`), and `recommendation-service` requires a valid token and rate-limits per user. Both services refuse to start without a strong `JWT_SECRET`. Run behind HTTPS in any public deployment.

**Upgrading an existing database:** run `node scripts/dedupeCart.js` (dry run) then `--apply` in `core-service` before deploying, so the new unique `(userId, productId)` cart index can be built. Old carts stored under `guest-user` are not attached to any account.

### 5.5 Caching, Rate Limiting and Resilience

- **Two-layer cache.** Base results (top 10 per product and variant) live in an in-process LRU (L1) over Redis (L2). Entries record the product ids they mention, so `POST /internal/invalidate` (called by core-service on product create, update and delete) removes every cached result that mentions a changed product, and a pub/sub message clears other instances' L1. Without `REDIS_URL` the service runs L1-only. Answers produced without Gemini are not cached.
- **Rate limiting.** A per-user token bucket (atomic Lua script, Redis time) shared by all instances, falling back to an in-process bucket if Redis is unreachable.
- **Circuit breakers.** One for core-service and one for Gemini. After repeated failures calls fail fast (503 for core, generic reason for Gemini) and a single probe tests recovery. Gemini attempts are also capped per model and overall.
- **Sharded embedding cache.** With `CACHE_NODES` and `SELF_URL` set, each text's embedding is owned by one instance chosen with a consistent-hash ring (150 virtual nodes); an unreachable owner falls back to local computation.

### 5.6 Observability

`GET /metrics` exposes `rec_stage_seconds{stage}`, `rec_cache_requests_total{layer}`, `rate_limit_decisions_total`, `circuit_breaker_state`, HTTP latency histograms and default process metrics.

---

## 6. API Contract Summary

Full request and response examples are documented in [`docs/API_CONTRACTS.md`](./docs/API_CONTRACTS.md).

**`core-service` — `http://localhost:5001`**

| Method | Route | Description |
|---|---|---|
| GET | `/health` | Service status check |
| POST | `/products` | Create a product |
| GET | `/products` | List all products |
| GET | `/products/:id` | Get a product by ID |
| PUT | `/products/:id` | Update a product |
| DELETE | `/products/:id` | Delete a product |
| POST | `/cart` | Add an item to a user's cart |
| GET | `/cart?userId=<id>` | Get a user's cart, product details populated |
| GET | `/cart/popularity` | Aggregated cart count per product |
| DELETE | `/cart/:id` | Remove an item from the cart |
| POST | `/events` | Log impression / click / add_to_cart events (batch up to 50, authenticated) |
| GET | `/events/me/affinity` | Caller's category and brand affinity from the last 90 days |
| GET | `/events/stats` | Admin only. Counts and CTR per scoring variant |

**`recommendation-service` — `http://localhost:5002`**

| Method | Route | Description |
|---|---|---|
| GET | `/health` | Service status check |
| GET | `/api/recommendations/:productId` | Selected product plus top-5 explained recommendations, personalized for the caller; returns `variant` and `personalized` |
| POST | `/api/recommendations/bundle` | Body `{ "productIds": [...] }` (1-20). Recommendations against the whole cart |
| GET | `/metrics` | Prometheus metrics (optional `METRICS_TOKEN` bearer) |
| POST | `/internal/embedding`, `/internal/invalidate`, `/internal/flush` | Service-to-service only (`x-internal-key`): embedding shard owner, cache invalidation by product id, cache flush |

---

## 7. Data Model

Full schemas are documented in [`docs/DATABASE_SCHEMA.md`](./docs/DATABASE_SCHEMA.md).

**Products** — `core-service/src/modules/products/product.model.js`

| Field | Type | Notes |
|---|---|---|
| `productName` | String | Required |
| `description` | String | Required |
| `category` | String | Required |
| `brand` | String | Optional |
| `price` | Number | Required |
| `rating` | Number | Default `0` |
| `views` | Number | Default `0`, popularity signal |
| `embedding` | Array of Number | Persisted MiniLM vector (384 floats). Written through core-service by `npm run backfill`; products without one are embedded on demand |

**Cart** — `core-service/src/modules/cart/cart.model.js`

| Field | Type | Notes |
|---|---|---|
| `userId` | String | Required |
| `productId` | ObjectId | Required, references `Product` |
| `quantity` | Number | Default `1` |

**Event** — `core-service/src/modules/events/event.model.js`

| Field | Type | Notes |
|---|---|---|
| `userId` | String | From the authenticated token, never from the request body |
| `type` | String | `impression`, `click` or `add_to_cart` |
| `productId` | ObjectId | The recommended product |
| `sourceProductId` | String | Product(s) the recommendation was computed for |
| `position` | Number | Rank shown to the user |
| `variant` | String | Scoring-weights experiment arm, default `control` |
| `createdAt` | Date | Used for the 90-day affinity window |

---

## 8. Experimental Protocol

```
# 1. Clone and configure
git clone https://github.com/Arman0206/smart-cart-optimization-engine.git
cd smart-cart-optimization-engine

# 2. core-service
cd core-service
npm install
# create .env: PORT=5001, MONGO_URI=<connection string>
npm run dev

# 3. recommendation-service (in a separate terminal)
cd recommendation-service
npm install
# create .env: PORT=5002, MONGO_URI=<connection string>,
#              CORE_SERVICE_URL=http://localhost:5001,
#              GEMINI_API_KEY=<key>
npm run dev

# 4. frontend (in a separate terminal)
cd frontend
npm install
# create .env: VITE_CORE_SERVICE_URL=http://localhost:5001,
#              VITE_RECOMMENDATION_SERVICE_URL=http://localhost:5002
npm run dev

# 5. Open the application
# Frontend:   http://localhost:5173
```

Services must be started in this order — `recommendation-service` depends on `core-service` being reachable, and `frontend` depends on both.

**Alternative: Docker.** `cp .env.example .env`, set `JWT_SECRET` (32+ chars) and `INTERNAL_API_KEY` (16+ chars) and optionally `GEMINI_API_KEY`, then `docker compose up --build`. Add `--profile cluster` to run a second recommendation instance with a consistent-hash-sharded embedding cache. After creating an admin (`node scripts/createAdmin.js` inside core-service) and some products, run `npm run backfill` in `recommendation-service` once to store embeddings.

**Verification commands** (in `recommendation-service` unless noted): `npm test`, `npm run eval`, `npm run eval:gate`, `npm run bench:ring`, `npm run bench:ratelimit`, `npm run bench:failfast`, `npm run loadtest` (start the service with a high `RECOMMENDATION_RATE_LIMIT`); `npm test` in `core-service`. See [`docs/ROADMAP.md`](./docs/ROADMAP.md) for all configuration.

---

## 9. Repository Layout

```
smart-cart-optimization-engine/
├── .github/workflows/ci.yml             Tests, eval gate, frontend build, docker build
├── docker-compose.yml, .env.example     Mongo + Redis + both services (+ `cluster` profile)
├── core-service/
│   ├── Dockerfile
│   ├── src/
│   │   ├── server.js, app.js, config/db.js
│   │   ├── middlewares/                 auth, errorHandler
│   │   ├── utils/notifyRecommendations.js   Cache-invalidation hook
│   │   └── modules/
│   │       ├── auth/                    Users, register/login, JWT
│   │       ├── products/                Product model, service, controller, routes
│   │       ├── cart/                    Cart model, service, controller, routes
│   │       └── events/                  Impression/click/add_to_cart log, CTR stats, affinity
│   ├── scripts/                         createAdmin.js, dedupeCart.js
│   └── tests/
├── recommendation-service/
│   ├── Dockerfile
│   ├── src/
│   │   ├── server.js, app.js            App also exposes /metrics and /internal
│   │   ├── metrics.js                   Prometheus registry and stage timers
│   │   ├── config/weights.js            Scoring weights / SCORING_VARIANTS
│   │   ├── cache/                       twoLayerCache.js (L1 LRU + Redis L2), redis.js
│   │   ├── retrieval/                   bm25.js, rrf.js, catalogIndex.js, indexManager.js
│   │   ├── middlewares/tokenBucket.js   Redis token bucket with in-memory fallback
│   │   ├── utils/                       circuitBreaker.js, hashRing.js, lruCache.js
│   │   ├── clients/coreServiceClient.js HTTP client (breaker, retries, timeouts)
│   │   └── modules/
│   │       ├── recommendations/         model, embedding (sharded), similarity, scoring,
│   │       │                            ranking, personalization, experiments, prompt, llm,
│   │       │                            reason, recommendation service/controller/routes
│   │       └── internal/                Service-to-service: embedding shard, invalidate, flush
│   ├── scripts/                         backfillEmbeddings.js, bench-*.js
│   ├── eval/                            run.js, tune.js, metrics.js, data/, thresholds.json
│   ├── loadtest/run.js                  autocannon cold/warm test
│   └── tests/
├── frontend/                            React app (adds EventService and bundle recommendations)
├── docs/
│   ├── API_CONTRACTS.md, DATABASE_SCHEMA.md
│   └── ROADMAP.md                       Operations guide: features, env vars, measurements
└── README.md
```

---

## 10. Evaluation and Validity

| Aspect | What to report |
|---|---|
| Retrieval quality | `npm run eval` computes recall@5 and nDCG@5 on a labelled set of complement pairs for four retrievers: popularity-only, dense (MiniLM), BM25 and hybrid (RRF). `npm run eval:gate` fails CI if hybrid drops below `eval/thresholds.json`. |
| Scoring behavior | `npm run eval:tune` grid-searches the four weights (guard-rails: similarity >= 20, views <= 30) and prints a ready-to-paste `SCORING_VARIANTS`; the live A/B result is CTR per variant from `GET /events/stats`. |
| LLM reliability | `circuit_breaker_state` / `circuit_breaker_rejected_total` for `gemini` and the share of answers served with the generic reason (not cached). |
| End-to-end latency | `rec_stage_seconds` on `/metrics` (stages `index`, `retrieve`, `score`, `rank`, `llm`), `rec_cache_requests_total{layer}` for L1/L2 hit ratio, and `npm run loadtest` for cold vs warm p50/p95. |

**Measured in a development environment** (5-product catalog, Gemini lite model): cache hit 30-70 ms; cold miss 2-5 s, dominated by the Gemini call, while retrieve + score + rank take under 2 ms in total. With core-service hung, a request waited about 1.7 s (500 ms timeout x 3 attempts) before the circuit breaker, and fails in under 1 ms after it opens. Adding a fifth node to a four-node cache remaps 79.7% of keys with modulo hashing but 19.8% with the consistent-hash ring (150 virtual nodes).

**Threats to validity.** The labelled set shipped in `eval/data` is a small synthetic illustration (34 products, 5 queries); its numbers demonstrate the harness, not retrieval quality on a real catalog, and must be replaced with real labelled pairs. Recommendation quality has not been validated against real click-through data yet; affinity is derived from clicks and cart rows because there is no order history; the price band (INR 1000) and the views cap are constants unless overridden through `SCORING_VARIANTS`; and the CI eval thresholds are placeholders until calibrated on real data.

---

## 11. Limitations and Future Work

Addressed in this release (see [docs/ROADMAP.md](docs/ROADMAP.md) for configuration and measurements):

- **Cart-wide scope.** `POST /api/recommendations/bundle` embeds the whole cart (centroid of item embeddings, mean price) and recommends against it.
- **Personalization.** Each user's top 5 is re-ranked from a shared cached top 10 using category/brand affinity from their clicks, add-to-carts and cart (`core-service /events/me/affinity`). No history means no change.
- **Shared, persistent caching.** Results use an in-process LRU (L1) over Redis (L2), invalidated by product id; embeddings are stored in the product's `embedding` field and the embedding cache can be sharded across instances with consistent hashing.
- **Weights are configuration, not constants.** `SCORING_VARIANTS` defines arms, users are bucketed deterministically, impressions/clicks/add-to-carts are logged with the arm, and `npm run eval:tune` searches weights against a labelled set.

Still open: there is no order/purchase data (affinity uses clicks and cart rows), the labelled eval set shipped in the repo is a small synthetic illustration and must be replaced with real labelled pairs, weights are only *tuned* offline until enough A/B traffic accumulates, and there is no learned ranker.
