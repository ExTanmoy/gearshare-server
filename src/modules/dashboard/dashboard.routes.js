import { Router } from "express";
import {
  verifyAdmin,
  verifyOwner,
  verifyToken,
} from "../../middleware/auth.middleware.js";
import { adminStats, customerStats, ownerStats } from "./dashboard.controller.js";

const router = Router();

router.use(verifyToken);
router.get("/customer", customerStats);
router.get("/owner", verifyOwner, ownerStats);
router.get("/admin", verifyAdmin, adminStats);

export default router;
