import { Router } from "express";

import {
  authenticate,
  authorize,
} from "../auth/auth.middleware";
import {
  getSslcommerzStatus,
  initiateSslcommerzPayment,
  listPaymentsAdmin,
  refundPaymentAdmin,
  sslcommerzCancel,
  sslcommerzFail,
  sslcommerzIpn,
  sslcommerzSuccess,
} from "./payment.controller";

const router = Router();

router.get("/sslcommerz/status", getSslcommerzStatus);
router.post(
  "/sslcommerz/initiate",
  authenticate,
  authorize("user"),
  initiateSslcommerzPayment
);
router.all("/sslcommerz/success", sslcommerzSuccess);
router.all("/sslcommerz/fail", sslcommerzFail);
router.all("/sslcommerz/cancel", sslcommerzCancel);
router.all("/sslcommerz/ipn", sslcommerzIpn);
router.get(
  "/",
  authenticate,
  authorize("admin"),
  listPaymentsAdmin
);
router.patch(
  "/:id/refund",
  authenticate,
  authorize("admin"),
  refundPaymentAdmin
);

export default router;
