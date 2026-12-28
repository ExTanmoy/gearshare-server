import { getCollections } from "../../config/db.js";
import { ApiError } from "../../middleware/error.middleware.js";
import { isHttpUrl, isValidObjectId, serializeId, toObjectId } from "../../utils/mongo.js";

export async function listCategories({ includeInactive = false } = {}) {
  const { categories, listings } = getCollections();
  const query = includeInactive ? {} : { isActive: true };
  const items = await categories.find(query).sort({ name: 1 }).toArray();

  // Attach live approved listing count per category
  const counts = await listings
    .aggregate([
      { $match: { status: { $in: ["approved", "active"] } } },
      { $group: { _id: "$categoryId", count: { $sum: 1 } } },
    ])
    .toArray();
  const countMap = {};
  for (const row of counts) countMap[String(row._id)] = row.count;

  return items.map((item) => ({
    ...serializeId(item),
    listingCount: countMap[String(item._id)] || 0,
  }));
}

export async function createCategory(payload) {
  const name = String(payload?.name || "").trim();
  const description = String(payload?.description || "").trim();
  const image = String(payload?.image || "").trim();
  const isActive = payload?.isActive !== undefined ? Boolean(payload.isActive) : true;

  if (!name) throw new ApiError(400, "Category name is required.");
  if (image && !isHttpUrl(image)) {
    throw new ApiError(400, "Category image must be a valid http(s) URL.");
  }

  const { categories } = getCollections();
  const now = new Date();
  const doc = { name, description, image, isActive, createdAt: now, updatedAt: now };
  const result = await categories.insertOne(doc);
  return { id: String(result.insertedId), ...doc, listingCount: 0 };
}

export async function updateCategory(categoryId, payload) {
  if (!isValidObjectId(categoryId)) {
    throw new ApiError(400, "Invalid category id.");
  }

  const updates = { updatedAt: new Date() };
  if (payload?.name !== undefined) {
    const name = String(payload.name).trim();
    if (!name) throw new ApiError(400, "Category name cannot be empty.");
    updates.name = name;
  }
  if (payload?.description !== undefined) {
    updates.description = String(payload.description).trim();
  }
  if (payload?.image !== undefined) {
    const image = String(payload.image).trim();
    if (image && !isHttpUrl(image)) {
      throw new ApiError(400, "Category image must be a valid http(s) URL.");
    }
    updates.image = image;
  }
  if (payload?.isActive !== undefined) {
    updates.isActive = Boolean(payload.isActive);
  }

  const { categories } = getCollections();
  const updated = await categories.findOneAndUpdate(
    { _id: toObjectId(categoryId) },
    { $set: updates },
    { returnDocument: "after" },
  );
  if (!updated) throw new ApiError(404, "Category not found.");
  return serializeId(updated);
}

export async function deleteCategory(categoryId) {
  if (!isValidObjectId(categoryId)) {
    throw new ApiError(400, "Invalid category id.");
  }

  const { categories, listings } = getCollections();
  const inUse = await listings.countDocuments({ categoryId });
  if (inUse > 0) {
    throw new ApiError(
      409,
      "This category is used by existing listings. Deactivate it instead of deleting.",
    );
  }

  const result = await categories.deleteOne({ _id: toObjectId(categoryId) });
  if (result.deletedCount === 0) {
    throw new ApiError(404, "Category not found.");
  }
  return { message: "Category deleted successfully." };
}
