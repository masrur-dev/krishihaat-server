import express, { Router } from "express";

import {
  authenticate,
  authorize,
} from "../auth/auth.middleware";
import { createRateLimiter } from "../../middlewares/rate-limit";
import {
  getCurrentUser,
  listUsers,
  updateCurrentUser,
  updateOperatorVerification,
  uploadProfilePhoto,
} from "./user.controller";

const router = Router();

const profilePhotoRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
});

router.post(
  "/avatar",
  profilePhotoRateLimiter,
  express.raw({
    type: ["image/jpeg", "image/png", "image/webp"],
    limit: "3mb",
  }),
  uploadProfilePhoto
);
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
