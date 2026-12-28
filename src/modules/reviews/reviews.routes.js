import { Router } from "express";
import { verifyAdmin, verifyToken } from "../../middleware/auth.middleware.js";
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

router.get("/recent", getRecentTestimonials);
router.get("/listing/:listingId", getListingReviews);
router.get("/owner/:ownerId", getOwnerReviews);

router.get("/my", verifyToken, getMyReviews);
router.post("/", verifyToken, postReview);
router.get("/admin/all", verifyToken, verifyAdmin, getAdminReviews);
router.delete("/admin/:id", verifyToken, verifyAdmin, removeReview);

export default router;
