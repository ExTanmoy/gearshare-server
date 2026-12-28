import { getCollections } from "../../config/db.js";
import { getStripe } from "../../config/stripe.js";
import { ApiError } from "../../middleware/error.middleware.js";
import { isValidObjectId, serializeId, toObjectId } from "../../utils/mongo.js";
import { createNotification } from "../notifications/notifications.service.js";

export async function confirmStripePayment(user, { orderId, sessionId }) {
  if (!isValidObjectId(orderId) || !sessionId) {
    throw new ApiError(400, "Valid orderId and sessionId are required.");
  }

  const { orders, payments, listings } = getCollections();
  const order = await orders.findOne({
    _id: toObjectId(orderId),
    customerId: user.id,
  });
  if (!order) {
    throw new ApiError(404, "Order not found.");
  }

  // Idempotent guard: already paid orders do not re-process
  if (order.paymentStatus === "paid") {
    const existingPayment = await payments.findOne({ orderId });
    return {
      alreadyPaid: true,
      paymentStatus: "paid",
      orderStatus: order.status,
      payment: serializeId(existingPayment),
    };
  }

  const stripe = getStripe();
  const session = await stripe.checkout.sessions.retrieve(sessionId);

  if (
    session.payment_status !== "paid" ||
    session.metadata?.orderId !== orderId
  ) {
    throw new ApiError(400, "Payment has not been completed for this order.");
  }

  const transactionId =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.id;

  const now = new Date();

  await payments.updateOne(
    { orderId },
    {
      $set: {
        transactionId,
        amount: Number(order.amount),
        method: "stripe",
        status: "paid",
        gatewayResponse: {
          sessionId: session.id,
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
    { upsert: true },
  );

  await orders.updateOne(
    { _id: order._id },
    {
      $set: {
        paymentStatus: "paid",
        status: order.status === "pending" ? "confirmed" : order.status,
        paidAt: now,
        updatedAt: now,
      },
    },
  );

  // Mark single-item listing as sold so it cannot be purchased twice
  if (isValidObjectId(order.listingId)) {
    await listings.updateOne(
      { _id: toObjectId(order.listingId) },
      { $set: { status: "sold", updatedAt: now } },
    );
  }

  await Promise.all([
    createNotification({
      userId: order.customerId,
      title: "Payment confirmed",
      message: `Your payment for "${order.listingTitle}" succeeded. Your order is confirmed.`,
      type: "success",
      link: "/dashboard/customer/orders",
    }),
    createNotification({
      userId: order.ownerId,
      title: "Order paid & confirmed",
      message: `Payment received for "${order.listingTitle}". Ready to ship!`,
      type: "success",
      link: "/dashboard/owner/orders",
    }),
  ]);

  const payment = await payments.findOne({ orderId });
  return {
    alreadyPaid: false,
    paymentStatus: "paid",
    orderStatus: "confirmed",
    payment: serializeId(payment),
  };
}

export async function listAllPayments() {
  const { payments } = getCollections();
  const docs = await payments.find({}).sort({ createdAt: -1 }).toArray();
  return docs.map(serializeId);
}

export async function listMyPayments(userId) {
  const { payments } = getCollections();
  const docs = await payments
    .find({ customerId: String(userId) })
    .sort({ createdAt: -1 })
    .toArray();
  return docs.map(serializeId);
}
