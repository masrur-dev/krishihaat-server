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
] as const;

export type TPaymentMethod =
  (typeof PAYMENT_METHODS)[number];
