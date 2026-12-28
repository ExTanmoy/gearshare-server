import { asyncHandler } from "../../middleware/error.middleware.js";
import { sendSuccess } from "../../utils/response.js";
import {
  createReview,
  deleteReview,
  getReviewsForListing,
  getReviewsForOwner,
  listAllReviews,
  listMyReviews,
  listRecentTestimonials,
} from "./reviews.service.js";

export const postReview = asyncHandler(async (req, res) => {
  const review = await createReview(req.user, req.body);
  sendSuccess(res, { message: "Thank you for your review.", review }, 201);
});

export const getListingReviews = asyncHandler(async (req, res) => {
  const data = await getReviewsForListing(req.params.listingId);
  sendSuccess(res, data);
});

export const getOwnerReviews = asyncHandler(async (req, res) => {
  const data = await getReviewsForOwner(req.params.ownerId);
  sendSuccess(res, data);
});

export const getMyReviews = asyncHandler(async (req, res) => {
  const reviews = await listMyReviews(req.user.id);
  sendSuccess(res, { reviews });
});

export const getRecentTestimonials = asyncHandler(async (req, res) => {
  const testimonials = await listRecentTestimonials(req.query.limit);
  sendSuccess(res, { testimonials });
});

export const getAdminReviews = asyncHandler(async (_req, res) => {
  const reviews = await listAllReviews();
  sendSuccess(res, { reviews });
});

export const removeReview = asyncHandler(async (req, res) => {
  const data = await deleteReview(req.params.id);
  sendSuccess(res, data);
});
