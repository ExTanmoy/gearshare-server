import { ObjectId } from "mongodb";

export function isValidObjectId(value) {
  return typeof value === "string" && ObjectId.isValid(value);
}

export function toObjectId(value) {
  return new ObjectId(value);
}

export function serializeId(doc) {
  if (!doc) return null;
  const { _id, ...rest } = doc;
  const normalized = {};
  for (const [key, value] of Object.entries(rest)) {
    if (value instanceof ObjectId) {
      normalized[key] = String(value);
    } else if (Array.isArray(value)) {
      normalized[key] = value.map((item) =>
        item instanceof ObjectId ? String(item) : item,
      );
    } else {
      normalized[key] = value;
    }
  }
  return { id: String(_id), ...normalized };
}

export function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function isHttpUrl(value) {
  return typeof value === "string" && /^https?:\/\//i.test(value.trim());
}

export function sanitizeUser(user) {
  if (!user) return null;
  const isBanned = Boolean(user.isBanned || user.banned || user.status === "suspended");
  const role =
    user.role === "admin" || user.role === "owner" ? user.role : "customer";
  const ownerStatus =
    user.ownerStatus ||
    (role === "owner" ? "approved" : "none");

  return {
    id: String(user._id),
    name: String(user.name || ""),
    email: String(user.email || ""),
    profileImage: String(user.profileImage || user.image || ""),
    image: String(user.profileImage || user.image || ""),
    phone: String(user.phone || ""),
    address: String(user.address || ""),
    role,
    ownerStatus,
    businessName: String(user.businessName || ""),
    businessDescription: String(user.businessDescription || ""),
    isBanned,
    status: isBanned ? "banned" : "active",
    wishlist: Array.isArray(user.wishlist) ? user.wishlist.map(String) : [],
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}
