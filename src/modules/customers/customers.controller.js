import { asyncHandler } from "../../middleware/error.middleware.js";
import { sendSuccess } from "../../utils/response.js";
import {
  listAllUsers,
  updateOwnerStatus,
  updateUserBanStatus,
  updateUserRole,
} from "./customers.service.js";

export const getUsers = asyncHandler(async (req, res) => {
  const users = await listAllUsers({
    search: req.query.search,
    role: req.query.role,
    status: req.query.status,
    ownerStatus: req.query.ownerStatus,
  });
  sendSuccess(res, { users });
});

export const patchUserRole = asyncHandler(async (req, res) => {
  const user = await updateUserRole(req.user.id, req.params.id, req.body?.role);
  sendSuccess(res, {
    message: `User role updated to ${user.role}.`,
    user,
  });
});

export const patchUserStatus = asyncHandler(async (req, res) => {
  const user = await updateUserBanStatus(req.user.id, req.params.id, {
    isBanned: req.body?.isBanned,
    status: req.body?.status,
  });
  sendSuccess(res, {
    message: user.isBanned ? "User account banned." : "User account restored.",
    user,
  });
});

export const patchOwnerStatus = asyncHandler(async (req, res) => {
  const user = await updateOwnerStatus(req.params.id, req.body?.ownerStatus);
  sendSuccess(res, {
    message: `Owner status updated to ${user.ownerStatus}.`,
    user,
  });
});
