import type { Request, Response } from "express";
import { randomBytes } from "node:crypto";
import { isValidObjectId } from "mongoose";
import type { Types } from "mongoose";
import { z } from "zod";

import config from "../../config";
import { PAYMENT_RECORD_STATUSES } from "../../constants/orders";
import { Order } from "../order/order.model";
import { Payment } from "./payment.model";
import {
  createSslcommerzSession,
  isSslcommerzConfigured,
  validateSslcommerzPayment,
} from "./sslcommerz.service";

interface PopulatedOrder {
  _id: Types.ObjectId;
  product: { name?: string } | null;
  buyer: {
    _id: Types.ObjectId;
    name?: string;
    email?: string;
    phone?: string;
  } | null;
  operator: {
    _id: Types.ObjectId;
  } | null;
  totalPrice: number;
  paymentMethod: string;
  paymentStatus: string;
  status: string;
}

const refundableStatuses = [
  "paid",
  "refund_pending",
  "refunded",
];

const paymentListQuerySchema = z.object({
  status: z
    .enum(PAYMENT_RECORD_STATUSES)
    .optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(50)
    .default(9),
});

function readField(req: Request, key: string): string {
  const body = req.body as
    | Record<string, unknown>
    | undefined;
  const query = req.query as
    | Record<string, unknown>
    | undefined;
  const value = body?.[key] ?? query?.[key];
  return typeof value === "string" ? value.trim() : "";
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function redirectToClient(
  res: Response,
  outcome: string,
  orderId?: string
): void {
  const url = new URL(config.paymentRedirectUrl);
  url.searchParams.set("payment", outcome);

  if (orderId) {
    url.searchParams.set("order", orderId);
  }

  res.redirect(302, url.toString());
}

async function ensureOrderPaid(
  orderId: string,
  tranId: string,
  reference: string,
  paidAt: Date
): Promise<boolean> {
  const result = await Order.updateOne(
    {
      _id: orderId,
      paymentTransactionId: tranId,
      status: { $ne: "cancelled" },
      paymentStatus: { $in: ["pending", "failed"] },
    },
    {
      $set: {
        paymentStatus: "paid",
        paymentReference: reference,
        paidAt,
      },
    }
  );
  if (result.modifiedCount > 0) return true;
  return Boolean(
    await Order.exists({
      _id: orderId,
      paymentTransactionId: tranId,
      status: { $ne: "cancelled" },
      paymentStatus: "paid",
    })
  );
}

async function markOrderPaid(
  order: PopulatedOrder,
  reference: string,
  tranId: string
): Promise<boolean> {
  const now = new Date();
  const existing = await Payment.findOne({
    order: order._id,
    transactionId: tranId,
  });

  if (!existing) return false;

  if (refundableStatuses.includes(existing.status)) {
    if (existing.status === "paid") {
      return ensureOrderPaid(
        order._id.toString(),
        tranId,
        reference,
        existing.paidAt ?? now
      );
    }
    return false;
  }

  const orderUpdated = await ensureOrderPaid(
    order._id.toString(),
    tranId,
    reference,
    now
  );
  if (!orderUpdated) return false;

  const updated = await Payment.findOneAndUpdate(
    {
      _id: existing._id,
      transactionId: tranId,
      status: { $in: ["pending", "failed"] },
    },
    {
      $set: {
        status: "paid",
        gatewayReference: reference,
        transactionId: tranId,
        paidAt: now,
      },
      $unset: { failureReason: 1 },
    },
    { returnDocument: "after" }
  );

  return Boolean(updated);
}

async function markOrderFailed(
  orderId: string,
  tranId: string,
  status: "failed" | "cancelled",
  reason?: string
): Promise<void> {
  const paymentUpdate: Record<string, unknown> = {
    status,
  };

  if (reason) {
    paymentUpdate.failureReason = reason;
  }

  await Payment.updateOne(
    {
      order: orderId,
      transactionId: tranId,
      status: { $in: ["pending", "failed"] },
    },
    { $set: paymentUpdate }
  );

  if (status === "failed" || status === "cancelled") {
    await Order.updateOne(
      {
        _id: orderId,
        paymentTransactionId: tranId,
        paymentStatus: "pending",
      },
      { $set: { paymentStatus: "failed" } }
    );
  }
}

async function verifyCallback(req: Request): Promise<{
  order: PopulatedOrder | null;
  valid: boolean;
  reference: string;
  tranId: string;
}> {
  const valId = readField(req, "val_id");
  const tranId = readField(req, "tran_id");

  if (!valId || !tranId) {
    return {
      order: null,
      valid: false,
      reference: "",
      tranId,
    };
  }

  const order = (await Order.findOne({
    paymentTransactionId: tranId,
    paymentMethod: "sslcommerz",
  })
    .populate("product", "name")
    .populate("buyer", "_id name email phone")
    .populate("operator", "_id")
    .lean()) as unknown as PopulatedOrder | null;

  if (!order) {
    return {
      order: null,
      valid: false,
      reference: "",
      tranId,
    };
  }

  const validation = await validateSslcommerzPayment(valId);
  const validatedTranId = validation.tranId ?? tranId;
  const validatedAmount = validation.amount;
  const amountMatches =
    Number.isFinite(validatedAmount) &&
    Math.round((validatedAmount as number) * 100) ===
      Math.round(order.totalPrice * 100);
  const valid =
    validation.valid &&
    validatedTranId === tranId &&
    order.status !== "cancelled" &&
    validation.currency === "BDT" &&
    amountMatches;

  return { order, valid, reference: valId, tranId };
}

function serializePayment(payment: {
  _id: { toString(): string };
  order: unknown;
  amount: number;
  currency: string;
  method: string;
  status: string;
  transactionId?: string;
  gatewayReference?: string;
  failureReason?: string;
  paidAt?: Date;
  refundRequestedAt?: Date;
  refundedAt?: Date;
  createdAt: Date;
}) {
  const order =
    payment.order &&
    typeof payment.order === "object" &&
    "status" in payment.order
      ? (payment.order as {
          _id: { toString(): string };
          status?: string;
          paymentStatus?: string;
          totalPrice?: number;
          product?: { name?: string } | null;
          buyer?: {
            name?: string;
            email?: string;
          } | null;
          operator?: {
            name?: string;
            farmName?: string | null;
          } | null;
        })
      : null;

  return {
    id: payment._id.toString(),
    orderId: order?._id.toString() ?? null,
    orderStatus: order?.status ?? null,
    orderPaymentStatus: order?.paymentStatus ?? null,
    productName: order?.product?.name ?? null,
    buyerName: order?.buyer?.name ?? null,
    buyerEmail: order?.buyer?.email ?? null,
    operatorName:
      order?.operator?.farmName ??
      order?.operator?.name ??
      null,
    amount: payment.amount,
    currency: payment.currency,
    method: payment.method,
    status: payment.status,
    transactionId: payment.transactionId ?? null,
    gatewayReference: payment.gatewayReference ?? null,
    failureReason: payment.failureReason ?? null,
    paidAt: payment.paidAt ?? null,
    refundRequestedAt: payment.refundRequestedAt ?? null,
    refundedAt: payment.refundedAt ?? null,
    createdAt: payment.createdAt,
  };
}

export const getSslcommerzStatus = (
  _req: Request,
  res: Response
): void => {
  res.status(200).json({
    success: true,
    data: {
      enabled: isSslcommerzConfigured(),
    },
  });
};

export const initiateSslcommerzPayment = async (
  req: Request,
  res: Response
): Promise<void> => {
  if (!req.user) {
    res.status(401).json({
      success: false,
      message: "Authentication is required",
    });
    return;
  }

  const orderId = String(
    (req.body as Record<string, unknown> | undefined)
      ?.orderId ?? ""
  );

  if (!isValidObjectId(orderId)) {
    res.status(400).json({
      success: false,
      message: "Invalid order id",
    });
    return;
  }

  const order = (await Order.findById(orderId)
    .populate("product", "name")
    .populate("buyer", "_id name email phone")
    .populate("operator", "_id")
    .lean()) as unknown as PopulatedOrder | null;

  if (!order) {
    res.status(404).json({
      success: false,
      message: "Order not found",
    });
    return;
  }

  if (order.buyer?._id.toString() !== req.user.id) {
    res.status(403).json({
      success: false,
      message:
        "You can only pay for your own orders",
    });
    return;
  }

  if (order.paymentMethod !== "sslcommerz") {
    res.status(400).json({
      success: false,
      message:
        "This order does not use SSLCommerz payment",
    });
    return;
  }

  if (order.status !== "pending") {
    res.status(400).json({
      success: false,
      message: "Only pending orders can be paid",
    });
    return;
  }

  if (
    order.paymentStatus === "paid" ||
    order.paymentStatus === "refund_pending" ||
    order.paymentStatus === "refunded"
  ) {
    res.status(409).json({
      success: false,
      message: "Order is already paid",
    });
    return;
  }

  if (!isSslcommerzConfigured()) {
    res.status(503).json({
      success: false,
      message: "SSLCommerz payment is not configured",
    });
    return;
  }

  // SSLCommerz accepts transaction IDs of at most 30 characters.
  const tranId = randomBytes(15).toString("hex");
  const priorPayment = await Payment.findOne({ order: order._id })
    .select("status")
    .lean();

  if (priorPayment && refundableStatuses.includes(priorPayment.status)) {
    res.status(409).json({
      success: false,
      message: "A payment already exists for this order",
    });
    return;
  }

  const claimedOrder = await Order.findOneAndUpdate(
    {
      _id: order._id,
      $or: [
        { paymentStatus: "failed" },
        {
          paymentStatus: "pending",
          paymentTransactionId: { $in: [null, ""] },
        },
      ],
    },
    {
      $set: {
        paymentTransactionId: tranId,
        paymentStatus: "pending",
      },
    },
    { returnDocument: "after" }
  );

  if (!claimedOrder) {
    res.status(409).json({
      success: false,
      message: "A payment is already in progress for this order",
    });
    return;
  }

  await Payment.findOneAndUpdate(
    { order: order._id },
    {
      $set: {
        buyer: order.buyer?._id,
        operator: order.operator?._id,
        amount: order.totalPrice,
        currency: "BDT",
        method: "sslcommerz",
        status: "pending",
        transactionId: tranId,
      },
      $unset: {
        failureReason: 1,
        refundRequestedAt: 1,
        refundedAt: 1,
      },
    },
    { upsert: true }
  );

  const session = await createSslcommerzSession({
    tranId,
    amount: order.totalPrice,
    customerName: order.buyer?.name ?? req.user.name ?? "",
    customerEmail:
      order.buyer?.email ?? req.user.email ?? "",
    customerPhone: order.buyer?.phone ?? "",
    productName:
      order.product?.name ??
      `KrishiHaat order ${order._id.toString()}`,
  });

  if (!session.ok || !session.gatewayUrl) {
    await markOrderFailed(
      order._id.toString(),
      tranId,
      "failed",
      session.failedReason ?? "Unable to start SSLCommerz payment"
    );
    res.status(502).json({
      success: false,
      message:
        session.failedReason ??
        "Unable to start SSLCommerz payment",
    });
    return;
  }

  res.status(200).json({
    success: true,
    message: "Payment session created",
    data: {
      gatewayUrl: session.gatewayUrl,
      transactionId: tranId,
    },
  });
};

export const sslcommerzSuccess = async (
  req: Request,
  res: Response
): Promise<void> => {
  const { order, valid, reference, tranId } =
    await verifyCallback(req);

  if (!order || !valid) {
    redirectToClient(
      res,
      "failed",
      order?._id.toString()
    );
    return;
  }

  const markedPaid = await markOrderPaid(order, reference, tranId);
  if (!markedPaid) {
    redirectToClient(res, "failed", order._id.toString());
    return;
  }
  redirectToClient(res, "success", order._id.toString());
};

export const sslcommerzFail = async (
  req: Request,
  res: Response
): Promise<void> => {
  const tranId = readField(req, "tran_id");
  let orderId: string | null = null;

  if (tranId) {
    const order = await Order.findOne({
      paymentTransactionId: tranId,
      paymentMethod: "sslcommerz",
    })
      .select("_id")
      .lean();

    if (order) {
      orderId = order._id.toString();
      await markOrderFailed(
        orderId,
        tranId,
        "failed",
        "Gateway reported failure"
      );
    }
  }

  redirectToClient(
    res,
    "failed",
    orderId ?? undefined
  );
};

export const sslcommerzCancel = async (
  req: Request,
  res: Response
): Promise<void> => {
  const tranId = readField(req, "tran_id");
  let orderId: string | null = null;

  if (tranId) {
    const order = await Order.findOne({
      paymentTransactionId: tranId,
      paymentMethod: "sslcommerz",
    })
      .select("_id")
      .lean();

    if (order) {
      orderId = order._id.toString();
      await markOrderFailed(orderId, tranId, "cancelled");
    }
  }

  redirectToClient(
    res,
    "cancelled",
    orderId ?? undefined
  );
};

export const sslcommerzIpn = async (
  req: Request,
  res: Response
): Promise<void> => {
  const { order, valid, reference, tranId } =
    await verifyCallback(req);

  if (!order || !valid) {
    res.status(200).json({ success: false });
    return;
  }

  const markedPaid = await markOrderPaid(order, reference, tranId);
  res.status(markedPaid ? 200 : 409).json({ success: markedPaid });
};

export const listPaymentsAdmin = async (
  req: Request,
  res: Response
): Promise<void> => {
  const parsed = paymentListQuerySchema.safeParse(req.query);

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message:
        parsed.error.issues[0]?.message ??
        "Invalid request data",
    });
    return;
  }

  const { status, search, page, limit } = parsed.data;
  const filter: Record<string, unknown> = {};

  if (status) {
    filter.status = status;
  }

  if (search) {
    const regex = new RegExp(escapeRegExp(search), "i");
    filter.$or = [
      { transactionId: regex },
      { gatewayReference: regex },
    ];
  }

  const [payments, total] = await Promise.all([
    Payment.find(filter)
      .populate({
        path: "order",
        select:
          "status paymentStatus totalPrice product buyer operator",
        populate: [
          { path: "product", select: "name" },
          { path: "buyer", select: "name email" },
          {
            path: "operator",
            select: "name farmName",
          },
        ],
      })
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Payment.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    data: {
      payments: payments.map((payment) =>
        serializePayment(
          payment as unknown as Parameters<
            typeof serializePayment
          >[0]
        )
      ),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    },
  });
};

export const refundPaymentAdmin = async (
  req: Request,
  res: Response
): Promise<void> => {
  const paymentId = String(req.params.id ?? "");

  if (!isValidObjectId(paymentId)) {
    res.status(400).json({
      success: false,
      message: "Invalid payment id",
    });
    return;
  }

  const payment = await Payment.findById(paymentId);

  if (!payment) {
    res.status(404).json({
      success: false,
      message: "Payment not found",
    });
    return;
  }

  if (payment.status !== "refund_pending") {
    res.status(409).json({
      success: false,
      message:
        "Only payments awaiting refund can be completed",
    });
    return;
  }

  const updated = await Payment.findOneAndUpdate(
    {
      _id: payment._id,
      status: "refund_pending",
    },
    {
      $set: {
        status: "refunded",
        refundedAt: new Date(),
      },
    },
    { returnDocument: "after" }
  );

  if (!updated) {
    res.status(409).json({
      success: false,
      message:
        "Payment status changed; please refresh and try again",
    });
    return;
  }

  await Order.updateOne(
    { _id: payment.order },
    { $set: { paymentStatus: "refunded" } }
  );

  res.status(200).json({
    success: true,
    message: "Refund marked as completed",
    data: {
      id: updated._id.toString(),
      status: updated.status,
      refundedAt: updated.refundedAt,
    },
  });
};
