import { asyncHandler } from "../../middleware/error.middleware.js";
import { sendSuccess } from "../../utils/response.js";
import {
  confirmStripePayment,
  listAllPayments,
  listMyPayments,
} from "./payments.service.js";

export const postConfirmPayment = asyncHandler(async (req, res) => {
  const data = await confirmStripePayment(req.user, {
    orderId: req.body?.orderId,
    sessionId: req.body?.sessionId,
  });
  sendSuccess(res, {
    message: data.alreadyPaid ? "Payment already confirmed." : "Payment confirmed.",
    ...data,
  });
});

export const getAdminPayments = asyncHandler(async (_req, res) => {
  const payments = await listAllPayments();
  sendSuccess(res, { payments });
});

export const getMyPaymentList = asyncHandler(async (req, res) => {
  const payments = await listMyPayments(req.user.id);
  sendSuccess(res, { payments });
});
