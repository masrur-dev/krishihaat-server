import { Schema, model } from "mongoose";
import type { IUser } from "./user.interface";

const userSchema = new Schema<IUser>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },

    emailVerified: {
      type: Boolean,
      default: false,
    },

    image: {
      type: String,
      default: null,
    },

    assistantPreference: {
      type: String,
      enum: ["krishi_bhai", "krishi_apu", "krishi_bot"],
      default: "krishi_bhai",
    },

    role: {
      type: String,
      enum: ["user", "operator", "admin"],
      default: "user",
    },

    phone: {
      type: String,
      trim: true,
    },

    district: {
      type: String,
      trim: true,
    },

    address: {
      type: String,
      trim: true,
    },

    farmName: {
      type: String,
      trim: true,
    },

    isVerified: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
    collection: "users",
    versionKey: false,
    autoIndex: false,
  }
);

export const User = model<IUser>("User", userSchema);