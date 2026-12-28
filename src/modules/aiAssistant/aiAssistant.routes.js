import { Router } from "express";
import { createRateLimiter } from "../../middleware/security.middleware.js";
import { getAssistantContext } from "./aiAssistant.controller.js";

const router = Router();

const assistantLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 45,
  message: "Too many assistant context requests. Please try again shortly.",
});

router.use(assistantLimiter);
router.get("/context", getAssistantContext);
router.post("/context", getAssistantContext);

export default router;
