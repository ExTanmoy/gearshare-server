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

export async function listAllUsers({ search = "", role = "", status = "", ownerStatus = "" } = {}) {
  const { users, listings, orders } = getCollections();
  const query = {};

  if (search && search.trim()) {
    const regex = { $regex: escapeRegex(search.trim()), $options: "i" };
    query.$or = [{ name: regex }, { email: regex }, { businessName: regex }];
  }
  if (role && Object.values(ROLES).includes(role)) {
    query.role = role;
  }
  if (ownerStatus && Object.values(OWNER_STATUSES).includes(ownerStatus)) {
    query.ownerStatus = ownerStatus;
  }
  if (status === "banned" || status === "suspended") {
    const banFilter = [{ isBanned: true }, { banned: true }, { status: "suspended" }];
    if (query.$or) {
      query.$and = [{ $or: query.$or }, { $or: banFilter }];
      delete query.$or;
    } else {
      query.$or = banFilter;
    }
  } else if (status === "active") {
    query.isBanned = { $ne: true };
    query.banned = { $ne: true };
    query.status = { $ne: "suspended" };
  }

  const all = await users.find(query).sort({ createdAt: -1 }).toArray();
  const userIds = all.map((u) => String(u._id));

  // Attach listing count and sales stats via MongoDB aggregation
  const [listingStats, salesStats] = userIds.length
    ? await Promise.all([
        listings
          .aggregate([
            { $match: { ownerId: { $in: userIds }, status: { $ne: "removed" } } },
            { $group: { _id: "$ownerId", listingCount: { $sum: 1 } } },
          ])
          .toArray(),
        orders
          .aggregate([
            {
              $match: {
                ownerId: { $in: userIds },
                paymentStatus: "paid",
              },
            },
            {
              $group: {
                _id: "$ownerId",
                salesCount: { $sum: 1 },
                salesRevenue: { $sum: "$amount" },
              },
            },
          ])
          .toArray(),
      ])
    : [[], []];

  const listingMap = Object.fromEntries(
    listingStats.map((row) => [String(row._id), Number(row.listingCount || 0)]),
  );
  const salesMap = Object.fromEntries(
    salesStats.map((row) => [
      String(row._id),
      {
        salesCount: Number(row.salesCount || 0),
        salesRevenue: Number(row.salesRevenue || 0),
      },
    ]),
  );

  return all.map((u) => {
    const id = String(u._id);
    const sales = salesMap[id] || { salesCount: 0, salesRevenue: 0 };
    return {
      ...sanitizeUser(u),
      listingCount: listingMap[id] || 0,
      salesCount: sales.salesCount,
      salesRevenue: sales.salesRevenue,
    };
  });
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
