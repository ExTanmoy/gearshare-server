import { Router } from "express";
import { verifyAdmin, verifyToken } from "../../middleware/auth.middleware.js";
import { createRateLimiter } from "../../middleware/security.middleware.js";
import {
  createApplication,
  getAllApplications,
  getMyApplications,
  patchApplicationStatus,
} from "./ownerApplications.controller.js";

const router = Router();

const appSubmitLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 10,
  message: "Too many application submissions. Please wait a minute and try again.",
});

router.use(verifyToken);
router.post("/", appSubmitLimiter, createApplication);
router.get("/me", getMyApplications);

router.get("/admin", verifyAdmin, getAllApplications);
router.patch("/admin/:id", verifyAdmin, patchApplicationStatus);

export default router;
