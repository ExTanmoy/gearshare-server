import { env } from "../config/env.js";
import { ApiError } from "../middleware/error.middleware.js";

const MAX_BASE64_LENGTH = 10 * 1024 * 1024; // ~7.5MB raw binary

export async function uploadImageToImgBB({ imageBase64, name }) {
  const apiKey = env.imgbbApiKey;
  if (!apiKey) {
    throw new ApiError(
      503,
      "Image upload service is not configured (IMGBB_API_KEY missing).",
    );
  }

  if (typeof imageBase64 !== "string" || !imageBase64.trim()) {
    throw new ApiError(400, "Image data is required.");
  }

  // Strip data URI prefix if present (e.g., data:image/png;base64,...)
  const cleaned = imageBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, "").trim();

  if (cleaned.length > MAX_BASE64_LENGTH) {
    throw new ApiError(413, "Image is too large. Please upload an image under 7MB.");
  }

  const formData = new FormData();
  formData.append("image", cleaned);
  if (name && typeof name === "string") {
    formData.append("name", name.slice(0, 80).replace(/[^a-zA-Z0-9_-]/g, "_"));
  }

  const response = await fetch(`https://api.imgbb.com/1/upload?key=${encodeURIComponent(apiKey)}`, {
    method: "POST",
    body: formData,
  });

  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success || !result?.data?.url) {
    throw new ApiError(
      502,
      result?.error?.message || "Failed to upload image to ImgBB.",
    );
  }

  return {
    url: result.data.display_url || result.data.url,
    deleteUrl: result.data.delete_url || null,
    width: result.data.width || null,
    height: result.data.height || null,
  };
}
