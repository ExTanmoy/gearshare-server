import { Router } from "express";
import { verifyAdmin, verifyToken } from "../../middleware/auth.middleware.js";
import { createRateLimiter } from "../../middleware/security.middleware.js";
import {
  getAdminPayments,
  getMyPaymentList,
  getPaymentStatus,
  postConfirmPayment,
  postCreateCheckoutSession,
} from "./payments.controller.js";

const router = Router();

const paymentMutationLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 20,
  message: "Too many payment attempts. Please wait a minute and try again.",
});

router.use(verifyToken);
router.post("/checkout-session", paymentMutationLimiter, postCreateCheckoutSession);
router.post("/verify", paymentMutationLimiter, postConfirmPayment);
router.post("/confirm", paymentMutationLimiter, postConfirmPayment); // Backwards-compatible alias
router.get("/status/:orderId", getPaymentStatus);
router.get("/my", getMyPaymentList);
router.get("/admin/all", verifyAdmin, getAdminPayments);

export default router;
