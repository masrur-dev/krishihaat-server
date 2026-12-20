import type { Types } from "mongoose";

export const HARVEST_BATCH_STATUSES = [
  "active",
  "depleted",
  "expired",
] as const;

export type THarvestBatchStatus =
  (typeof HARVEST_BATCH_STATUSES)[number];

export interface IHarvestBatch {
  product: Types.ObjectId;
  operator: Types.ObjectId;
  batchCode: string;
  harvestDate: Date;
  expiryDate?: Date;
  quantity: number;
  quantityRemaining: number;
  status: THarvestBatchStatus;
  createdAt: Date;
  updatedAt: Date;
}
