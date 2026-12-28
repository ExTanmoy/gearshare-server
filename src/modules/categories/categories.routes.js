import { Router } from "express";
import { verifyAdmin, verifyToken } from "../../middleware/auth.middleware.js";
import {
  getAdminCategories,
  getPublicCategories,
  patchCategory,
  postCategory,
  removeCategory,
} from "./categories.controller.js";

const router = Router();

router.get("/", getPublicCategories);
router.get("/admin", verifyToken, verifyAdmin, getAdminCategories);
router.post("/", verifyToken, verifyAdmin, postCategory);
router.patch("/:id", verifyToken, verifyAdmin, patchCategory);
router.delete("/:id", verifyToken, verifyAdmin, removeCategory);

export default router;
