import type { Types } from "mongoose";

import type {
  TOrderStatus,
  TPaymentMethod,
  TPaymentStatus,
} from "../../constants/orders";

export interface IOrderBatchAllocation {
  batch: Types.ObjectId;
  quantity: number;
}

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
  paymentStatus: TPaymentStatus;
  paymentTransactionId?: string;
  paymentReference?: string;
  paidAt?: Date;
  batchAllocations: IOrderBatchAllocation[];
  status: TOrderStatus;
  createdAt: Date;
  updatedAt: Date;
}
