import { asyncHandler } from "../../middleware/error.middleware.js";
import { sendSuccess } from "../../utils/response.js";
import { getProfileById, updateProfileById } from "./auth.service.js";

export const getMe = asyncHandler(async (req, res) => {
  const profile = await getProfileById(req.user.id);
  sendSuccess(res, { user: profile, profile });
});

export const updateProfile = asyncHandler(async (req, res) => {
  const profile = await updateProfileById(req.user.id, req.body);
  sendSuccess(res, {
    message: "Profile updated successfully.",
    user: profile,
    profile,
  });
});
