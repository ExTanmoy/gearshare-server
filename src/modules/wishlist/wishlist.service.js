import { getCollections } from "../../config/db.js";
import { ApiError } from "../../middleware/error.middleware.js";
import { PUBLIC_LISTING_STATUSES } from "../../utils/constants.js";
import { isValidObjectId, serializeId, toObjectId } from "../../utils/mongo.js";

export async function getUserWishlist(userId) {
  const { wishlist, listings } = getCollections();
  const entries = await wishlist
    .find({ userId: String(userId) })
    .sort({ createdAt: -1 })
    .toArray();

  const listingIds = entries.map((e) => e.listingId).filter(isValidObjectId);
  if (!listingIds.length) return [];

  const docs = await listings
    .find({ _id: { $in: listingIds.map(toObjectId) } })
    .toArray();
  const map = Object.fromEntries(docs.map((d) => [String(d._id), serializeId(d)]));

  return entries
    .filter((entry) => map[entry.listingId])
    .map((entry) => ({
      id: String(entry._id),
      listingId: entry.listingId,
      createdAt: entry.createdAt,
      listing: map[entry.listingId],
    }));
}

export async function addToWishlist(userId, listingId) {
  if (!isValidObjectId(listingId)) {
    throw new ApiError(400, "Invalid listing id.");
  }
  const { listings, wishlist, users } = getCollections();
  const listing = await listings.findOne({
    _id: toObjectId(listingId),
    status: { $in: PUBLIC_LISTING_STATUSES },
  });
  if (!listing) {
    throw new ApiError(404, "Available listing not found.");
  }

  await wishlist.updateOne(
    { userId: String(userId), listingId },
    {
      $setOnInsert: {
        userId: String(userId),
        listingId,
        createdAt: new Date(),
      },
    },
    { upsert: true },
  );

  await users.updateOne(
    { _id: toObjectId(userId) },
    { $addToSet: { wishlist: listingId }, $set: { updatedAt: new Date() } },
  );

  return { message: "Saved to wishlist.", saved: true };
}

export async function removeFromWishlist(userId, listingId) {
  if (!isValidObjectId(listingId)) {
    throw new ApiError(400, "Invalid listing id.");
  }
  const { wishlist, users } = getCollections();
  await wishlist.deleteOne({ userId: String(userId), listingId });
  await users.updateOne(
    { _id: toObjectId(userId) },
    { $pull: { wishlist: listingId }, $set: { updatedAt: new Date() } },
  );
  return { message: "Removed from wishlist.", saved: false };
}
