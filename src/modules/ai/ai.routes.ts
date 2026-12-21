import { Router } from "express";

import {
  authenticate,
  authorize,
} from "../auth/auth.middleware";
import { createRateLimiter } from "../../middlewares/rate-limit";
import {
  generateProductDescription,
  getAssistantReply,
  getHarvestAdvisory,
  streamAssistantReply,
} from "./ai.controller";

const router = Router();

const aiRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
});

router.post(
  "/advisory",
  authenticate,
  authorize("operator"),
  aiRateLimiter,
  getHarvestAdvisory
);
router.post(
  "/assistant",
  authenticate,
  aiRateLimiter,
  getAssistantReply
);
router.post(
  "/assistant/stream",
  authenticate,
  aiRateLimiter,
  streamAssistantReply
);
router.post(
  "/product-description",
  authenticate,
  authorize("operator"),
  aiRateLimiter,
  generateProductDescription
);

export default router;
