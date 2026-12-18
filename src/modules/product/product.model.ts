import { Schema, model } from "mongoose";
import type { IProduct } from "./product.interface";
import {
  PRODUCT_CATEGORIES,
  PRODUCT_UNITS,
} from "../../constants/products";

const productSchema = new Schema<IProduct>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },

    category: {
      type: String,
      enum: PRODUCT_CATEGORIES,
      required: true,
    },

    description: {
      type: String,
      trim: true,
      default: "",
    },

    pricePerUnit: {
      type: Number,
      required: true,
      min: 0,
    },

    unit: {
      type: String,
      enum: PRODUCT_UNITS,
      required: true,
    },

    quantityAvailable: {
      type: Number,
      required: true,
      min: 0,
    },

    district: {
      type: String,
      required: true,
      trim: true,
    },

    harvestDate: {
      type: Date,
    },

    images: {
      type: [String],
      default: [],
    },

    isAvailable: {
      type: Boolean,
      default: true,
    },

    operator: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
  },
  {
    timestamps: true,
    collection: "products",
    versionKey: false,
    autoIndex: false,
  }
);

export const Product = model<IProduct>(
  "Product",
  productSchema
);
