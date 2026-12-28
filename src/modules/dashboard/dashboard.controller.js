import { asyncHandler } from "../../middleware/error.middleware.js";
import { sendSuccess } from "../../utils/response.js";
import {
  getAdminDashboard,
  getCustomerDashboard,
  getOwnerDashboard,
} from "./dashboard.service.js";

export const customerStats = asyncHandler(async (req, res) => {
  const analytics = await getCustomerDashboard(req.user.id);
  sendSuccess(res, { analytics });
});

export const ownerStats = asyncHandler(async (req, res) => {
  const analytics = await getOwnerDashboard(req.user.id);
  sendSuccess(res, { analytics });
});

export const adminStats = asyncHandler(async (_req, res) => {
  const analytics = await getAdminDashboard();
  sendSuccess(res, { analytics });
});
