import { Router } from "express";
import { verifyToken } from "../../middleware/auth.middleware.js";
import {
  deleteWishlistItem,
  listWishlist,
  postWishlistItem,
} from "./wishlist.controller.js";

const router = Router();

router.use(verifyToken);
router.get("/", listWishlist);
router.post("/:listingId", postWishlistItem);
router.delete("/:listingId", deleteWishlistItem);

export default router;
