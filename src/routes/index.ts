import { Router } from "express";

import dashboardRoutes from "../modules/dashboard/dashboard.routes";
import orderRoutes from "../modules/order/order.routes";
import productRoutes from "../modules/product/product.routes";
import userRoutes from "../modules/user/user.routes";

const router = Router();

router.get("/health", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "KrishiHaat API is healthy",
  });
});

router.use("/users", userRoutes);
router.use("/products", productRoutes);
router.use("/orders", orderRoutes);
router.use("/dashboard", dashboardRoutes);

export default router;