import { Router } from "express";
import { verifyToken } from "../../middleware/auth.middleware.js";
import { getMe, updateProfile } from "./auth.controller.js";

const router = Router();

router.get("/me", verifyToken, getMe);
router.get("/profile", verifyToken, getMe);
router.patch("/profile", verifyToken, updateProfile);

export default router;
