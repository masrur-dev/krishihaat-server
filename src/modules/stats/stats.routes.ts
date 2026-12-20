import { Router } from "express";

import { authenticate, authorize } from "../auth/auth.middleware";
import {
  getAdminStats,
  getPublicStats,
} from "./stats.controller";

const router = Router();

router.get("/public", getPublicStats);
router.get(
  "/admin",
  authenticate,
  authorize("admin"),
  getAdminStats
);

export default router;
