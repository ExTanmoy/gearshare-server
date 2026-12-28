import { getCollections } from "../../config/db.js";
import { ApiError } from "../../middleware/error.middleware.js";
import { isValidObjectId, serializeId, toObjectId } from "../../utils/mongo.js";
import { createNotification } from "../notifications/notifications.service.js";

export async function createReview(reviewer, payload) {
  const orderId = String(payload?.orderId || "").trim();
  const rating = Number(payload?.rating);
  const comment = String(payload?.comment || "").trim();

  if (!isValidObjectId(orderId)) {
    throw new ApiError(400, "Valid orderId is required.");
  }
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new ApiError(400, "Rating must be an integer between 1 and 5.");
  }
  if (!comment) {
    throw new ApiError(400, "Please share a short review comment.");
  }

  const { orders, reviews } = getCollections();
  const order = await orders.findOne({ _id: toObjectId(orderId) });
  if (!order) {
    throw new ApiError(404, "Order not found.");
  }
  if (order.customerId !== reviewer.id) {
    throw new ApiError(403, "You can only review your own orders.");
  }
  if (order.status !== "delivered") {
    throw new ApiError(409, "Reviews are only allowed after an order is delivered.");
  }

  const existing = await reviews.findOne({ orderId });
  if (existing) {
    throw new ApiError(409, "You have already reviewed this order.");
  }

  const doc = {
    orderId,
    reviewerId: reviewer.id,
    reviewer: {
      name: reviewer.name,
      profileImage: reviewer.profileImage || "",
    },
    ownerId: order.ownerId,
    listingId: order.listingId,
    rating,
    comment: comment.slice(0, 1200),
    createdAt: new Date(),
  };

  const result = await reviews.insertOne(doc);

  await createNotification({
    userId: order.ownerId,
    title: "New review received",
    message: `${reviewer.name} left a ${rating}-star review on "${order.listingTitle}".`,
    type: "success",
    link: `/listings/${order.listingId}`,
  });

  return { id: String(result.insertedId), ...doc };
}

export async function getReviewsForListing(listingId) {
  if (!isValidObjectId(listingId)) {
    throw new ApiError(400, "Invalid listing id.");
  }
  const { reviews } = getCollections();
  const docs = await reviews
    .find({ listingId })
    .sort({ createdAt: -1 })
    .toArray();
  const avgRating = docs.length
    ? Number((docs.reduce((sum, r) => sum + Number(r.rating), 0) / docs.length).toFixed(1))
    : 0;
  return {
    reviews: docs.map(serializeId),
    avgRating,
    reviewCount: docs.length,
  };
}

export async function getReviewsForOwner(ownerId) {
  if (!isValidObjectId(ownerId)) {
    throw new ApiError(400, "Invalid owner id.");
  }
  const { reviews } = getCollections();
  const docs = await reviews
    .find({ ownerId })
    .sort({ createdAt: -1 })
    .toArray();
  const avgRating = docs.length
    ? Number((docs.reduce((sum, r) => sum + Number(r.rating), 0) / docs.length).toFixed(1))
    : 0;
  return {
    reviews: docs.map(serializeId),
    avgRating,
    reviewCount: docs.length,
  };
}

export async function listMyReviews(reviewerId) {
  const { reviews, listings } = getCollections();
  const docs = await reviews
    .find({ reviewerId: String(reviewerId) })
    .sort({ createdAt: -1 })
    .toArray();

  const listingIds = [...new Set(docs.map((d) => d.listingId).filter(isValidObjectId))];
  const listingDocs = listingIds.length
    ? await listings
        .find(
          { _id: { $in: listingIds.map(toObjectId) } },
          { projection: { title: 1, images: 1 } },
        )
        .toArray()
    : [];
  const listingMap = Object.fromEntries(
    listingDocs.map((l) => [
      String(l._id),
      { id: String(l._id), title: l.title || "", image: l.images?.[0] || "" },
    ]),
  );

  return docs.map((d) => ({
    ...serializeId(d),
    listing: listingMap[d.listingId] || null,
  }));
}

export async function listRecentTestimonials(limit = 3) {
  const safeLimit = Math.min(Math.max(1, Number(limit) || 3), 12);
  const { reviews, listings } = getCollections();
  const docs = await reviews
    .find({ rating: { $gte: 4 } })
    .sort({ createdAt: -1 })
    .limit(safeLimit)
    .toArray();

  const listingIds = [...new Set(docs.map((d) => d.listingId).filter(isValidObjectId))];
  const listingDocs = listingIds.length
    ? await listings
        .find(
          { _id: { $in: listingIds.map(toObjectId) } },
          { projection: { title: 1 } },
        )
        .toArray()
    : [];
  const listingMap = Object.fromEntries(
    listingDocs.map((l) => [String(l._id), l.title || "GearShare item"]),
  );

  return docs.map((d) => ({
    ...serializeId(d),
    listingTitle: listingMap[d.listingId] || "GearShare item",
  }));
}

export async function listAllReviews() {
  const { reviews } = getCollections();
  const docs = await reviews.find({}).sort({ createdAt: -1 }).toArray();
  return docs.map(serializeId);
}

export async function deleteReview(reviewId) {
  if (!isValidObjectId(reviewId)) {
    throw new ApiError(400, "Invalid review id.");
  }
  const { reviews } = getCollections();
  const result = await reviews.deleteOne({ _id: toObjectId(reviewId) });
  if (result.deletedCount === 0) {
    throw new ApiError(404, "Review not found.");
  }
  return { message: "Review deleted." };
}
