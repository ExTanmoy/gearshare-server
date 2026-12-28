import { getCollections } from "../../config/db.js";
import { ApiError } from "../../middleware/error.middleware.js";
import { OWNER_STATUSES, ROLES } from "../../utils/constants.js";
import {
  escapeRegex,
  isValidObjectId,
  sanitizeUser,
  toObjectId,
} from "../../utils/mongo.js";
import { createNotification } from "../notifications/notifications.service.js";

export async function listAllUsers({ search = "", role = "", status = "" } = {}) {
  const { users } = getCollections();
  const query = {};

  if (search && search.trim()) {
    const regex = { $regex: escapeRegex(search.trim()), $options: "i" };
    query.$or = [{ name: regex }, { email: regex }, { businessName: regex }];
  }
  if (role && Object.values(ROLES).includes(role)) {
    query.role = role;
  }
  if (status === "banned" || status === "suspended") {
    query.$or = [{ isBanned: true }, { banned: true }, { status: "suspended" }];
  } else if (status === "active") {
    query.isBanned = { $ne: true };
    query.banned = { $ne: true };
    query.status = { $ne: "suspended" };
  }

  const all = await users.find(query).sort({ createdAt: -1 }).toArray();
  return all.map(sanitizeUser);
}

export async function updateUserRole(actorId, targetId, role) {
  if (!isValidObjectId(targetId)) {
    throw new ApiError(400, "Invalid user id.");
  }
  if (!Object.values(ROLES).includes(role)) {
    throw new ApiError(400, "Choose a valid role (customer, owner, admin).");
  }
  if (targetId === actorId && role !== ROLES.ADMIN) {
    throw new ApiError(400, "You cannot remove your own admin access.");
  }

  const updates = { role, updatedAt: new Date() };
  if (role === ROLES.OWNER) {
    updates.ownerStatus = OWNER_STATUSES.APPROVED;
  } else if (role === ROLES.CUSTOMER) {
    updates.ownerStatus = OWNER_STATUSES.NONE;
  }

  const { users } = getCollections();
  const result = await users.findOneAndUpdate(
    { _id: toObjectId(targetId) },
    { $set: updates },
    { returnDocument: "after" },
  );
  if (!result) {
    throw new ApiError(404, "User not found.");
  }

  await createNotification({
    userId: targetId,
    title: "Account role updated",
    message: `Your account role has been updated to ${role}.`,
    type: "info",
    link: "/dashboard",
  });

  return sanitizeUser(result);
}

export async function updateUserBanStatus(actorId, targetId, { isBanned, status }) {
  if (!isValidObjectId(targetId)) {
    throw new ApiError(400, "Invalid user id.");
  }

  const shouldBan =
    typeof isBanned === "boolean"
      ? isBanned
      : status === "banned" || status === "suspended";

  if (targetId === actorId && shouldBan) {
    throw new ApiError(400, "You cannot ban or suspend your own account.");
  }

  const { users } = getCollections();
  const result = await users.findOneAndUpdate(
    { _id: toObjectId(targetId) },
    {
      $set: {
        isBanned: shouldBan,
        banned: shouldBan,
        status: shouldBan ? "suspended" : "active",
        updatedAt: new Date(),
      },
    },
    { returnDocument: "after" },
  );

  if (!result) {
    throw new ApiError(404, "User not found.");
  }

  return sanitizeUser(result);
}

export async function updateOwnerStatus(targetId, ownerStatus) {
  if (!isValidObjectId(targetId)) {
    throw new ApiError(400, "Invalid user id.");
  }
  if (!Object.values(OWNER_STATUSES).includes(ownerStatus)) {
    throw new ApiError(400, "Invalid owner status.");
  }

  const { users } = getCollections();
  const result = await users.findOneAndUpdate(
    { _id: toObjectId(targetId) },
    {
      $set: {
        ownerStatus,
        ...(ownerStatus === OWNER_STATUSES.APPROVED ? { role: ROLES.OWNER } : {}),
        updatedAt: new Date(),
      },
    },
    { returnDocument: "after" },
  );

  if (!result) {
    throw new ApiError(404, "User not found.");
  }

  await createNotification({
    userId: targetId,
    title: "Owner account status updated",
    message: `Your owner verification status is now ${ownerStatus}.`,
    type: ownerStatus === OWNER_STATUSES.APPROVED ? "success" : "warning",
    link: "/dashboard",
  });

  return sanitizeUser(result);
}
