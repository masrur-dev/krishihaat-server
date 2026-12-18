import { z } from "zod";
import { isValidObjectId } from "mongoose";

import {
  ORDER_STATUSES,
  PAYMENT_METHODS,
} from "../../constants/orders";

export const createOrderSchema = z
  .object({
    productId: z
      .string()
      .trim()
      .refine(
        (value) => isValidObjectId(value),
        "Invalid product id"
      ),

    quantity: z
      .number({
        error: "Quantity must be a number",
      })
      .finite("Quantity must be a valid number")
      .positive("Quantity must be greater than 0")
      .max(1_000_000, "Quantity is too high"),

    deliveryAddress: z
      .string()
      .trim()
      .min(5, "Delivery address is too short")
      .max(300, "Delivery address is too long"),

    buyerNote: z
      .string()
      .trim()
      .max(500, "Buyer note is too long")
      .optional(),

    paymentMethod: z
      .enum(PAYMENT_METHODS)
      .default("cash_on_delivery"),
  })
  .strict();

export type TCreateOrder = z.infer<typeof createOrderSchema>;

export const updateOrderStatusSchema = z
  .object({
    status: z.enum(["confirmed", "delivered", "cancelled"]),
  })
  .strict();

export type TUpdateOrderStatus = z.infer<
  typeof updateOrderStatusSchema
>;

export const adminOrderListQuerySchema = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(50)
    .default(10),
});

export type TAdminOrderListQuery = z.infer<
  typeof adminOrderListQuerySchema
>;
