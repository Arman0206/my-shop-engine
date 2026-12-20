const { getRecommendations } = require("./recommendation.service");
const HttpError = require("../../utils/httpError");

// Mongo ObjectId: 24 hex chars. Rejecting anything else early gives callers a clean 400.
const OBJECT_ID = /^[0-9a-fA-F]{24}$/;
const MAX_BUNDLE = 20;

const ctxOf = (req) => ({ userId: req.user.id, token: (req.headers.authorization || "").split(" ")[1] });

const recommendProducts = async (req, res, next) => {
    try {
        const { productId } = req.params;
        if (!OBJECT_ID.test(productId)) throw new HttpError(400, "Invalid product id");
        res.status(200).json(await getRecommendations([productId], ctxOf(req)));
    } catch (error) {
        next(error);
    }
};

// POST /api/recommendations/bundle { productIds: [...] } -- whole-cart recommendations
const recommendBundle = async (req, res, next) => {
    try {
        const ids = req.body?.productIds;
        if (!Array.isArray(ids) || !ids.length || ids.length > MAX_BUNDLE || !ids.every((i) => typeof i === "string" && OBJECT_ID.test(i))) {
            throw new HttpError(400, `productIds must be 1-${MAX_BUNDLE} valid product ids`);
        }
        res.status(200).json(await getRecommendations(ids, ctxOf(req)));
    } catch (error) {
        next(error);
    }
};

module.exports = { recommendProducts, recommendBundle };
