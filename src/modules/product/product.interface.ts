import type { Types } from "mongoose";

import type {
  TProductCategory,
  TProductUnit,
} from "../../constants/products";

export interface IProduct {
  name: string;
  category: TProductCategory;
  description: string;
  pricePerUnit: number;
  unit: TProductUnit;
  quantityAvailable: number;
  district: string;
  harvestDate?: Date;
  images: string[];
  isAvailable: boolean;
  operator: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}
