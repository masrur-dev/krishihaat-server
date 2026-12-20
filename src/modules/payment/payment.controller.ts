import type { Request, Response } from "express";
import { isValidObjectId } from "mongoose";

import config from "../../config";
import { Order } from "../order/order.model";
import {
  createSslcommerzSession,
  isSslcommerzConfigured,
  validateSslcommerzPayment,
} from "./sslcommerz.service";

interface PopulatedOrder {
  _id: { toString(): string };
  product: { name?: string } | null;
  buyer: {
    _id: { toString(): string };
    name?: string;
    email?: string;
    phone?: string;
  } | null;
  totalPrice: number;
  paymentMethod: string;
  paymentStatus: string;
  status: string;
}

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

function redirectToClient(
  res: Response,
  outcome: string,
  orderId?: string
): void {
  const url = new URL(
    `${config.clientUrl.replace(/\/$/, "")}/dashboard/buyer`
  );
  url.searchParams.set("payment", outcome);

  if (orderId) {
    url.searchParams.set("order", orderId);
  }

  res.redirect(302, url.toString());
}

async function markOrderPaid(
  orderId: string,
  reference: string
): Promise<void> {
  await Order.updateOne(
    {
      _id: orderId,
      paymentMethod: "sslcommerz",
      paymentStatus: { $ne: "paid" },
    },
    {
      $set: {
        paymentStatus: "paid",
        paymentReference: reference,
        paidAt: new Date(),
      },
    }
  );
}

async function markOrderFailed(orderId: string): Promise<void> {
  await Order.updateOne(
    {
      _id: orderId,
      paymentMethod: "sslcommerz",
      paymentStatus: { $ne: "paid" },
    },
    { $set: { paymentStatus: "failed" } }
  );
}

async function verifyCallback(
  req: Request
): Promise<{
  order: PopulatedOrder | null;
  valid: boolean;
  reference: string;
}> {
  const valId = readField(req, "val_id");
  const tranId = readField(req, "tran_id");

  if (!valId || !tranId) {
    return { order: null, valid: false, reference: "" };
  }

  const order = (await Order.findOne({
    paymentTransactionId: tranId,
    paymentMethod: "sslcommerz",
  })
    .populate("product", "name")
    .populate("buyer", "name email phone")
    .lean()) as unknown as PopulatedOrder | null;

  if (!order) {
    return { order: null, valid: false, reference: "" };
  }

  const validation = await validateSslcommerzPayment(valId);
  const validatedTranId = validation.tranId ?? tranId;
  const validatedAmount = validation.amount;
  const valid =
    validation.valid &&
    validatedTranId === tranId &&
    order.status !== "cancelled" &&
    Number.isFinite(validatedAmount) &&
    (validatedAmount as number) + 0.01 >= order.totalPrice;

  return { order, valid, reference: valId };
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
    .populate("buyer", "name email phone")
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

  if (order.paymentStatus === "paid") {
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

  const tranId = `${order._id.toString()}-${Date.now()}`;

  await Order.updateOne(
    {
      _id: order._id,
      paymentStatus: { $ne: "paid" },
    },
    {
      $set: {
        paymentTransactionId: tranId,
        paymentStatus: "pending",
      },
    }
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
  const { order, valid, reference } =
    await verifyCallback(req);

  if (!order || !valid) {
    if (order) {
      redirectToClient(
        res,
        "failed",
        order._id.toString()
      );
      return;
    }

    redirectToClient(res, "failed");
    return;
  }

  await markOrderPaid(order._id.toString(), reference);
  redirectToClient(res, "success", order._id.toString());
};

export const sslcommerzFail = async (
  req: Request,
  res: Response
): Promise<void> => {
  const tranId = readField(req, "tran_id");

  if (tranId) {
    const order = await Order.findOne({
      paymentTransactionId: tranId,
      paymentMethod: "sslcommerz",
    })
      .select("_id")
      .lean();

    if (order) {
      await markOrderFailed(order._id.toString());
      redirectToClient(
        res,
        "failed",
        order._id.toString()
      );
      return;
    }
  }

  redirectToClient(res, "failed");
};

export const sslcommerzCancel = async (
  req: Request,
  res: Response
): Promise<void> => {
  const tranId = readField(req, "tran_id");

  if (tranId) {
    const order = await Order.findOne({
      paymentTransactionId: tranId,
      paymentMethod: "sslcommerz",
    })
      .select("_id")
      .lean();

    if (order) {
      await markOrderFailed(order._id.toString());
      redirectToClient(
        res,
        "cancelled",
        order._id.toString()
      );
      return;
    }
  }

  redirectToClient(res, "cancelled");
};

export const sslcommerzIpn = async (
  req: Request,
  res: Response
): Promise<void> => {
  const { order, valid, reference } =
    await verifyCallback(req);

  if (!order || !valid) {
    res.status(200).json({ success: false });
    return;
  }

  await markOrderPaid(order._id.toString(), reference);
  res.status(200).json({ success: true });
};
