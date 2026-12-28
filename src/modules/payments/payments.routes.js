import { Router } from "express";
import { verifyAdmin, verifyToken } from "../../middleware/auth.middleware.js";
import {
  getAdminPayments,
  getMyPaymentList,
  postConfirmPayment,
} from "./payments.controller.js";

const router = Router();

router.use(verifyToken);
router.post("/confirm", postConfirmPayment);
router.get("/my", getMyPaymentList);
router.get("/admin/all", verifyAdmin, getAdminPayments);

export default router;
