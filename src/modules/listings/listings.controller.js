import { asyncHandler } from "../../middleware/error.middleware.js";
import { sendSuccess } from "../../utils/response.js";
import {
  createListing,
  deleteListing,
  getListingById,
  listAdminListings,
  listFeaturedListings,
  listOwnerListings,
  listPublicListings,
  moderateListing,
  updateListing,
} from "./listings.service.js";

export const getPublicListings = asyncHandler(async (req, res) => {
  const data = await listPublicListings(req.query);
  sendSuccess(res, data);
});

export const getFeaturedListings = asyncHandler(async (req, res) => {
  const items = await listFeaturedListings(req.query.limit);
  sendSuccess(res, { items });
});

export const getListing = asyncHandler(async (req, res) => {
  const item = await getListingById(req.params.id, req.user || null);
  sendSuccess(res, { item });
});

export const getMyListings = asyncHandler(async (req, res) => {
  const items = await listOwnerListings(req.user.id);
  sendSuccess(res, { items });
});

export const getAdminListings = asyncHandler(async (req, res) => {
  const items = await listAdminListings({
    status: req.query.status,
    search: req.query.search,
    sort: req.query.sort,
  });
  sendSuccess(res, { items });
});

export const postListing = asyncHandler(async (req, res) => {
  const item = await createListing(req.user, req.body);
  sendSuccess(
    res,
    { message: "Listing submitted for admin approval.", item },
    201,
  );
});

export const patchListing = asyncHandler(async (req, res) => {
  const item = await updateListing(req.user, req.params.id, req.body);
  sendSuccess(res, { message: "Listing updated successfully.", item });
});

export const patchAdminListingStatus = asyncHandler(async (req, res) => {
  const item = await moderateListing(req.params.id, {
    status: req.body?.status,
    isFeatured: req.body?.isFeatured,
  });
  sendSuccess(res, { message: "Listing updated.", item });
});

export const removeListing = asyncHandler(async (req, res) => {
  const data = await deleteListing(req.user, req.params.id);
  sendSuccess(res, data);
});
