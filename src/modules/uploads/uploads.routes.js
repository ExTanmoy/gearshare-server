import { Router } from "express";
import { verifyToken } from "../../middleware/auth.middleware.js";
import { asyncHandler } from "../../middleware/error.middleware.js";
import { createRateLimiter } from "../../middleware/security.middleware.js";
import { uploadImageToImgBB } from "../../services/imgbb.service.js";
import { sendSuccess } from "../../utils/response.js";

const router = Router();

const uploadLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 15,
  message: "Too many upload requests. Please wait a minute and try again.",
});

router.post(
  "/image",
  verifyToken,
  uploadLimiter,
  asyncHandler(async (req, res) => {
    const { image, name } = req.body || {};
    const uploaded = await uploadImageToImgBB({ imageBase64: image, name });
    sendSuccess(res, { message: "Image uploaded successfully.", ...uploaded }, 201);
  }),
);

// Public upload route for registration profile photo (strictly rate-limited & validated)
router.post(
  "/register-avatar",
  uploadLimiter,
  asyncHandler(async (req, res) => {
    const { image, name } = req.body || {};
    const uploaded = await uploadImageToImgBB({ imageBase64: image, name: name || "avatar" });
    sendSuccess(res, { message: "Image uploaded successfully.", ...uploaded }, 201);
  }),
);

export default router;
