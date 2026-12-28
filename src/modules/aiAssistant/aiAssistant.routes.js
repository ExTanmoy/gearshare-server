import { Router } from "express";
import { getAssistantContext } from "./aiAssistant.controller.js";

const router = Router();

router.get("/context", getAssistantContext);
router.post("/context", getAssistantContext);

export default router;
