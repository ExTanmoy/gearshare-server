import { Router } from "express";
import { verifyAdmin, verifyToken } from "../../middleware/auth.middleware.js";
import {
  getAdminPayments,
  getMyPaymentList,
  getPaymentStatus,
  postConfirmPayment,
  postCreateCheckoutSession,
} from "./payments.controller.js";

const router = Router();

router.use(verifyToken);
router.post("/checkout-session", postCreateCheckoutSession);
router.post("/verify", postConfirmPayment);
router.post("/confirm", postConfirmPayment); // Backwards-compatible alias
router.get("/status/:orderId", getPaymentStatus);
router.get("/my", getMyPaymentList);
router.get("/admin/all", verifyAdmin, getAdminPayments);

export default router;
