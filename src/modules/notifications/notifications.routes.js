import { Router } from "express";
import { verifyToken } from "../../middleware/auth.middleware.js";
import {
  listNotifications,
  readAllNotifications,
  readNotification,
} from "./notifications.controller.js";

const router = Router();

router.use(verifyToken);
router.get("/", listNotifications);
router.patch("/read-all", readAllNotifications);
router.patch("/:id/read", readNotification);

export default router;
