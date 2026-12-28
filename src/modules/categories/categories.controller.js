import { asyncHandler } from "../../middleware/error.middleware.js";
import { sendSuccess } from "../../utils/response.js";
import {
  createCategory,
  deleteCategory,
  listCategories,
  updateCategory,
} from "./categories.service.js";

export const getPublicCategories = asyncHandler(async (_req, res) => {
  const categories = await listCategories({ includeInactive: false });
  sendSuccess(res, { categories });
});

export const getAdminCategories = asyncHandler(async (_req, res) => {
  const categories = await listCategories({ includeInactive: true });
  sendSuccess(res, { categories });
});

export const postCategory = asyncHandler(async (req, res) => {
  const category = await createCategory(req.body);
  sendSuccess(res, { message: "Category created.", category }, 201);
});

export const patchCategory = asyncHandler(async (req, res) => {
  const category = await updateCategory(req.params.id, req.body);
  sendSuccess(res, { message: "Category updated.", category });
});

export const removeCategory = asyncHandler(async (req, res) => {
  const data = await deleteCategory(req.params.id);
  sendSuccess(res, data);
});
