import { asyncHandler } from "../../middleware/error.middleware.js";
import { sendSuccess } from "../../utils/response.js";
import {
  getUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "./notifications.service.js";

export const listNotifications = asyncHandler(async (req, res) => {
  const data = await getUserNotifications(req.user.id, req.query.limit);
  sendSuccess(res, data);
});

export const readNotification = asyncHandler(async (req, res) => {
  const data = await markNotificationRead(req.user.id, req.params.id);
  sendSuccess(res, data);
});

export const readAllNotifications = asyncHandler(async (req, res) => {
  const data = await markAllNotificationsRead(req.user.id);
  sendSuccess(res, data);
});
