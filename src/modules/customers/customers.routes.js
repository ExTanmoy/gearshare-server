import { Router } from "express";
import { verifyAdmin, verifyToken } from "../../middleware/auth.middleware.js";
import {
  getUsers,
  patchOwnerStatus,
  patchUserRole,
  patchUserStatus,
} from "./customers.controller.js";

const router = Router();

router.use(verifyToken, verifyAdmin);
router.get("/", getUsers);
router.patch("/:id/role", patchUserRole);
router.patch("/:id/status", patchUserStatus);
router.patch("/:id/owner-status", patchOwnerStatus);

export default router;
