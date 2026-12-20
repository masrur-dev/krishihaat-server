import { Schema, model } from "mongoose";

import { PAYMENT_RECORD_STATUSES } from "../../constants/orders";
import type { IPayment } from "./payment.interface";

const paymentSchema = new Schema<IPayment>(
  {
    order: {
      type: Schema.Types.ObjectId,
      ref: "Order",
      required: true,
      unique: true,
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

    amount: {
      type: Number,
      required: true,
      min: 0,
    },

    currency: {
      type: String,
      default: "BDT",
      trim: true,
    },

    method: {
      type: String,
      enum: ["sslcommerz"],
      default: "sslcommerz",
    },

    status: {
      type: String,
      enum: PAYMENT_RECORD_STATUSES,
      default: "pending",
      index: true,
    },

    transactionId: {
      type: String,
      trim: true,
      index: true,
    },

    gatewayReference: {
      type: String,
      trim: true,
    },

    bankTransactionId: {
      type: String,
      trim: true,
    },

    failureReason: {
      type: String,
      trim: true,
    },

    paidAt: {
      type: Date,
    },

    refundRequestedAt: {
      type: Date,
    },

    refundedAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
    collection: "payments",
    versionKey: false,
    autoIndex: false,
  }
);

export const Payment = model<IPayment>(
  "Payment",
  paymentSchema
);
