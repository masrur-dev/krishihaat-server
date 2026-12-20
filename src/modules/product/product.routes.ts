import { Router } from "express";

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
} from "./product.controller";
import harvestBatchRoutes from "../harvest-batch/harvest-batch.routes";

const router = Router();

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
