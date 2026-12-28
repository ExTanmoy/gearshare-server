import { getCollections } from "../../config/db.js";
import { ApiError } from "../../middleware/error.middleware.js";
import {
  LISTING_CONDITIONS,
  LISTING_STATUSES,
  PUBLIC_LISTING_STATUSES,
  ROLES,
} from "../../utils/constants.js";
import {
  escapeRegex,
  isHttpUrl,
  isValidObjectId,
  serializeId,
  toObjectId,
} from "../../utils/mongo.js";
import { createNotification } from "../notifications/notifications.service.js";

async function hydrateListings(docs) {
  if (!docs.length) return [];
  const { categories, users, reviews, orders } = getCollections();

  const categoryIds = [...new Set(docs.map((d) => d.categoryId).filter(isValidObjectId))];
  const ownerIds = [...new Set(docs.map((d) => d.ownerId).filter(isValidObjectId))];
  const listingIds = docs.map((d) => String(d._id));

  const [categoryDocs, ownerDocs, reviewStats, salesStats] = await Promise.all([
    categoryIds.length
      ? categories.find({ _id: { $in: categoryIds.map(toObjectId) } }).toArray()
      : [],
    ownerIds.length
      ? users
          .find(
            { _id: { $in: ownerIds.map(toObjectId) } },
            { projection: { name: 1, email: 1, profileImage: 1, image: 1, businessName: 1, ownerStatus: 1 } },
          )
          .toArray()
      : [],
    reviews
      .aggregate([
        { $match: { listingId: { $in: listingIds } } },
        {
          $group: {
            _id: "$listingId",
            avgRating: { $avg: "$rating" },
            reviewCount: { $sum: 1 },
          },
        },
      ])
      .toArray(),
    orders
      .aggregate([
        {
          $match: {
            listingId: { $in: listingIds },
            status: { $nin: ["cancelled", "refunded"] },
          },
        },
        {
          $group: {
            _id: "$listingId",
            salesCount: { $sum: 1 },
            salesRevenue: {
              $sum: {
                $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0],
              },
            },
          },
        },
      ])
      .toArray(),
  ]);

  const catMap = Object.fromEntries(categoryDocs.map((c) => [String(c._id), serializeId(c)]));
  const ownerMap = Object.fromEntries(
    ownerDocs.map((u) => [
      String(u._id),
      {
        id: String(u._id),
        name: u.name || "",
        email: u.email || "",
        profileImage: u.profileImage || u.image || "",
        businessName: u.businessName || "",
        ownerStatus: u.ownerStatus || "none",
      },
    ]),
  );
  const ratingMap = Object.fromEntries(
    reviewStats.map((r) => [
      String(r._id),
      {
        avgRating: Number((r.avgRating || 0).toFixed(1)),
        reviewCount: Number(r.reviewCount || 0),
      },
    ]),
  );
  const salesMap = Object.fromEntries(
    salesStats.map((s) => [
      String(s._id),
      {
        salesCount: Number(s.salesCount || 0),
        salesRevenue: Number(s.salesRevenue || 0),
      },
    ]),
  );

  return docs.map((doc) => {
    const id = String(doc._id);
    const images = Array.isArray(doc.images) && doc.images.length ? doc.images : [];
    const category = catMap[doc.categoryId] || null;
    const owner = ownerMap[doc.ownerId] || doc.owner || null;
    const stats = ratingMap[id] || { avgRating: 0, reviewCount: 0 };
    const sales = salesMap[id] || { salesCount: 0, salesRevenue: 0 };

    return {
      ...serializeId(doc),
      images,
      primaryImage: images[0] || "",
      categoryName: category?.name || doc.categoryName || "Uncategorized",
      category,
      owner,
      rating: stats.avgRating,
      reviewCount: stats.reviewCount,
      salesCount: sales.salesCount,
      salesRevenue: sales.salesRevenue,
    };
  });
}

export async function listPublicListings(params = {}) {
  const page = Math.max(1, Number(params.page) || 1);
  const limit = Math.min(Math.max(1, Number(params.limit) || 12), 48);

  const query = {
    status: { $in: PUBLIC_LISTING_STATUSES },
  };

  if (params.search && String(params.search).trim()) {
    const regex = { $regex: escapeRegex(String(params.search).trim()), $options: "i" };
    query.$or = [
      { title: regex },
      { description: regex },
      { location: regex },
    ];
  }

  if (params.categoryId && params.categoryId !== "all" && isValidObjectId(params.categoryId)) {
    query.categoryId = params.categoryId;
  }

  if (params.condition && params.condition !== "all" && LISTING_CONDITIONS.includes(params.condition)) {
    query.condition = params.condition;
  }

  if (params.location && String(params.location).trim()) {
    query.location = { $regex: escapeRegex(String(params.location).trim()), $options: "i" };
  }

  if (params.minPrice || params.maxPrice) {
    query.price = {};
    if (params.minPrice !== undefined && params.minPrice !== "" && Number.isFinite(Number(params.minPrice))) {
      query.price.$gte = Number(params.minPrice);
    }
    if (params.maxPrice !== undefined && params.maxPrice !== "" && Number.isFinite(Number(params.maxPrice))) {
      query.price.$lte = Number(params.maxPrice);
    }
    if (Object.keys(query.price).length === 0) delete query.price;
  }

  if (params.featured === "true") {
    query.isFeatured = true;
  }

  let sortRule = { createdAt: -1 };
  if (params.sort === "price-asc") sortRule = { price: 1 };
  else if (params.sort === "price-desc") sortRule = { price: -1 };
  else if (params.sort === "popular" || params.sort === "views") sortRule = { views: -1, createdAt: -1 };

  const { listings } = getCollections();
  const [total, rawItems] = await Promise.all([
    listings.countDocuments(query),
    listings
      .find(query)
      .sort(sortRule)
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
  ]);

  const items = await hydrateListings(rawItems);

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return {
    items,
    pagination: {
      page,
      limit,
      total,
      pages: totalPages,
      totalPages,
      totalResults: total,
      pageSize: limit,
    },
  };
}

export async function listFeaturedListings(limit = 6) {
  const safeLimit = Math.min(Math.max(1, Number(limit) || 6), 12);
  const { listings } = getCollections();

  // Prioritize explicitly featured approved/active listings, then newest approved/active
  let items = await listings
    .find({ status: { $in: PUBLIC_LISTING_STATUSES }, isFeatured: true })
    .sort({ updatedAt: -1, createdAt: -1 })
    .limit(safeLimit)
    .toArray();

  if (items.length < safeLimit) {
    const excludeIds = items.map((i) => i._id);
    const fill = await listings
      .find({
        status: { $in: PUBLIC_LISTING_STATUSES },
        _id: { $nin: excludeIds },
      })
      .sort({ createdAt: -1 })
      .limit(safeLimit - items.length)
      .toArray();
    items = [...items, ...fill];
  }

  return hydrateListings(items);
}

export async function getListingById(listingId, viewer = null) {
  if (!isValidObjectId(listingId)) {
    throw new ApiError(400, "Invalid listing id.");
  }

  const { listings } = getCollections();
  const doc = await listings.findOne({ _id: toObjectId(listingId) });
  if (!doc) {
    throw new ApiError(404, "Listing not found.");
  }

  const isPublic = PUBLIC_LISTING_STATUSES.includes(doc.status);
  const isOwner = viewer && doc.ownerId === viewer.id;
  const isAdmin = viewer && viewer.role === ROLES.ADMIN;

  if (!isPublic && !isOwner && !isAdmin) {
    throw new ApiError(404, "Listing not found.");
  }

  // Track views for public visitors (do not inflate when owner/admin views own item)
  let viewCount = Number(doc.views || 0);
  if (isPublic && !isOwner && !isAdmin) {
    await listings.updateOne({ _id: doc._id }, { $inc: { views: 1 } });
    viewCount += 1;
  }

  const [hydrated] = await hydrateListings([{ ...doc, views: viewCount }]);
  return hydrated;
}

export async function createListing(ownerUser, payload) {
  const title = String(payload?.title || "").trim();
  const description = String(payload?.description || "").trim();
  const location = String(payload?.location || "").trim();
  const categoryId = String(payload?.categoryId || "").trim();
  const condition = String(payload?.condition || "").trim().toLowerCase();
  const price = Number(payload?.price);

  const rawImages = Array.isArray(payload?.images)
    ? payload.images
    : payload?.image
      ? [payload.image]
      : [];
  const images = rawImages
    .map((url) => String(url || "").trim())
    .filter((url) => isHttpUrl(url));

  if (!title || !description || !location || !categoryId) {
    throw new ApiError(400, "Title, description, category, and location are required.");
  }
  if (!isValidObjectId(categoryId)) {
    throw new ApiError(400, "Choose a valid category.");
  }
  if (!LISTING_CONDITIONS.includes(condition)) {
    throw new ApiError(400, "Condition must be new, like-new, used, or refurbished.");
  }
  if (!Number.isFinite(price) || price <= 0) {
    throw new ApiError(400, "Enter a valid positive price.");
  }
  if (images.length === 0) {
    throw new ApiError(400, "At least one valid image URL is required.");
  }

  const { categories, listings, users } = getCollections();
  const category = await categories.findOne({ _id: toObjectId(categoryId) });
  if (!category) {
    throw new ApiError(400, "Selected category does not exist.");
  }

  const now = new Date();
  const doc = {
    title,
    description,
    images: images.slice(0, 6),
    price,
    categoryId,
    categoryName: category.name,
    condition,
    location,
    ownerId: ownerUser.id,
    status: "pending",
    isFeatured: false,
    views: 0,
    createdAt: now,
    updatedAt: now,
  };

  const result = await listings.insertOne(doc);

  // Notify admins for listing approval
  const admins = await users.find({ role: ROLES.ADMIN }).project({ _id: 1 }).toArray();
  await Promise.all(
    admins.map((admin) =>
      createNotification({
        userId: String(admin._id),
        title: "New listing pending review",
        message: `"${title}" was submitted by ${ownerUser.name}.`,
        type: "info",
        link: "/dashboard/admin/listings",
      }),
    ),
  );

  const [hydrated] = await hydrateListings([{ _id: result.insertedId, ...doc }]);
  return hydrated;
}

export async function updateListing(user, listingId, payload) {
  if (!isValidObjectId(listingId)) {
    throw new ApiError(400, "Invalid listing id.");
  }

  const { listings, categories } = getCollections();
  const existing = await listings.findOne({ _id: toObjectId(listingId) });
  if (!existing) {
    throw new ApiError(404, "Listing not found.");
  }

  const isAdmin = user.role === ROLES.ADMIN;
  if (!isAdmin && existing.ownerId !== user.id) {
    throw new ApiError(403, "You can only edit your own listings.");
  }

  const updates = { updatedAt: new Date() };

  if (payload?.title !== undefined) {
    const title = String(payload.title).trim();
    if (!title) throw new ApiError(400, "Title cannot be empty.");
    updates.title = title;
  }
  if (payload?.description !== undefined) {
    const description = String(payload.description).trim();
    if (!description) throw new ApiError(400, "Description cannot be empty.");
    updates.description = description;
  }
  if (payload?.location !== undefined) {
    const location = String(payload.location).trim();
    if (!location) throw new ApiError(400, "Location cannot be empty.");
    updates.location = location;
  }
  if (payload?.price !== undefined) {
    const price = Number(payload.price);
    if (!Number.isFinite(price) || price <= 0) {
      throw new ApiError(400, "Price must be a positive number.");
    }
    updates.price = price;
  }
  if (payload?.condition !== undefined) {
    const condition = String(payload.condition).trim().toLowerCase();
    if (!LISTING_CONDITIONS.includes(condition)) {
      throw new ApiError(400, "Invalid listing condition.");
    }
    updates.condition = condition;
  }
  if (payload?.categoryId !== undefined) {
    if (!isValidObjectId(String(payload.categoryId))) {
      throw new ApiError(400, "Invalid category id.");
    }
    const cat = await categories.findOne({ _id: toObjectId(String(payload.categoryId)) });
    if (!cat) throw new ApiError(400, "Category not found.");
    updates.categoryId = String(payload.categoryId);
    updates.categoryName = cat.name;
  }
  if (payload?.images !== undefined) {
    const images = Array.isArray(payload.images)
      ? payload.images.map((u) => String(u || "").trim()).filter(isHttpUrl)
      : [];
    if (images.length === 0) {
      throw new ApiError(400, "Provide at least one valid image URL.");
    }
    updates.images = images.slice(0, 6);
  }

  // Only admins may change moderation status or featured flag
  if (isAdmin) {
    if (payload?.status !== undefined) {
      if (!LISTING_STATUSES.includes(payload.status)) {
        throw new ApiError(400, "Invalid listing status.");
      }
      updates.status = payload.status;
    }
    if (payload?.isFeatured !== undefined) {
      updates.isFeatured = Boolean(payload.isFeatured);
    }
  } else if (payload?.status === "active" && existing.status === "approved") {
    updates.status = "active";
  }

  const updated = await listings.findOneAndUpdate(
    { _id: existing._id },
    { $set: updates },
    { returnDocument: "after" },
  );
  const [hydrated] = await hydrateListings([updated]);
  return hydrated;
}

export async function deleteListing(user, listingId) {
  if (!isValidObjectId(listingId)) {
    throw new ApiError(400, "Invalid listing id.");
  }

  const { listings, orders, wishlist } = getCollections();
  const existing = await listings.findOne({ _id: toObjectId(listingId) });
  if (!existing) {
    throw new ApiError(404, "Listing not found.");
  }

  if (user.role !== ROLES.ADMIN && existing.ownerId !== user.id) {
    throw new ApiError(403, "You can only delete your own listings.");
  }

  const openOrders = await orders.countDocuments({
    listingId,
    status: { $in: ["pending", "confirmed", "shipped"] },
  });
  if (openOrders > 0) {
    throw new ApiError(
      409,
      "This listing has active orders and cannot be deleted yet.",
    );
  }

  const existingOrdersCount = await orders.countDocuments({ listingId });
  if (existingOrdersCount > 0) {
    // Preserve historical order references via soft-delete
    await listings.updateOne(
      { _id: existing._id },
      { $set: { status: "removed", isFeatured: false, deletedAt: new Date(), updatedAt: new Date() } },
    );
    await wishlist.deleteMany({ listingId });
    return { message: "Listing archived to preserve historical order records." };
  }

  await listings.deleteOne({ _id: existing._id });
  await wishlist.deleteMany({ listingId });
  return { message: "Listing deleted successfully." };
}

export async function listOwnerListings(ownerId) {
  const { listings } = getCollections();
  const docs = await listings
    .find({ ownerId: String(ownerId), status: { $ne: "removed" } })
    .sort({ createdAt: -1 })
    .toArray();
  return hydrateListings(docs);
}

export async function listAdminListings(params = {}) {
  const status = typeof params === "string" ? params : params?.status || "";
  const search = typeof params === "object" && params?.search ? String(params.search).trim() : "";
  const sort = typeof params === "object" && params?.sort ? String(params.sort) : "recent";

  const { listings } = getCollections();
  const query = {};
  if (status && status !== "all" && LISTING_STATUSES.includes(status)) {
    query.status = status;
  } else if (!status || status === "all") {
    query.status = { $ne: "removed" };
  }
  if (search) {
    const regex = { $regex: escapeRegex(search), $options: "i" };
    query.$or = [
      { title: regex },
      { description: regex },
      { categoryName: regex },
      { location: regex },
    ];
  }

  let sortRule = { createdAt: -1 };
  if (sort === "price-asc") sortRule = { price: 1 };
  else if (sort === "price-desc") sortRule = { price: -1 };
  else if (sort === "popular" || sort === "views") sortRule = { views: -1, createdAt: -1 };

  const docs = await listings.find(query).sort(sortRule).toArray();
  return hydrateListings(docs);
}

export async function moderateListing(listingId, { status, isFeatured }) {
  if (!isValidObjectId(listingId)) {
    throw new ApiError(400, "Invalid listing id.");
  }

  const updates = { updatedAt: new Date() };
  if (status !== undefined) {
    if (!LISTING_STATUSES.includes(status)) {
      throw new ApiError(400, "Invalid listing status.");
    }
    updates.status = status;
  }
  if (isFeatured !== undefined) {
    updates.isFeatured = Boolean(isFeatured);
  }

  const { listings } = getCollections();
  const updated = await listings.findOneAndUpdate(
    { _id: toObjectId(listingId) },
    { $set: updates },
    { returnDocument: "after" },
  );
  if (!updated) throw new ApiError(404, "Listing not found.");

  if (status) {
    await createNotification({
      userId: updated.ownerId,
      title: `Listing ${status}`,
      message: `Your listing "${updated.title}" status is now ${status}.`,
      type: status === "approved" || status === "active" ? "success" : "warning",
      link: "/dashboard/owner/listings",
    });
  }

  const [hydrated] = await hydrateListings([updated]);
  return hydrated;
}
