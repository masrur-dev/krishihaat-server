import { Router } from "express";

import { authenticate, authorize } from "../auth/auth.middleware";
import {
  getAdminDashboard,
  getBuyerDashboard,
  getOperatorDashboard,
} from "./dashboard.controller";

const router = Router();

router.use(authenticate);

router.get("/buyer", authorize("user"), getBuyerDashboard);
router.get("/operator", authorize("operator"), getOperatorDashboard);
router.get("/admin", authorize("admin"), getAdminDashboard);

export default router;
