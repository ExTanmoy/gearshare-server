import { Router } from "express";
import {
  optionalAuth,
  verifyAdmin,
  verifyApprovedOwner,
  verifyOwner,
  verifyOwnerOrAdmin,
  verifyToken,
} from "../../middleware/auth.middleware.js";
import {
  getAdminListings,
  getFeaturedListings,
  getListing,
  getMyListings,
  getPublicListings,
  patchAdminListingStatus,
  patchListing,
  postListing,
  removeListing,
} from "./listings.controller.js";

const router = Router();

// Public routes
router.get("/featured", getFeaturedListings);
router.get("/", getPublicListings);

// Owner & admin collection routes (must be placed before /:id)
router.get("/owner/me", verifyToken, verifyOwner, getMyListings);
router.get("/admin/all", verifyToken, verifyAdmin, getAdminListings);
router.patch("/admin/:id/status", verifyToken, verifyAdmin, patchAdminListingStatus);

// Public detail (optionalAuth lets owners/admins preview pending items & avoids inflating views)
router.get("/:id", optionalAuth, getListing);

// Mutating routes
router.post("/", verifyToken, verifyApprovedOwner, postListing);
router.patch("/:id", verifyToken, verifyOwnerOrAdmin, patchListing);
router.delete("/:id", verifyToken, verifyOwnerOrAdmin, removeListing);

export default router;
