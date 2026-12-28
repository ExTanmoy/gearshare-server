import { asyncHandler } from "../../middleware/error.middleware.js";
import { sendSuccess } from "../../utils/response.js";
import {
  cancelCustomerOrder,
  createOrder,
  getOrderById,
  listAllOrders,
  listCustomerOrders,
  listOwnerOrders,
  markOrderDeliveredByBuyer,
  updateOrderStatusByAdmin,
  updateOrderStatusByOwner,
} from "./orders.service.js";

export const postOrder = asyncHandler(async (req, res) => {
  const order = await createOrder(req.user, req.body);
  sendSuccess(res, { message: "Order created successfully.", order }, 201);
});

export const getMyOrders = asyncHandler(async (req, res) => {
  const orders = await listCustomerOrders(req.user.id);
  sendSuccess(res, { orders });
});

export const getOwnerOrderList = asyncHandler(async (req, res) => {
  const orders = await listOwnerOrders(req.user.id);
  sendSuccess(res, { orders });
});

export const getAdminOrderList = asyncHandler(async (req, res) => {
  const orders = await listAllOrders({
    status: req.query.status,
    paymentStatus: req.query.paymentStatus,
    search: req.query.search,
    from: req.query.from,
    to: req.query.to,
  });
  sendSuccess(res, { orders });
});

export const getSingleOrder = asyncHandler(async (req, res) => {
  const order = await getOrderById(req.user, req.params.id);
  sendSuccess(res, { order });
});

export const cancelOrder = asyncHandler(async (req, res) => {
  const order = await cancelCustomerOrder(req.user, req.params.id);
  sendSuccess(res, { message: "Order cancelled.", order });
});

export const confirmDelivery = asyncHandler(async (req, res) => {
  const order = await markOrderDeliveredByBuyer(req.user, req.params.id);
  sendSuccess(res, { message: "Order marked as delivered.", order });
});

export const patchOwnerOrderStatus = asyncHandler(async (req, res) => {
  const order = await updateOrderStatusByOwner(
    req.user,
    req.params.id,
    req.body?.status,
  );
  sendSuccess(res, { message: `Order ${order.status}.`, order });
});

export const patchAdminOrderStatus = asyncHandler(async (req, res) => {
  const order = await updateOrderStatusByAdmin(req.params.id, {
    status: req.body?.status,
    paymentStatus: req.body?.paymentStatus,
  });
  sendSuccess(res, { message: "Order updated.", order });
});
