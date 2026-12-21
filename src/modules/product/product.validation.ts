import { z } from "zod";
import { BANGLADESH_DISTRICTS } from "../../constants/districts";
import {
  PRODUCT_CATEGORIES,
  PRODUCT_UNITS,
} from "../../constants/products";

const imageUrlSchema = z
  .string()
  .trim()
  .url("Invalid image URL")
  .refine((value) => {
    try {
      const url = new URL(value);
      return (
        url.protocol === "http:" ||
        url.protocol === "https:"
      );
    } catch {
      return false;
    }
  }, "Image URL must use http or https");

const harvestDateSchema = z
  .string()
  .trim()
  .refine(
    (value) => !Number.isNaN(Date.parse(value)),
    "Invalid harvest date"
  )
  .transform((value) => new Date(value));

const productFields = {
  name: z
    .string()
    .trim()
    .min(2, "Product name must be at least 2 characters")
    .max(100, "Product name is too long"),

  category: z.enum(PRODUCT_CATEGORIES),

  description: z
    .string()
    .trim()
    .max(1000, "Description is too long")
    .optional(),

  pricePerUnit: z
    .number({
      error: "Price must be a number",
    })
    .finite("Price must be a valid number")
    .positive("Price must be greater than 0")
    .max(1_000_000, "Price is too high"),

  unit: z.enum(PRODUCT_UNITS),

  quantityAvailable: z
    .number({
      error: "Quantity must be a number",
    })
    .finite("Quantity must be a valid number")
    .min(0, "Quantity cannot be negative")
    .max(1_000_000, "Quantity is too high"),

  district: z.enum(BANGLADESH_DISTRICTS),

  harvestDate: harvestDateSchema.optional(),

  images: z
    .array(imageUrlSchema)
    .max(5, "A product can have at most 5 images")
    .optional(),

  isAvailable: z.boolean().optional(),
};

export const createProductSchema = z
  .object(productFields)
  .strict();

export type TCreateProduct = z.infer<
  typeof createProductSchema
>;

export const updateProductSchema = z
  .object(productFields)
  .partial()
  .strict();

export type TUpdateProduct = z.infer<
  typeof updateProductSchema
>;

export const productListQuerySchema = z.object({
  district: z.enum(BANGLADESH_DISTRICTS).optional(),
  category: z.enum(PRODUCT_CATEGORIES).optional(),
  available: z
    .enum(["true", "false", "all"])
    .default("true"),
  search: z.string().trim().max(100).optional(),
  sort: z
    .enum([
      "newest",
      "oldest",
      "price_asc",
      "price_desc",
      "name_asc",
      "name_desc",
    ])
    .default("newest"),
  excludeAutomatedTests: z.enum(["true", "false"]).default("true"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(50)
    .default(9),
});

export type TProductListQuery = z.infer<
  typeof productListQuerySchema
>;
