import { Schema, model } from "mongoose";
import {
  HARVEST_BATCH_STATUSES,
  type IHarvestBatch,
} from "./harvest-batch.interface";

const harvestBatchSchema = new Schema<IHarvestBatch>(
  {
    product: {
      type: Schema.Types.ObjectId,
      ref: "Product",
      required: true,
      index: true,
    },

    operator: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    batchCode: {
      type: String,
      required: true,
      trim: true,
    },

    harvestDate: {
      type: Date,
      required: true,
    },

    expiryDate: {
      type: Date,
    },

    quantity: {
      type: Number,
      required: true,
      min: 0,
    },

    quantityRemaining: {
      type: Number,
      required: true,
      min: 0,
    },

    status: {
      type: String,
      enum: HARVEST_BATCH_STATUSES,
      default: "active",
      index: true,
    },
  },
  {
    timestamps: true,
    collection: "harvest_batches",
    versionKey: false,
    autoIndex: false,
  }
);

harvestBatchSchema.index({ product: 1, harvestDate: 1 });

export const HarvestBatch = model<IHarvestBatch>(
  "HarvestBatch",
  harvestBatchSchema
);
