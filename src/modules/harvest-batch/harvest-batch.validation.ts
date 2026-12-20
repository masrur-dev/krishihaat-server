import { z } from "zod";

const dateSchema = z
  .string()
  .trim()
  .refine(
    (value) => !Number.isNaN(Date.parse(value)),
    "Invalid date"
  )
  .transform((value) => new Date(value));

const batchFields = {
  batchCode: z
    .string()
    .trim()
    .min(2, "Batch code must be at least 2 characters")
    .max(40, "Batch code is too long"),

  harvestDate: dateSchema,

  expiryDate: dateSchema.optional(),

  quantity: z
    .number({
      error: "Quantity must be a number",
    })
    .finite("Quantity must be a valid number")
    .positive("Quantity must be greater than 0")
    .max(1_000_000, "Quantity is too high"),
};

export const createHarvestBatchSchema = z
  .object(batchFields)
  .strict()
  .refine(
    (data) =>
      !data.expiryDate ||
      data.expiryDate.getTime() >=
        data.harvestDate.getTime(),
    {
      message:
        "Expiry date must be on or after the harvest date",
      path: ["expiryDate"],
    }
  );

export type TCreateHarvestBatch = z.infer<
  typeof createHarvestBatchSchema
>;

export const updateHarvestBatchSchema = z
  .object({
    batchCode: batchFields.batchCode.optional(),
    expiryDate: dateSchema.optional(),
  })
  .strict();

export type TUpdateHarvestBatch = z.infer<
  typeof updateHarvestBatchSchema
>;
