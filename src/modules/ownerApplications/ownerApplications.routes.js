import { Router } from "express";
import { verifyAdmin, verifyToken } from "../../middleware/auth.middleware.js";
import {
  createApplication,
  getAllApplications,
  getMyApplications,
  patchApplicationStatus,
} from "./ownerApplications.controller.js";

const router = Router();

router.use(verifyToken);
router.post("/", createApplication);
router.get("/me", getMyApplications);

router.get("/admin", verifyAdmin, getAllApplications);
router.patch("/admin/:id", verifyAdmin, patchApplicationStatus);

export default router;
