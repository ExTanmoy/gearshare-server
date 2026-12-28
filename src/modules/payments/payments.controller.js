import { asyncHandler } from "../../middleware/error.middleware.js";
import { sendSuccess } from "../../utils/response.js";
import {
  createStripeCheckoutSession,
  getPaymentStatusForOrder,
  listAllPayments,
  listMyPayments,
  verifyStripePayment,
} from "./payments.service.js";

export const postCreateCheckoutSession = asyncHandler(async (req, res) => {
  const origin = req.headers.origin || "";
  const data = await createStripeCheckoutSession(req.user, req.body, origin);
  sendSuccess(res, data, 200);
});

export const postConfirmPayment = asyncHandler(async (req, res) => {
  const data = await verifyStripePayment(req.user, {
    orderId: req.body?.orderId,
    sessionId: req.body?.sessionId,
  });
  sendSuccess(res, {
    message:
      data.message ||
      (data.alreadyPaid ? "Payment already confirmed." : data.verified ? "Payment confirmed." : "Payment not completed yet."),
    ...data,
  });
});

export const getPaymentStatus = asyncHandler(async (req, res) => {
  const data = await getPaymentStatusForOrder(req.user, req.params.orderId);
  sendSuccess(res, data);
});

export const getAdminPayments = asyncHandler(async (_req, res) => {
  const payments = await listAllPayments();
  sendSuccess(res, { payments });
});

export const getMyPaymentList = asyncHandler(async (req, res) => {
  const payments = await listMyPayments(req.user.id);
  sendSuccess(res, { payments });
});
