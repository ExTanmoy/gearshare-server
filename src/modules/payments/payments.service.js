import { getCollections, withTransaction } from "../../config/db.js";
import { getStripe } from "../../config/stripe.js";
import { env } from "../../config/env.js";
import { ApiError } from "../../middleware/error.middleware.js";
import { PUBLIC_LISTING_STATUSES } from "../../utils/constants.js";
import { isValidObjectId, serializeId, toObjectId } from "../../utils/mongo.js";
import { createNotification } from "../notifications/notifications.service.js";

function resolveAllowedOrigin(requestedOrigin) {
  const candidates = env.clientUrl || [];
  if (requestedOrigin && candidates.includes(requestedOrigin)) {
    return requestedOrigin.replace(/\/$/, "");
  }
  return (candidates[0] || "http://localhost:3000").replace(/\/$/, "");
}

function isStripeTransientError(err) {
  const type = String(err?.type || "");
  return (
    type === "StripeConnectionError" ||
    type === "StripeAPIError" ||
    type === "StripeRateLimitError" ||
    err?.code === "ECONNRESET" ||
    err?.code === "ETIMEDOUT"
  );
}

/**
 * Creates a Stripe Checkout Session purely from database-authoritative data.
 * Never trusts price, ownerId, customerEmail, or payment status from the client.
 * Accepts either an existing eligible { orderId } OR { listingId, shippingAddress, contactNumber, notes }.
 */
export async function createStripeCheckoutSession(buyer, payload = {}, requestOrigin = "") {
  const { orders, listings, payments } = getCollections();
  const stripe = getStripe();

  let order = null;
  let listing = null;

  if (payload?.orderId) {
    const orderId = String(payload.orderId).trim();
    if (!isValidObjectId(orderId)) {
      throw new ApiError(400, "Invalid order id.");
    }
    order = await orders.findOne({ _id: toObjectId(orderId), customerId: buyer.id });
    if (!order) {
      throw new ApiError(404, "Order not found.");
    }
    if (order.paymentStatus === "paid") {
      throw new ApiError(409, "This order has already been paid.");
    }
    if (["cancelled", "refunded"].includes(order.status)) {
      throw new ApiError(409, "This order is no longer eligible for payment.");
    }
    if (isValidObjectId(order.listingId)) {
      listing = await listings.findOne({ _id: toObjectId(order.listingId) });
    }
  } else if (payload?.listingId) {
    const listingId = String(payload.listingId).trim();
    const shippingAddress = String(payload.shippingAddress || "").trim();
    const contactNumber = String(payload.contactNumber || "").trim();
    const notes = String(payload.notes || "").trim();

    if (!isValidObjectId(listingId)) {
      throw new ApiError(400, "Valid listingId is required.");
    }
    if (!shippingAddress) {
      throw new ApiError(400, "Shipping address is required.");
    }

    listing = await listings.findOne({ _id: toObjectId(listingId) });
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
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new ApiError(400, "Listing has an invalid price.");
    }

    const orderDoc = {
      customerId: buyer.id,
      ownerId: listing.ownerId,
      listingId,
      listingTitle: listing.title,
      listingImage: Array.isArray(listing.images) ? listing.images[0] || "" : "",
      amount,
      currency: "bdt",
      status: "pending",
      paymentStatus: "unpaid",
      shippingAddress,
      contactNumber,
      notes,
      stripeSessionId: null,
      createdAt: now,
      updatedAt: now,
    };

    const inserted = await withTransaction(async (dbSession) => {
      const opts = dbSession ? { session: dbSession } : {};
      const res = await orders.insertOne(orderDoc, opts);
      await payments.insertOne(
        {
          orderId: String(res.insertedId),
          customerId: buyer.id,
          ownerId: listing.ownerId,
          transactionId: null,
          stripeSessionId: null,
          amount,
          currency: "bdt",
          method: "stripe",
          status: "pending",
          gatewayResponse: null,
          createdAt: now,
          updatedAt: now,
        },
        opts,
      );
      return res;
    });

    order = { _id: inserted.insertedId, ...orderDoc };

    await createNotification({
      userId: listing.ownerId,
      title: "New order received",
      message: `${buyer.name} placed an order for "${listing.title}".`,
      type: "info",
      link: "/dashboard/owner/sales",
    });
  } else {
    throw new ApiError(400, "Provide either orderId or listingId.");
  }

  const orderId = String(order._id);
  const amount = Number(order.amount);
  const currency = "bdt";
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new ApiError(400, "Invalid order amount.");
  }

  // Reuse an open Stripe session for the same order if still valid to avoid duplicates
  if (order.stripeSessionId) {
    try {
      const existingSession = await stripe.checkout.sessions.retrieve(order.stripeSessionId);
      if (existingSession.status === "open" && existingSession.url) {
        return {
          orderId,
          sessionId: existingSession.id,
          url: existingSession.url,
          reused: true,
        };
      }
      if (existingSession.payment_status === "paid") {
        // Already paid at Stripe; sync immediately
        await verifyStripePayment(buyer, { orderId, sessionId: existingSession.id });
        return {
          orderId,
          sessionId: existingSession.id,
          alreadyPaid: true,
          url: null,
        };
      }
    } catch {
      // Proceed to create a fresh session if old session cannot be retrieved
    }
  }

  const origin = resolveAllowedOrigin(requestOrigin);
  const productTitle = String(listing?.title || order.listingTitle || "GearShare Order").slice(0, 120);
  const productImage = listing?.images?.[0] || order.listingImage || "";

  let session;
  try {
    session = await stripe.checkout.sessions.create({
      mode: "payment",
      payment_method_types: ["card"],
      client_reference_id: orderId,
      ...(buyer.email ? { customer_email: buyer.email } : {}),
      line_items: [
        {
          price_data: {
            currency,
            product_data: {
              name: productTitle,
              description: "GearShare Marketplace Order",
              ...(productImage ? { images: [productImage] } : {}),
            },
            unit_amount: Math.round(amount * 100),
          },
          quantity: 1,
        },
      ],
      metadata: {
        orderId,
        listingId: String(order.listingId || ""),
        customerId: buyer.id,
        ownerId: String(order.ownerId || ""),
        customerEmail: buyer.email || "",
        productTitle,
        amount: String(amount),
        currency,
      },
      success_url: `${origin}/success?order_id=${encodeURIComponent(orderId)}&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/payment/${encodeURIComponent(orderId)}?canceled=true`,
    });
  } catch (err) {
    if (isStripeTransientError(err)) {
      throw new ApiError(503, "Stripe is temporarily unreachable. Please try again.");
    }
    throw new ApiError(502, err?.message || "Could not create Stripe Checkout session.");
  }

  const now = new Date();
  await withTransaction(async (dbSession) => {
    const opts = dbSession ? { session: dbSession } : {};
    await orders.updateOne(
      { _id: order._id },
      { $set: { stripeSessionId: session.id, currency, updatedAt: now } },
      opts,
    );
    await payments.updateOne(
      { orderId },
      {
        $set: {
          stripeSessionId: session.id,
          amount,
          currency,
          status: "pending",
          updatedAt: now,
        },
        $setOnInsert: {
          orderId,
          customerId: buyer.id,
          ownerId: order.ownerId,
          transactionId: null,
          method: "stripe",
          gatewayResponse: null,
          createdAt: now,
        },
      },
      { upsert: true, ...opts },
    );
  });

  return {
    orderId,
    sessionId: session.id,
    url: session.url,
    reused: false,
  };
}

/**
 * Verifies a Stripe Checkout Session directly against Stripe API (no webhooks).
 * Idempotent, validates ownership, amount, currency, metadata, and order status.
 */
export async function verifyStripePayment(user, { orderId, sessionId }) {
  if (!isValidObjectId(orderId)) {
    throw new ApiError(400, "Valid orderId is required.");
  }

  const { orders, payments, listings } = getCollections();
  const order = await orders.findOne({ _id: toObjectId(orderId) });
  if (!order) {
    throw new ApiError(404, "Order not found.");
  }
  if (user.role !== "admin" && order.customerId !== user.id) {
    throw new ApiError(403, "You do not have permission to verify this payment.");
  }

  // Idempotent guard: already paid orders do not re-process
  if (order.paymentStatus === "paid") {
    const existingPayment = await payments.findOne({ orderId });
    return {
      alreadyPaid: true,
      verified: true,
      paymentStatus: "paid",
      orderStatus: order.status,
      stripeStatus: "complete",
      payment: serializeId(existingPayment),
    };
  }

  const effectiveSessionId = String(sessionId || order.stripeSessionId || "").trim();
  if (!effectiveSessionId) {
    return {
      alreadyPaid: false,
      verified: false,
      paymentStatus: order.paymentStatus || "unpaid",
      orderStatus: order.status,
      stripeStatus: "not_started",
      message: "No Stripe Checkout session exists for this order yet.",
    };
  }

  const stripe = getStripe();
  let session;
  try {
    session = await stripe.checkout.sessions.retrieve(effectiveSessionId);
  } catch (err) {
    if (isStripeTransientError(err)) {
      throw new ApiError(
        503,
        "Unable to reach Stripe right now. Your payment status has not been changed — please retry.",
      );
    }
    throw new ApiError(400, "Invalid or unrecognized Stripe Checkout session ID.");
  }

  if (!session) {
    throw new ApiError(404, "Stripe Checkout session not found.");
  }

  // Verify session belongs to expected order & buyer
  const metaOrderId = session.metadata?.orderId || session.client_reference_id;
  if (metaOrderId !== orderId) {
    throw new ApiError(400, "Stripe session does not match this order.");
  }
  if (session.metadata?.customerId && session.metadata.customerId !== order.customerId) {
    throw new ApiError(403, "Stripe session customer mismatch.");
  }
  if (session.metadata?.listingId && session.metadata.listingId !== order.listingId) {
    throw new ApiError(400, "Stripe session listing reference mismatch.");
  }

  // Handle expired session cleanly
  if (session.status === "expired") {
    const now = new Date();
    await payments.updateOne(
      { orderId, status: "pending" },
      {
        $set: {
          status: "failed",
          stripeSessionId: session.id,
          gatewayResponse: {
            sessionId: session.id,
            status: session.status,
            paymentStatus: session.payment_status,
          },
          updatedAt: now,
        },
      },
    );
    return {
      alreadyPaid: false,
      verified: false,
      paymentStatus: "failed",
      orderStatus: order.status,
      stripeStatus: "expired",
      message: "This Checkout session has expired. You can start a new payment attempt.",
    };
  }

  // Incomplete / unpaid session — do NOT falsely mark failed or paid
  if (session.payment_status !== "paid") {
    return {
      alreadyPaid: false,
      verified: false,
      paymentStatus: order.paymentStatus || "unpaid",
      orderStatus: order.status,
      stripeStatus: session.status || "open",
      message: "Payment is still incomplete. You can retry checking status or complete checkout.",
    };
  }

  // Strict amount & currency validation against MongoDB authoritative order
  const expectedAmountCents = Math.round(Number(order.amount) * 100);
  const expectedCurrency = String(order.currency || "bdt").toLowerCase();
  const actualCurrency = String(session.currency || "").toLowerCase();

  if (Number(session.amount_total) !== expectedAmountCents) {
    throw new ApiError(400, "Payment amount mismatch detected. Contact support.");
  }
  if (actualCurrency !== expectedCurrency) {
    throw new ApiError(400, "Payment currency mismatch detected. Contact support.");
  }

  const transactionId =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.id;

  const now = new Date();

  const payment = await withTransaction(async (dbSession) => {
    const opts = dbSession ? { session: dbSession } : {};

    await payments.updateOne(
      { orderId },
      {
        $set: {
          transactionId,
          stripeSessionId: session.id,
          amount: Number(order.amount),
          currency: expectedCurrency,
          method: "stripe",
          status: "paid",
          gatewayResponse: {
            sessionId: session.id,
            status: session.status,
            paymentStatus: session.payment_status,
            currency: session.currency,
            amountTotal: session.amount_total,
          },
          paidAt: now,
          updatedAt: now,
        },
        $setOnInsert: {
          orderId,
          customerId: order.customerId,
          ownerId: order.ownerId,
          createdAt: now,
        },
      },
      { upsert: true, ...opts },
    );

    const updatedOrder = await orders.findOneAndUpdate(
      { _id: order._id, paymentStatus: { $ne: "paid" } },
      {
        $set: {
          paymentStatus: "paid",
          status: order.status === "pending" ? "confirmed" : order.status,
          stripeSessionId: session.id,
          paidAt: now,
          updatedAt: now,
        },
      },
      { returnDocument: "after", ...opts },
    );

    // Mark single-item listing as sold only if it is currently publicly available
    if (updatedOrder && isValidObjectId(order.listingId)) {
      await listings.updateOne(
        {
          _id: toObjectId(order.listingId),
          status: { $in: PUBLIC_LISTING_STATUSES },
        },
        { $set: { status: "sold", updatedAt: now } },
        opts,
      );
    }

    return payments.findOne({ orderId }, opts);
  });

  await Promise.all([
    createNotification({
      userId: order.customerId,
      title: "Payment confirmed",
      message: `Your payment for "${order.listingTitle}" succeeded. Your order is confirmed.`,
      type: "success",
      link: `/dashboard/customer/orders/${orderId}`,
    }),
    createNotification({
      userId: order.ownerId,
      title: "Order paid & confirmed",
      message: `Payment received for "${order.listingTitle}". Ready to ship!`,
      type: "success",
      link: "/dashboard/owner/sales",
    }),
  ]);

  return {
    alreadyPaid: false,
    verified: true,
    paymentStatus: "paid",
    orderStatus: "confirmed",
    stripeStatus: "complete",
    payment: serializeId(payment),
  };
}

// Keep alias export for backwards compatibility
export const confirmStripePayment = verifyStripePayment;

/**
 * Protected payment status check that synchronizes pending Stripe sessions when available.
 */
export async function getPaymentStatusForOrder(user, orderId) {
  if (!isValidObjectId(orderId)) {
    throw new ApiError(400, "Invalid order id.");
  }

  const { orders, payments } = getCollections();
  const order = await orders.findOne({ _id: toObjectId(orderId) });
  if (!order) {
    throw new ApiError(404, "Order not found.");
  }
  const allowed =
    user.role === "admin" ||
    order.customerId === user.id ||
    order.ownerId === user.id;
  if (!allowed) {
    throw new ApiError(403, "You do not have access to this payment status.");
  }

  // Attempt live sync against Stripe when still pending and session exists
  if (
    order.paymentStatus !== "paid" &&
    order.stripeSessionId &&
    (user.role === "admin" || order.customerId === user.id)
  ) {
    try {
      const synced = await verifyStripePayment(user, {
        orderId,
        sessionId: order.stripeSessionId,
      });
      return synced;
    } catch (err) {
      // Do not fail status endpoint or mutate status on transient Stripe errors
      const payment = await payments.findOne({ orderId });
      return {
        verified: false,
        paymentStatus: order.paymentStatus || "unpaid",
        orderStatus: order.status,
        stripeStatus: "sync_unavailable",
        message: err instanceof Error ? err.message : "Could not sync status right now.",
        payment: serializeId(payment),
      };
    }
  }

  const payment = await payments.findOne({ orderId });
  return {
    verified: order.paymentStatus === "paid",
    alreadyPaid: order.paymentStatus === "paid",
    paymentStatus: order.paymentStatus || "unpaid",
    orderStatus: order.status,
    stripeStatus: order.paymentStatus === "paid" ? "complete" : "pending",
    payment: serializeId(payment),
  };
}

export async function listAllPayments() {
  const { payments, users } = getCollections();
  const docs = await payments.find({}).sort({ createdAt: -1 }).toArray();

  const userIds = [
    ...new Set(
      docs.flatMap((d) => [d.customerId, d.ownerId]).filter(isValidObjectId),
    ),
  ];
  const userDocs = userIds.length
    ? await users
        .find(
          { _id: { $in: userIds.map(toObjectId) } },
          { projection: { name: 1, email: 1, businessName: 1 } },
        )
        .toArray()
    : [];
  const userMap = Object.fromEntries(
    userDocs.map((u) => [
      String(u._id),
      { id: String(u._id), name: u.name || "", email: u.email || "", businessName: u.businessName || "" },
    ]),
  );

  return docs.map((doc) => ({
    ...serializeId(doc),
    customer: userMap[doc.customerId] || null,
    owner: userMap[doc.ownerId] || null,
  }));
}

export async function listMyPayments(userId) {
  const { payments } = getCollections();
  const docs = await payments
    .find({ customerId: String(userId) })
    .sort({ createdAt: -1 })
    .toArray();
  return docs.map(serializeId);
}
