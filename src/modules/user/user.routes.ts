import { Router } from "express";

import { authenticate } from "../auth/auth.middleware";
import { getCurrentUser } from "./user.controller";

const router = Router();

router.get("/me", authenticate, getCurrentUser);

export default router;
