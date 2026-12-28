import { Router } from "express";
import {
  verifyAdmin,
  verifyApprovedOwner,
  verifyOwner,
  verifyToken,
} from "../../middleware/auth.middleware.js";
import { createRateLimiter } from "../../middleware/security.middleware.js";
import {
  cancelOrder,
  confirmDelivery,
  getAdminOrderList,
  getMyOrders,
  getOwnerOrderList,
  getSingleOrder,
  patchAdminOrderStatus,
  patchOwnerOrderStatus,
  postOrder,
} from "./orders.controller.js";

const router = Router();

const orderCreateLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 15,
  message: "Too many order submissions. Please wait a minute and try again.",
});

router.use(verifyToken);

// Buyers (any authenticated non-banned user can purchase, including approved owners)
router.post("/", orderCreateLimiter, postOrder);
router.get("/my", getMyOrders);

// Owner orders
router.get("/owner/me", verifyOwner, getOwnerOrderList);
router.patch("/owner/:id/status", verifyApprovedOwner, patchOwnerOrderStatus);

// Admin orders
router.get("/admin/all", verifyAdmin, getAdminOrderList);
router.patch("/admin/:id/status", verifyAdmin, patchAdminOrderStatus);

// Single order & buyer actions
router.get("/:id", getSingleOrder);
router.patch("/:id/cancel", cancelOrder);
router.patch("/:id/deliver", confirmDelivery);

export default router;
