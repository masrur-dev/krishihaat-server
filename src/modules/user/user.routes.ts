import { Router } from "express";

import {
  authenticate,
  authorize,
} from "../auth/auth.middleware";
import {
  getCurrentUser,
  listUsers,
  updateCurrentUser,
  updateOperatorVerification,
} from "./user.controller";

const router = Router();

router.get("/me", authenticate, getCurrentUser);
router.patch("/me", authenticate, updateCurrentUser);
router.get(
  "/",
  authenticate,
  authorize("admin"),
  listUsers
);
router.patch(
  "/:id/verify",
  authenticate,
  authorize("admin"),
  updateOperatorVerification
);

export default router;
