import { asyncHandler } from "../../middleware/error.middleware.js";
import { sendSuccess } from "../../utils/response.js";
import { findRelevantListingsForQuery } from "./aiAssistant.service.js";

export const getAssistantContext = asyncHandler(async (req, res) => {
  const q = req.query.q || req.body?.query || "";
  const data = await findRelevantListingsForQuery(q, 12);
  sendSuccess(res, data);
});
