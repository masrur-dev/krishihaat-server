import express, { Router } from "express";
import { createRateLimiter } from "../../middlewares/rate-limit";

import {
  authenticate,
  authorize,
} from "../auth/auth.middleware";
import {
  createProduct,
  deleteProduct,
  getProductById,
  listMyProducts,
  listProducts,
  updateProduct,
  uploadProductImage,
} from "./product.controller";
import harvestBatchRoutes from "../harvest-batch/harvest-batch.routes";

const router = Router();
const productImageRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 12,
});

router.post(
  "/image",
  authenticate,
  authorize("operator"),
  productImageRateLimiter,
  express.raw({ type: ["image/jpeg", "image/png", "image/webp"], limit: "3mb" }),
  uploadProductImage
);

router.get("/", listProducts);
router.get(
  "/mine",
  authenticate,
  authorize("operator"),
  listMyProducts
);
router.use("/:productId/batches", harvestBatchRoutes);
router.get("/:id", getProductById);
router.post(
  "/",
  authenticate,
  authorize("operator"),
  createProduct
);
router.patch(
  "/:id",
  authenticate,
  authorize("operator"),
  updateProduct
);
router.delete(
  "/:id",
  authenticate,
  authorize("operator"),
  deleteProduct
);

export default router;
