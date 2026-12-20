import { useEffect, useState } from "react";
import { FaStar, FaRobot, FaShoppingCart } from "react-icons/fa";
import CartService from "../services/CartService";
import RecommendationService from "../services/RecommendationService";
import EventService from "../services/EventService";

function RecommendationImage({ image, name }) {
  const [imgFailed, setImgFailed] = useState(false);
  const showPlaceholder = !image || imgFailed;

  if (showPlaceholder) {
    return (
      <div
        style={{
          width: "70px",
          height: "70px",
          borderRadius: "50%",
          background: "#eef4ff",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: "30px",
          marginBottom: "15px",
        }}
      >
        📦
      </div>
    );
  }

  return (
    <img
      src={image}
      alt={name}
      onError={() => setImgFailed(true)}
      style={{
        width: "70px",
        height: "70px",
        borderRadius: "50%",
        objectFit: "cover",
        marginBottom: "15px",
      }}
    />
  );
}

function RecommendationsPage() {
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [recommendations, setRecommendations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [addedIds, setAddedIds] = useState([]);
  const [meta, setMeta] = useState({ variant: "control", source: "" });

  useEffect(() => {
    const load = async () => {
      try {
        const cartItems = await CartService.getCart();

        if (cartItems.length === 0) {
          setRecommendations([]);
          return;
        }

        // Whole cart -> bundle recommendations; a single item keeps the classic endpoint.
        const ids = cartItems.map((c) => c.productId?._id).filter(Boolean);
        const data = ids.length > 1
          ? await RecommendationService.getBundle(ids)
          : await RecommendationService.getRecommendations(ids[0]);

        const recs = data.recommendations || [];
        setSelectedProduct(data.selectedProduct);
        setRecommendations(recs);
        const source = ids.join(",");
        setMeta({ variant: data.variant || "control", source });
        EventService.log(recs.map((r, position) => ({ type: "impression", productId: r._id, sourceProductId: source, position, variant: data.variant })));
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };

    load();
  }, []);

  const addToCart = async (product) => {
    try {
      await CartService.addToCart(product._id, 1);
      EventService.log({ type: "add_to_cart", productId: product._id, sourceProductId: meta.source, position: recommendations.findIndex((r) => r._id === product._id), variant: meta.variant });
      setAddedIds((prev) => [...prev, product._id]);
    } catch (err) {
      console.error("Failed to add to cart:", err);
    }
  };

  if (loading) {
    return <h2 style={{ textAlign: "center", padding: "60px" }}>Loading recommendations...</h2>;
  }
  if (error) {
    return <h2 style={{ textAlign: "center", padding: "60px" }}>Error: {error}</h2>;
  }

  return (
    <div style={{ padding: "30px", background: "#f5f7fb", minHeight: "100vh" }}>
      <div style={{ background: "linear-gradient(135deg,#2563eb,#7c3aed)", color: "white", padding: "30px", borderRadius: "18px", marginBottom: "30px" }}>
        <h1 style={{ margin: 0 }}>AI Recommendations</h1>
        <p style={{ marginTop: "10px" }}>
          {selectedProduct
            ? `Because of ${selectedProduct.productName} in your cart`
            : "Personalized products selected by the Smart Cart Optimization Engine."}
        </p>
      </div>

      {recommendations.length === 0 ? (
        <h2 style={{ textAlign: "center" }}>Add something to your cart to get AI recommendations.</h2>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: "20px" }}>
          {recommendations.map((item, position) => (
            <div
              key={item._id}
              onClick={() => EventService.log({ type: "click", productId: item._id, sourceProductId: meta.source, position, variant: meta.variant })}
              style={{
                background: "white",
                borderRadius: "18px",
                padding: "20px",
                boxShadow: "0 6px 18px rgba(0,0,0,0.08)",
                display: "flex",
                flexDirection: "column",
              }}
            >
              <RecommendationImage image={item.image} name={item.productName} />

              <h2 style={{ margin: "5px 0" }}>{item.productName}</h2>
              <p style={{ color: "#666" }}>{item.category}</p>
              <p style={{ fontWeight: "bold", color: "#2563eb" }}>₹{item.price}</p>
              <p><FaStar color="#fbbf24" /> {item.rating}</p>

              <div style={{ display: "inline-flex", alignItems: "center", gap: "8px", background: "#eef4ff", color: "#2563eb", padding: "6px 12px", borderRadius: "20px", fontSize: "14px", margin: "10px 0" }}>
                <FaRobot />
                {item.reason}
              </div>

              <button
                onClick={() => addToCart(item)}
                disabled={addedIds.includes(item._id)}
                style={{
                  width: "100%",
                  marginTop: "auto",
                  background: addedIds.includes(item._id) ? "#16a34a" : "#2563eb",
                  color: "white",
                  border: "none",
                  padding: "12px",
                  borderRadius: "10px",
                  cursor: addedIds.includes(item._id) ? "default" : "pointer",
                  fontWeight: "600",
                }}
              >
                <FaShoppingCart /> {addedIds.includes(item._id) ? "Added ✓" : "Add to Cart"}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default RecommendationsPage;