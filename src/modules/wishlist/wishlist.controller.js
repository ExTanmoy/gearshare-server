import { asyncHandler } from "../../middleware/error.middleware.js";
import { sendSuccess } from "../../utils/response.js";
import {
  addToWishlist,
  getUserWishlist,
  removeFromWishlist,
} from "./wishlist.service.js";

export const listWishlist = asyncHandler(async (req, res) => {
  const items = await getUserWishlist(req.user.id);
  sendSuccess(res, { items });
});

export const postWishlistItem = asyncHandler(async (req, res) => {
  const data = await addToWishlist(req.user.id, req.params.listingId);
  sendSuccess(res, data, 201);
});

export const deleteWishlistItem = asyncHandler(async (req, res) => {
  const data = await removeFromWishlist(req.user.id, req.params.listingId);
  sendSuccess(res, data);
});
