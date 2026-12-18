import { Router } from "express";

import {
  authenticate,
  authorize,
} from "../auth/auth.middleware";
import {
  createOrder,
  getOrderById,
  listIncomingOrders,
  listMyOrders,
  listOrdersAdmin,
  updateOrderStatus,
} from "./order.controller";

const router = Router();

router.post(
  "/",
  authenticate,
  authorize("user"),
  createOrder
);
router.get(
  "/my",
  authenticate,
  authorize("user"),
  listMyOrders
);
router.get(
  "/incoming",
  authenticate,
  authorize("operator"),
  listIncomingOrders
);
router.get(
  "/",
  authenticate,
  authorize("admin"),
  listOrdersAdmin
);
router.get("/:id", authenticate, getOrderById);
router.patch(
  "/:id/status",
  authenticate,
  updateOrderStatus
);

export default router;
