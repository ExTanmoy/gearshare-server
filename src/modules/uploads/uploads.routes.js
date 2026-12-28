import { Router } from "express";
import { verifyToken } from "../../middleware/auth.middleware.js";
import { asyncHandler } from "../../middleware/error.middleware.js";
import { uploadImageToImgBB } from "../../services/imgbb.service.js";
import { sendSuccess } from "../../utils/response.js";

const router = Router();

router.post(
  "/image",
  verifyToken,
  asyncHandler(async (req, res) => {
    const { image, name } = req.body || {};
    const uploaded = await uploadImageToImgBB({ imageBase64: image, name });
    sendSuccess(res, { message: "Image uploaded successfully.", ...uploaded }, 201);
  }),
);

// Public upload route for registration profile photo (strictly size-limited in service & app parser)
router.post(
  "/register-avatar",
  asyncHandler(async (req, res) => {
    const { image, name } = req.body || {};
    const uploaded = await uploadImageToImgBB({ imageBase64: image, name: name || "avatar" });
    sendSuccess(res, { message: "Image uploaded successfully.", ...uploaded }, 201);
  }),
);

export default router;
