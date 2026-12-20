// One-off/batch job: computes MiniLM embeddings and stores them in each product's `embedding`
// field THROUGH core-service (PUT /products/:id, admin only), so the request path stays read-only.
//   CORE_SERVICE_URL=http://localhost:5001 ADMIN_TOKEN=<admin JWT> npm run backfill [-- --force]
require("dotenv").config();
const axios = require("axios");
const { getLocalEmbedding } = require("../src/modules/recommendations/embedding.service");
const { buildProductText } = require("../src/modules/recommendations/similarity.service");

(async () => {
    const { CORE_SERVICE_URL: base, ADMIN_TOKEN: token } = process.env;
    if (!base || !token) { console.error("Set CORE_SERVICE_URL and ADMIN_TOKEN"); process.exit(1); }
    const force = process.argv.includes("--force");
    const http = axios.create({ baseURL: base, headers: { Authorization: `Bearer ${token}` }, timeout: 15000 });
    const { data: products } = await http.get("/products");
    let done = 0;
    for (const p of products) {
        if (!force && p.embedding?.length === 384) continue;
        const emb = Array.from(await getLocalEmbedding(buildProductText(p)));
        await http.put(`/products/${p._id}`, { embedding: emb });
        done++; console.log(`embedded ${p.productName}`);
    }
    console.log(`done: ${done} updated, ${products.length - done} already had embeddings`);
})().catch((e) => { console.error(e.response?.data || e.message); process.exit(1); });
