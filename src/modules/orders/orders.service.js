import { getCollections, withTransaction } from "../../config/db.js";
import { ApiError } from "../../middleware/error.middleware.js";
import {
  ORDER_STATUSES,
  PUBLIC_LISTING_STATUSES,
  ROLES,
} from "../../utils/constants.js";
import { escapeRegex, isValidObjectId, serializeId, toObjectId } from "../../utils/mongo.js";
import { createNotification } from "../notifications/notifications.service.js";

const ALLOWED_OWNER_TRANSITIONS = Object.freeze({
  pending: ["confirmed", "cancelled"],
  confirmed: ["shipped", "cancelled"],
  shipped: ["delivered"],
  delivered: [],
  cancelled: [],
  refunded: [],
});

function buildStatusUpdates(existingOrder, status, now) {
  const updates = { status, updatedAt: now };
  if (status === "shipped") {
    updates.shippedAt = now;
  }
  if (status === "delivered") {
    updates.deliveredAt = now;
    // Keep timeline dates ordered/complete even for legacy orders missing shippedAt.
    if (!existingOrder?.shippedAt) updates.shippedAt = now;
  }
  return updates;
}

async function hydrateOrders(docs) {
  if (!docs.length) return [];
  const { listings, users, reviews } = getCollections();

  const listingIds = [...new Set(docs.map((d) => d.listingId).filter(isValidObjectId))];
  const userIds = [
    ...new Set(
      docs.flatMap((d) => [d.customerId, d.ownerId]).filter(isValidObjectId),
    ),
  ];
  const orderIds = docs.map((d) => String(d._id));

  const [listingDocs, userDocs, reviewDocs] = await Promise.all([
    listingIds.length
      ? listings.find({ _id: { $in: listingIds.map(toObjectId) } }).toArray()
      : [],
    userIds.length
      ? users
          .find(
            { _id: { $in: userIds.map(toObjectId) } },
            { projection: { name: 1, email: 1, profileImage: 1, image: 1, businessName: 1 } },
          )
          .toArray()
      : [],
    orderIds.length
      ? reviews.find({ orderId: { $in: orderIds } }).toArray()
      : [],
  ]);

  const listingMap = Object.fromEntries(listingDocs.map((l) => [String(l._id), serializeId(l)]));
  const userMap = Object.fromEntries(
    userDocs.map((u) => [
      String(u._id),
      {
        id: String(u._id),
        name: u.name || "",
        email: u.email || "",
        profileImage: u.profileImage || u.image || "",
        businessName: u.businessName || "",
      },
    ]),
  );
  const reviewMap = Object.fromEntries(reviewDocs.map((r) => [r.orderId, serializeId(r)]));

  return docs.map((doc) => {
    const id = String(doc._id);
    const listing = listingMap[doc.listingId] || null;
    return {
      ...serializeId(doc),
      listingTitle: listing?.title || doc.listingTitle || "Listing",
      listingImage: listing?.images?.[0] || doc.listingImage || "",
      listing,
      customer: userMap[doc.customerId] || doc.customer || null,
      owner: userMap[doc.ownerId] || doc.owner || null,
      review: reviewMap[id] || null,
    };
  });
}

export async function createOrder(buyer, payload) {
  const listingId = String(payload?.listingId || "").trim();
  const shippingAddress = String(payload?.shippingAddress || "").trim();
  const contactNumber = String(payload?.contactNumber || "").trim();
  const notes = String(payload?.notes || "").trim();

  if (!isValidObjectId(listingId)) {
    throw new ApiError(400, "Valid listingId is required.");
  }
  if (!shippingAddress) {
    throw new ApiError(400, "Shipping address is required.");
  }

  const { listings, orders, payments } = getCollections();
  const listing = await listings.findOne({ _id: toObjectId(listingId) });
  if (!listing) {
    throw new ApiError(404, "Listing not found.");
  }
  if (!PUBLIC_LISTING_STATUSES.includes(listing.status)) {
    throw new ApiError(409, "This listing is no longer available for purchase.");
  }
  if (listing.ownerId === buyer.id) {
    throw new ApiError(400, "You cannot purchase your own listing.");
  }

  const now = new Date();
  const amount = Number(listing.price);
  const orderDoc = {
    customerId: buyer.id,
    ownerId: listing.ownerId,
    listingId,
    listingTitle: listing.title,
    listingImage: Array.isArray(listing.images) ? listing.images[0] || "" : "",
    amount,
    status: "pending",
    paymentStatus: "unpaid",
    shippingAddress,
    contactNumber,
    notes,
    createdAt: now,
    updatedAt: now,
  };

  const result = await withTransaction(async (session) => {
    const opts = session ? { session } : {};
    const inserted = await orders.insertOne(orderDoc, opts);
    const orderId = String(inserted.insertedId);

    // Create initial pending payment record (unique index on orderId prevents duplicates)
    await payments.insertOne(
      {
        orderId,
        customerId: buyer.id,
        ownerId: listing.ownerId,
        transactionId: null,
        amount,
        method: "stripe",
        status: "pending",
        gatewayResponse: null,
        createdAt: now,
        updatedAt: now,
      },
      opts,
    );

    return inserted;
  });

  await createNotification({
    userId: listing.ownerId,
    title: "New order received",
    message: `${buyer.name} placed an order for "${listing.title}".`,
    type: "info",
    link: "/dashboard/owner/sales",
  });

  const [hydrated] = await hydrateOrders([{ _id: result.insertedId, ...orderDoc }]);
  return hydrated;
}

export async function listCustomerOrders(customerId) {
  const { orders } = getCollections();
  const docs = await orders
    .find({ customerId: String(customerId) })
    .sort({ createdAt: -1 })
    .toArray();
  return hydrateOrders(docs);
}

export async function listOwnerOrders(ownerId) {
  const { orders } = getCollections();
  const docs = await orders
    .find({ ownerId: String(ownerId) })
    .sort({ createdAt: -1 })
    .toArray();
  return hydrateOrders(docs);
}

export async function listAllOrders(params = {}) {
  const status = typeof params === "string" ? params : params?.status || "";
  const paymentStatus = typeof params === "object" ? params?.paymentStatus || "" : "";
  const search = typeof params === "object" && params?.search ? String(params.search).trim() : "";
  const from = typeof params === "object" ? params?.from : "";
  const to = typeof params === "object" ? params?.to : "";

  const { orders, users } = getCollections();
  const query = {};
  if (status && status !== "all" && ORDER_STATUSES.includes(status)) {
    query.status = status;
  }
  if (paymentStatus && paymentStatus !== "all" && ["unpaid", "paid", "failed", "refunded"].includes(paymentStatus)) {
    query.paymentStatus = paymentStatus;
  }
  if (from || to) {
    query.createdAt = {};
    if (from) {
      const fromDate = new Date(from);
      if (!Number.isNaN(fromDate.getTime())) query.createdAt.$gte = fromDate;
    }
    if (to) {
      const toDate = new Date(to);
      if (!Number.isNaN(toDate.getTime())) {
        toDate.setHours(23, 59, 59, 999);
        query.createdAt.$lte = toDate;
      }
    }
    if (Object.keys(query.createdAt).length === 0) delete query.createdAt;
  }
  if (search) {
    const orClauses = [
      { listingTitle: { $regex: escapeRegex(search), $options: "i" } },
    ];
    if (isValidObjectId(search)) {
      orClauses.push({ _id: toObjectId(search) });
    }
    const matchingUsers = await users
      .find(
        {
          $or: [
            { name: { $regex: escapeRegex(search), $options: "i" } },
            { email: { $regex: escapeRegex(search), $options: "i" } },
          ],
        },
        { projection: { _id: 1 } },
      )
      .toArray();
    if (matchingUsers.length > 0) {
      orClauses.push({
        customerId: { $in: matchingUsers.map((u) => String(u._id)) },
      });
    }
    query.$or = orClauses;
  }

  const docs = await orders.find(query).sort({ createdAt: -1 }).toArray();
  return hydrateOrders(docs);
}

export async function getOrderById(user, orderId) {
  if (!isValidObjectId(orderId)) {
    throw new ApiError(400, "Invalid order id.");
  }
  const { orders } = getCollections();
  const doc = await orders.findOne({ _id: toObjectId(orderId) });
  if (!doc) {
    throw new ApiError(404, "Order not found.");
  }

  const allowed =
    user.role === ROLES.ADMIN ||
    doc.customerId === user.id ||
    doc.ownerId === user.id;
  if (!allowed) {
    throw new ApiError(403, "You do not have access to this order.");
  }

  const [hydrated] = await hydrateOrders([doc]);
  return hydrated;
}

export async function cancelCustomerOrder(user, orderId) {
  if (!isValidObjectId(orderId)) {
    throw new ApiError(400, "Invalid order id.");
  }
  const { orders } = getCollections();
  const order = await orders.findOne({ _id: toObjectId(orderId) });
  if (!order) throw new ApiError(404, "Order not found.");
  if (order.customerId !== user.id) {
    throw new ApiError(403, "You can only cancel your own orders.");
  }

  const updated = await orders.findOneAndUpdate(
    { _id: order._id, customerId: user.id, status: "pending" },
    { $set: { status: "cancelled", updatedAt: new Date() } },
    { returnDocument: "after" },
  );
  if (!updated) {
    throw new ApiError(409, "Only pending orders can be cancelled.");
  }

  await createNotification({
    userId: order.ownerId,
    title: "Order cancelled",
    message: `An order for "${order.listingTitle}" was cancelled by the buyer.`,
    type: "warning",
    link: "/dashboard/owner/sales",
  });

  const [hydrated] = await hydrateOrders([updated]);
  return hydrated;
}

export async function markOrderDeliveredByBuyer(user, orderId) {
  if (!isValidObjectId(orderId)) {
    throw new ApiError(400, "Invalid order id.");
  }
  const { orders } = getCollections();
  const order = await orders.findOne({ _id: toObjectId(orderId) });
  if (!order) throw new ApiError(404, "Order not found.");
  if (order.customerId !== user.id) {
    throw new ApiError(403, "You can only confirm delivery for your own order.");
  }

  const now = new Date();
  const updates = buildStatusUpdates(order, "delivered", now);
  const updated = await orders.findOneAndUpdate(
    { _id: order._id, customerId: user.id, status: "shipped" },
    { $set: updates },
    { returnDocument: "after" },
  );
  if (!updated) {
    throw new ApiError(
      409,
      "Order must be shipped by the owner before delivery can be confirmed.",
    );
  }

  await createNotification({
    userId: order.ownerId,
    title: "Order marked delivered",
    message: `The buyer confirmed delivery for "${order.listingTitle}".`,
    type: "success",
    link: "/dashboard/owner/sales",
  });

  const [hydrated] = await hydrateOrders([updated]);
  return hydrated;
}

export async function updateOrderStatusByOwner(user, orderId, status) {
  if (!isValidObjectId(orderId)) {
    throw new ApiError(400, "Invalid order id.");
  }
  if (!["confirmed", "shipped", "delivered", "cancelled"].includes(status)) {
    throw new ApiError(400, "Invalid order status transition.");
  }

  const { orders } = getCollections();
  const order = await orders.findOne({ _id: toObjectId(orderId) });
  if (!order) throw new ApiError(404, "Order not found.");
  if (order.ownerId !== user.id) {
    throw new ApiError(403, "You can only update orders for your own listings.");
  }

  const allowedNext = ALLOWED_OWNER_TRANSITIONS[order.status] || [];
  if (!allowedNext.includes(status)) {
    throw new ApiError(
      409,
      `Cannot transition order from "${order.status}" to "${status}".`,
    );
  }

  const now = new Date();
  const updates = buildStatusUpdates(order, status, now);

  const updated = await orders.findOneAndUpdate(
    { _id: order._id, ownerId: user.id, status: order.status },
    { $set: updates },
    { returnDocument: "after" },
  );
  if (!updated) {
    throw new ApiError(409, "Order status was modified by another request. Please refresh.");
  }

  await createNotification({
    userId: order.customerId,
    title: `Order ${status}`,
    message: `Your order for "${order.listingTitle}" is now ${status}.`,
    type: status === "cancelled" ? "warning" : "success",
    link: `/dashboard/customer/orders/${orderId}`,
  });

  const [hydrated] = await hydrateOrders([updated]);
  return hydrated;
}

export async function updateOrderStatusByAdmin(orderId, { status, paymentStatus }) {
  if (!isValidObjectId(orderId)) {
    throw new ApiError(400, "Invalid order id.");
  }
  if (status !== undefined && !ORDER_STATUSES.includes(status)) {
    throw new ApiError(400, "Invalid order status.");
  }
  if (
    paymentStatus !== undefined &&
    !["unpaid", "paid", "failed", "refunded"].includes(paymentStatus)
  ) {
    throw new ApiError(400, "Invalid payment status.");
  }

  const now = new Date();
  const { orders, payments } = getCollections();
  const updated = await withTransaction(async (session) => {
    const opts = session ? { session } : {};
    const existing = await orders.findOne({ _id: toObjectId(orderId) }, opts);
    if (!existing) throw new ApiError(404, "Order not found.");

    const updates = { updatedAt: now };
    if (status !== undefined) {
      Object.assign(updates, buildStatusUpdates(existing, status, now));
    }
    if (paymentStatus !== undefined) {
      updates.paymentStatus = paymentStatus;
    }

    const doc = await orders.findOneAndUpdate(
      { _id: toObjectId(orderId) },
      { $set: updates },
      { returnDocument: "after", ...opts },
    );
    if (!doc) throw new ApiError(404, "Order not found.");

    if (status === "refunded" || paymentStatus === "refunded") {
      await payments.updateOne(
        { orderId },
        { $set: { status: "refunded", updatedAt: now } },
        opts,
      );
    }
    return doc;
  });

  await createNotification({
    userId: updated.customerId,
    title: "Order status updated",
    message: `Your order for "${updated.listingTitle}" was updated to ${updated.status}.`,
    type: "info",
    link: `/dashboard/customer/orders/${orderId}`,
  });

  const [hydrated] = await hydrateOrders([updated]);
  return hydrated;
}
