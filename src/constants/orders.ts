export const ORDER_STATUSES = [
  "pending",
  "confirmed",
  "delivered",
  "cancelled",
] as const;

export type TOrderStatus =
  (typeof ORDER_STATUSES)[number];

export const PAYMENT_METHODS = [
  "cash_on_delivery",
  "sslcommerz",
] as const;

export type TPaymentMethod =
  (typeof PAYMENT_METHODS)[number];

export const PAYMENT_STATUSES = [
  "not_required",
  "pending",
  "paid",
  "failed",
  "refund_pending",
  "refunded",
] as const;

export type TPaymentStatus =
  (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_RECORD_STATUSES = [
  "pending",
  "paid",
  "failed",
  "cancelled",
  "refund_pending",
  "refunded",
] as const;

export type TPaymentRecordStatus =
  (typeof PAYMENT_RECORD_STATUSES)[number];
