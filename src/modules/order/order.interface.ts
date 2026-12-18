import type { Types } from "mongoose";

import type {
  TOrderStatus,
  TPaymentMethod,
} from "../../constants/orders";

export interface IOrder {
  product: Types.ObjectId;
  buyer: Types.ObjectId;
  operator: Types.ObjectId;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  buyerNote: string;
  deliveryAddress: string;
  paymentMethod: TPaymentMethod;
  status: TOrderStatus;
  createdAt: Date;
  updatedAt: Date;
}
