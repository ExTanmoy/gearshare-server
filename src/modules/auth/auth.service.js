import { getCollections } from "../../config/db.js";
import { ApiError } from "../../middleware/error.middleware.js";
import { isHttpUrl, isValidObjectId, sanitizeUser, toObjectId } from "../../utils/mongo.js";

export async function getProfileById(userId) {
  if (!isValidObjectId(userId)) {
    throw new ApiError(400, "Invalid user id.");
  }
  const { users } = getCollections();
  const user = await users.findOne({ _id: toObjectId(userId) });
  if (!user) {
    throw new ApiError(404, "Profile not found.");
  }
  return sanitizeUser(user);
}

export async function updateProfileById(userId, payload) {
  if (!isValidObjectId(userId)) {
    throw new ApiError(400, "Invalid user id.");
  }

  const name = String(payload?.name || "").trim();
  if (!name) {
    throw new ApiError(400, "Your name is required.");
  }

  const rawImage = payload?.profileImage ?? payload?.image ?? "";
  const image = String(rawImage).trim();
  if (image && !isHttpUrl(image)) {
    throw new ApiError(400, "Profile image must be a valid http(s) URL.");
  }

  const { users } = getCollections();
  const existing = await users.findOne({ _id: toObjectId(userId) });
  if (!existing) {
    throw new ApiError(404, "Profile not found.");
  }

  const updates = {
    name,
    image,
    profileImage: image,
    phone: String(payload?.phone || "").trim(),
    address: String(payload?.address || "").trim(),
    updatedAt: new Date(),
  };

  if (existing.role === "owner") {
    if (payload?.businessName !== undefined) {
      updates.businessName = String(payload.businessName || "").trim();
    }
    if (payload?.businessDescription !== undefined) {
      updates.businessDescription = String(payload.businessDescription || "").trim();
    }
  }

  const result = await users.findOneAndUpdate(
    { _id: toObjectId(userId) },
    { $set: updates },
    { returnDocument: "after" },
  );

  if (!result) {
    throw new ApiError(404, "Profile not found.");
  }

  return sanitizeUser(result);
}
