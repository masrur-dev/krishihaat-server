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
] as const;

export type TPaymentStatus =
  (typeof PAYMENT_STATUSES)[number];
