import type { Types } from "mongoose";

import type {
  TPaymentMethod,
  TPaymentRecordStatus,
} from "../../constants/orders";

export interface IPayment {
  order: Types.ObjectId;
  buyer: Types.ObjectId;
  operator: Types.ObjectId;
  amount: number;
  currency: string;
  method: TPaymentMethod;
  status: TPaymentRecordStatus;
  transactionId?: string;
  gatewayReference?: string;
  bankTransactionId?: string;
  failureReason?: string;
  paidAt?: Date;
  refundRequestedAt?: Date;
  refundedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}
