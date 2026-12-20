import type { Request, Response } from "express";
import { isValidObjectId } from "mongoose";

import type { TUserRole } from "../user/user.interface";
import type { TOrderStatus } from "../../constants/orders";
import type {
  IOrder,
  IOrderBatchAllocation,
} from "./order.interface";
import { Order } from "./order.model";
import {
  adminOrderListQuerySchema,
  createOrderSchema,
  updateOrderStatusSchema,
} from "./order.validation";
import { Product } from "../product/product.model";
import {
  allocateHarvestBatches,
  restoreBatchAllocations,
  synchronizeBatches,
  syncCropFromBatches,
} from "../harvest-batch/harvest-batch.service";
import { requestPaymentRefundOnCancellation } from "../payment/payment.lifecycle";

const PRODUCT_FIELDS =
  "name category unit images district isAvailable quantityAvailable";
const BUYER_FIELDS = "name email phone district";
const OPERATOR_FIELDS = "name farmName district";

interface PopulatedProduct {
  _id: { toString(): string };
  name?: string;
  category?: string;
  unit?: string;
  images?: string[];
  district?: string;
}

interface PopulatedUser {
  _id: { toString(): string };
  name?: string;
  email?: string;
  phone?: string;
  farmName?: string | null;
  district?: string | null;
}

interface OrderSource
  extends Omit<IOrder, "product" | "buyer" | "operator"> {
  _id: { toString(): string };
  product: PopulatedProduct | null;
  buyer: PopulatedUser | null;
  operator: PopulatedUser | null;
}

function toPublicOrder(order: OrderSource) {
  return {
    id: order._id.toString(),
    quantity: order.quantity,
    unitPrice: order.unitPrice,
    totalPrice: order.totalPrice,
    buyerNote: order.buyerNote,
    deliveryAddress: order.deliveryAddress,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    paidAt: order.paidAt ?? null,
    status: order.status,
    product: order.product
      ? {
          id: order.product._id.toString(),
          name: order.product.name ?? "",
          category: order.product.category ?? "",
          unit: order.product.unit ?? "",
          images: order.product.images ?? [],
          district: order.product.district ?? "",
        }
      : null,
    buyer: order.buyer
      ? {
          id: order.buyer._id.toString(),
          name: order.buyer.name ?? "",
          email: order.buyer.email ?? "",
          phone: order.buyer.phone ?? "",
          district: order.buyer.district ?? null,
        }
      : null,
    operator: order.operator
      ? {
          id: order.operator._id.toString(),
          name: order.operator.name ?? "",
          farmName: order.operator.farmName ?? null,
          district: order.operator.district ?? null,
        }
      : null,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

function validationMessage(
  issues: Array<{ message: string }>
): string {
  return issues[0]?.message ?? "Invalid request data";
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function findOrderById(id: string) {
  return Order.findById(id)
    .populate("product", PRODUCT_FIELDS)
    .populate("buyer", BUYER_FIELDS)
    .populate("operator", OPERATOR_FIELDS)
    .lean();
}

function checkOrderTransition(
  role: TUserRole,
  isBuyerOwner: boolean,
  isOperatorOwner: boolean,
  current: TOrderStatus,
  next: "confirmed" | "delivered" | "cancelled"
): { status: number; message: string } | null {
  if (current === "pending") {
    if (next === "confirmed") {
      return role === "operator" && isOperatorOwner
        ? null
        : {
            status: 403,
            message:
              "Only the assigned operator can confirm this order",
          };
    }

    if (next === "cancelled") {
      if (
        role === "admin" ||
        (role === "user" && isBuyerOwner) ||
        (role === "operator" && isOperatorOwner)
      ) {
        return null;
      }

      return {
        status: 403,
        message:
          "You do not have permission to cancel this order",
      };
    }

    return {
      status: 400,
      message: `Order cannot transition from ${current} to ${next}`,
    };
  }

  if (current === "confirmed") {
    if (next === "delivered") {
      return role === "operator" && isOperatorOwner
        ? null
        : {
            status: 403,
            message:
              "Only the assigned operator can mark this order delivered",
          };
    }

    if (next === "cancelled") {
      return role === "admin"
        ? null
        : {
            status: 403,
            message:
              "Only an administrator can cancel a confirmed order",
          };
    }

    return {
      status: 400,
      message: `Order cannot transition from ${current} to ${next}`,
    };
  }

  return {
    status: 400,
    message: `Order status ${current} is final and cannot change`,
  };
}

export const createOrder = async (
  req: Request,
  res: Response
): Promise<void> => {
  const parsed = createOrderSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: validationMessage(parsed.error.issues),
    });
    return;
  }

  if (!req.user) {
    res.status(401).json({
      success: false,
      message: "Authentication is required",
    });
    return;
  }

  const {
    productId,
    quantity,
    deliveryAddress,
    buyerNote,
    paymentMethod,
  } = parsed.data;

  let product = await Product.findById(productId);

  if (!product) {
    res.status(404).json({
      success: false,
      message: "Product not found",
    });
    return;
  }

  await synchronizeBatches(product._id);
  product = await Product.findById(productId);

  if (!product) {
    res.status(404).json({
      success: false,
      message: "Product not found",
    });
    return;
  }

  if (!product.isAvailable) {
    res.status(400).json({
      success: false,
      message: "Product is currently unavailable",
    });
    return;
  }

  if (product.quantityAvailable < quantity) {
    res.status(400).json({
      success: false,
      message: "Insufficient stock available",
    });
    return;
  }

  const reservedProduct = await Product.findOneAndUpdate(
    {
      _id: product._id,
      isAvailable: true,
      quantityAvailable: { $gte: quantity },
    },
    {
      $inc: { quantityAvailable: -quantity },
    },
    { returnDocument: "after" }
  );

  if (!reservedProduct) {
    res.status(409).json({
      success: false,
      message:
        "Insufficient stock or product is no longer available",
    });
    return;
  }

  const unitPrice = reservedProduct.pricePerUnit;
  const totalPrice =
    Math.round(unitPrice * quantity * 100) / 100;

  let batchAllocations: IOrderBatchAllocation[] = [];

  try {
    const allocation = await allocateHarvestBatches(
      reservedProduct._id,
      quantity
    );

    if (allocation.status === "insufficient") {
      await Product.updateOne(
        { _id: reservedProduct._id },
        { $inc: { quantityAvailable: quantity } }
      );
      res.status(400).json({
        success: false,
        message:
          "Insufficient active harvest batch stock available",
      });
      return;
    }

    if (allocation.status === "conflict") {
      await Product.updateOne(
        { _id: reservedProduct._id },
        { $inc: { quantityAvailable: quantity } }
      );
      res.status(409).json({
        success: false,
        message:
          "Harvest batch stock changed; please retry",
      });
      return;
    }

    batchAllocations = allocation.allocations;

    if (allocation.status === "allocated") {
      await syncCropFromBatches(reservedProduct._id);
    }

    const order = await Order.create({
      product: reservedProduct._id,
      buyer: req.user.id,
      operator: reservedProduct.operator,
      quantity,
      unitPrice,
      totalPrice,
      buyerNote: buyerNote ?? "",
      deliveryAddress,
      paymentMethod,
      paymentStatus:
        paymentMethod === "sslcommerz"
          ? "pending"
          : "not_required",
      batchAllocations,
      status: "pending",
    });

    const fullOrder = await findOrderById(
      order._id.toString()
    );

    res.status(201).json({
      success: true,
      message: "Pre-order placed successfully",
      data: toPublicOrder(
        fullOrder as unknown as OrderSource
      ),
    });
  } catch (error) {
    if (batchAllocations.length > 0) {
      await restoreBatchAllocations(batchAllocations);
    }

    await Product.updateOne(
      { _id: reservedProduct._id },
      { $inc: { quantityAvailable: quantity } }
    );
    await syncCropFromBatches(reservedProduct._id);

    throw error;
  }
};

export const listMyOrders = async (
  req: Request,
  res: Response
): Promise<void> => {
  const orders = await Order.find({
    buyer: req.user?.id,
  })
    .populate("product", PRODUCT_FIELDS)
    .populate("buyer", BUYER_FIELDS)
    .populate("operator", OPERATOR_FIELDS)
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();

  res.status(200).json({
    success: true,
    data: {
      orders: orders.map((order) =>
        toPublicOrder(order as unknown as OrderSource)
      ),
    },
  });
};

export const listIncomingOrders = async (
  req: Request,
  res: Response
): Promise<void> => {
  const orders = await Order.find({
    operator: req.user?.id,
  })
    .populate("product", PRODUCT_FIELDS)
    .populate("buyer", BUYER_FIELDS)
    .populate("operator", OPERATOR_FIELDS)
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();

  res.status(200).json({
    success: true,
    data: {
      orders: orders.map((order) =>
        toPublicOrder(order as unknown as OrderSource)
      ),
    },
  });
};

export const listOrdersAdmin = async (
  req: Request,
  res: Response
): Promise<void> => {
  const parsed = adminOrderListQuerySchema.safeParse(
    req.query
  );

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: validationMessage(parsed.error.issues),
    });
    return;
  }

  const { status, search, page, limit } = parsed.data;
  const filter: Record<string, unknown> = {};

  if (status) filter.status = status;

  if (search) {
    const regex = new RegExp(escapeRegExp(search), "i");
    filter.$or = [
      { deliveryAddress: regex },
      { buyerNote: regex },
    ];
  }

  const [orders, total] = await Promise.all([
    Order.find(filter)
      .populate("product", PRODUCT_FIELDS)
      .populate("buyer", BUYER_FIELDS)
      .populate("operator", OPERATOR_FIELDS)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Order.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    data: {
      orders: orders.map((order) =>
        toPublicOrder(order as unknown as OrderSource)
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

export const getOrderById = async (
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

  const orderId = String(req.params.id ?? "");

  if (!isValidObjectId(orderId)) {
    res.status(400).json({
      success: false,
      message: "Invalid order id",
    });
    return;
  }

  const order = await findOrderById(orderId);

  if (!order) {
    res.status(404).json({
      success: false,
      message: "Order not found",
    });
    return;
  }

  const source = order as unknown as OrderSource;
  const isBuyerOwner =
    source.buyer?._id.toString() === req.user.id;
  const isOperatorOwner =
    source.operator?._id.toString() === req.user.id;
  const isAdmin = req.user.role === "admin";

  if (!isAdmin && !isBuyerOwner && !isOperatorOwner) {
    res.status(403).json({
      success: false,
      message:
        "You do not have permission to view this order",
    });
    return;
  }

  res.status(200).json({
    success: true,
    data: toPublicOrder(source),
  });
};

export const updateOrderStatus = async (
  req: Request,
  res: Response
): Promise<void> => {
  const parsed = updateOrderStatusSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: validationMessage(parsed.error.issues),
    });
    return;
  }

  if (!req.user) {
    res.status(401).json({
      success: false,
      message: "Authentication is required",
    });
    return;
  }

  const orderId = String(req.params.id ?? "");

  if (!isValidObjectId(orderId)) {
    res.status(400).json({
      success: false,
      message: "Invalid order id",
    });
    return;
  }

  const order = await Order.findById(orderId);

  if (!order) {
    res.status(404).json({
      success: false,
      message: "Order not found",
    });
    return;
  }

  const currentStatus = order.status;
  const nextStatus = parsed.data.status;
  const rejection = checkOrderTransition(
    req.user.role,
    order.buyer.toString() === req.user.id,
    order.operator.toString() === req.user.id,
    currentStatus,
    nextStatus
  );

  if (rejection) {
    res.status(rejection.status).json({
      success: false,
      message: rejection.message,
    });
    return;
  }

  const updatedOrder = await Order.findOneAndUpdate(
    { _id: order._id, status: currentStatus },
    { $set: { status: nextStatus } },
    { returnDocument: "after" }
  );

  if (!updatedOrder) {
    res.status(409).json({
      success: false,
      message:
        "Order status changed; please refresh and try again",
    });
    return;
  }

  if (nextStatus === "cancelled") {
    try {
      await Product.updateOne(
        { _id: order.product },
        { $inc: { quantityAvailable: order.quantity } }
      );
      await restoreBatchAllocations(
        order.batchAllocations ?? []
      );
      await syncCropFromBatches(order.product);
      await requestPaymentRefundOnCancellation(
        order._id.toString()
      );
    } catch (error) {
      await Order.updateOne(
        { _id: order._id, status: nextStatus },
        { $set: { status: currentStatus } }
      );

      throw error;
    }
  }

  const fullOrder = await findOrderById(orderId);

  res.status(200).json({
    success: true,
    message: `Order ${nextStatus} successfully`,
    data: toPublicOrder(
      fullOrder as unknown as OrderSource
    ),
  });
};
