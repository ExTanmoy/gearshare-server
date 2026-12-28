import { Router } from "express";
import { verifyAdmin, verifyToken } from "../../middleware/auth.middleware.js";
import { createRateLimiter } from "../../middleware/security.middleware.js";
import {
  getAdminReviews,
  getListingReviews,
  getMyReviews,
  getOwnerReviews,
  getRecentTestimonials,
  postReview,
  removeReview,
} from "./reviews.controller.js";

const router = Router();

const reviewCreateLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 15,
  message: "Too many review submissions. Please wait a minute and try again.",
});

router.get("/recent", getRecentTestimonials);
router.get("/listing/:listingId", getListingReviews);
router.get("/owner/:ownerId", getOwnerReviews);

router.get("/my", verifyToken, getMyReviews);
router.post("/", verifyToken, reviewCreateLimiter, postReview);
router.get("/admin/all", verifyToken, verifyAdmin, getAdminReviews);
router.delete("/admin/:id", verifyToken, verifyAdmin, removeReview);

export default router;
