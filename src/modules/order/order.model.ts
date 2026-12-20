import { Schema, model } from "mongoose";
import type { IOrder } from "./order.interface";
import {
  ORDER_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
} from "../../constants/orders";

const orderBatchAllocationSchema = new Schema(
  {
    batch: {
      type: Schema.Types.ObjectId,
      ref: "HarvestBatch",
      required: true,
    },
    quantity: {
      type: Number,
      required: true,
      min: 0,
    },
  },
  { _id: false }
);

const orderSchema = new Schema<IOrder>(
  {
    product: {
      type: Schema.Types.ObjectId,
      ref: "Product",
      required: true,
      index: true,
    },

    buyer: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    operator: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    quantity: {
      type: Number,
      required: true,
      min: 0,
    },

    unitPrice: {
      type: Number,
      required: true,
      min: 0,
    },

    totalPrice: {
      type: Number,
      required: true,
      min: 0,
    },

    buyerNote: {
      type: String,
      trim: true,
      default: "",
    },

    deliveryAddress: {
      type: String,
      required: true,
      trim: true,
    },

    paymentMethod: {
      type: String,
      enum: PAYMENT_METHODS,
      default: "cash_on_delivery",
    },

    paymentStatus: {
      type: String,
      enum: PAYMENT_STATUSES,
      default: "not_required",
    },

    paymentTransactionId: {
      type: String,
      trim: true,
    },

    paymentReference: {
      type: String,
      trim: true,
    },

    paidAt: {
      type: Date,
    },

    batchAllocations: {
      type: [orderBatchAllocationSchema],
      default: [],
    },

    status: {
      type: String,
      enum: ORDER_STATUSES,
      default: "pending",
      index: true,
    },
  },
  {
    timestamps: true,
    collection: "orders",
    versionKey: false,
    autoIndex: false,
  }
);

export const Order = model<IOrder>("Order", orderSchema);
