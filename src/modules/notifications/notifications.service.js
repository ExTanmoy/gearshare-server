import { getCollections } from "../../config/db.js";
import { ApiError } from "../../middleware/error.middleware.js";
import { isValidObjectId, serializeId, toObjectId } from "../../utils/mongo.js";

export async function createNotification({ userId, title, message, type = "info", link = "" }) {
  if (!userId) return null;
  const { notifications } = getCollections();
  const doc = {
    userId: String(userId),
    title: String(title || "Notification"),
    message: String(message || ""),
    type,
    link: String(link || ""),
    isRead: false,
    createdAt: new Date(),
  };
  const result = await notifications.insertOne(doc);
  return { id: String(result.insertedId), ...doc };
}

export async function getUserNotifications(userId, limit = 30) {
  const { notifications } = getCollections();
  const items = await notifications
    .find({ userId: String(userId) })
    .sort({ createdAt: -1 })
    .limit(Math.min(Number(limit) || 30, 100))
    .toArray();
  const unreadCount = await notifications.countDocuments({
    userId: String(userId),
    isRead: false,
  });
  return {
    notifications: items.map(serializeId),
    unreadCount,
  };
}

export async function markNotificationRead(userId, notificationId) {
  if (!isValidObjectId(notificationId)) {
    throw new ApiError(400, "Invalid notification id.");
  }
  const { notifications } = getCollections();
  const result = await notifications.updateOne(
    { _id: toObjectId(notificationId), userId: String(userId) },
    { $set: { isRead: true, readAt: new Date() } },
  );
  if (result.matchedCount === 0) {
    throw new ApiError(404, "Notification not found.");
  }
  return { message: "Notification marked as read." };
}

export async function markAllNotificationsRead(userId) {
  const { notifications } = getCollections();
  await notifications.updateMany(
    { userId: String(userId), isRead: false },
    { $set: { isRead: true, readAt: new Date() } },
  );
  return { message: "All notifications marked as read." };
}
