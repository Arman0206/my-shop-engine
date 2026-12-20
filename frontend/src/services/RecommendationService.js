import { recommendationApi } from "./apiClient";

const RecommendationService = {
  // Returns { selectedProduct, recommendations: [{ ..product, score, reason }] }
  getRecommendations: async (productId) => {
    const res = await recommendationApi.get(`/api/recommendations/${productId}`);
    return res.data;
  },

  // Whole-cart recommendations: { selectedProduct (bundle), recommendations, variant, personalized }
  getBundle: async (productIds) => {
    const res = await recommendationApi.post("/api/recommendations/bundle", { productIds });
    return res.data;
  },
};

export default RecommendationService;