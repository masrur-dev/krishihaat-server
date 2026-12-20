import { Router } from "express";

import {
  authenticate,
  authorize,
} from "../auth/auth.middleware";
import {
  createHarvestBatch,
  deleteHarvestBatch,
  listHarvestBatches,
  updateHarvestBatch,
} from "./harvest-batch.controller";

const router = Router({ mergeParams: true });

router.get(
  "/",
  authenticate,
  authorize("operator", "admin"),
  listHarvestBatches
);
router.post(
  "/",
  authenticate,
  authorize("operator"),
  createHarvestBatch
);
router.patch(
  "/:batchId",
  authenticate,
  authorize("operator"),
  updateHarvestBatch
);
router.delete(
  "/:batchId",
  authenticate,
  authorize("operator"),
  deleteHarvestBatch
);

export default router;
