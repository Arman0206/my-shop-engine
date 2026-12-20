const express = require("express");
const cors = require("cors");

const recommendationRoutes = require("./modules/recommendations/recommendation.routes");
const internalRoutes = require("./modules/internal/internal.routes");
const { register, httpMiddleware } = require("./metrics");
const errorHandler = require("./middlewares/errorHandler");

const app = express();

// Only the configured frontend origin(s) may call this API from a browser.
// CORS_ORIGIN="https://shop.example.com". Dev default: the Vite dev server.
const allowedOrigins = (process.env.CORS_ORIGIN || (process.env.NODE_ENV === "production" ? "" : "http://localhost:5173"))
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);

app.use(cors({ origin: allowedOrigins }));
app.use(express.json({ limit: "100kb" }));
app.use(httpMiddleware);

app.get("/health", (req, res) => {
    res.json({
        status: "ok",
        service: "recommendation-service",
    });
});

// Prometheus metrics. Set METRICS_TOKEN to require "Authorization: Bearer <token>".
app.get("/metrics", async (req, res) => {
    const t = process.env.METRICS_TOKEN;
    if (t && req.get("authorization") !== `Bearer ${t}`) return res.status(401).end();
    res.set("Content-Type", register.contentType).send(await register.metrics());
});

app.use("/api/recommendations", recommendationRoutes);
app.use("/internal", internalRoutes);

app.use(errorHandler);

module.exports = app;