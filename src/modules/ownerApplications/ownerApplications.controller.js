import { asyncHandler } from "../../middleware/error.middleware.js";
import { sendSuccess } from "../../utils/response.js";
import {
  getMyOwnerApplications,
  listOwnerApplications,
  reviewOwnerApplication,
  submitOwnerApplication,
} from "./ownerApplications.service.js";

export const createApplication = asyncHandler(async (req, res) => {
  const application = await submitOwnerApplication(req.user, req.body);
  sendSuccess(
    res,
    { message: "Owner application submitted for review.", application },
    201,
  );
});

export const getMyApplications = asyncHandler(async (req, res) => {
  const applications = await getMyOwnerApplications(req.user.id);
  sendSuccess(res, { applications });
});

export const getAllApplications = asyncHandler(async (req, res) => {
  const applications = await listOwnerApplications(req.query.status);
  sendSuccess(res, { applications });
});

export const patchApplicationStatus = asyncHandler(async (req, res) => {
  const application = await reviewOwnerApplication(req.user, req.params.id, {
    status: req.body?.status,
    rejectionReason: req.body?.rejectionReason,
  });
  sendSuccess(res, {
    message: `Application ${application.status}.`,
    application,
  });
});
