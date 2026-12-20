import { Router } from "express";

import aiRoutes from "../modules/ai/ai.routes";
import dashboardRoutes from "../modules/dashboard/dashboard.routes";
import orderRoutes from "../modules/order/order.routes";
import paymentRoutes from "../modules/payment/payment.routes";
import productRoutes from "../modules/product/product.routes";
import statsRoutes from "../modules/stats/stats.routes";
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
router.use("/payments", paymentRoutes);
router.use("/stats", statsRoutes);
router.use("/ai", aiRoutes);
router.use("/dashboard", dashboardRoutes);

export default router;