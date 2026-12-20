import type { Request, Response } from "express";
import { isValidObjectId } from "mongoose";

import { Product } from "../product/product.model";
import { HarvestBatch } from "./harvest-batch.model";
import {
  createHarvestBatchSchema,
  updateHarvestBatchSchema,
} from "./harvest-batch.validation";
import {
  synchronizeBatches,
  syncCropFromBatches,
} from "./harvest-batch.service";

function validationMessage(
  issues: Array<{ message: string }>
): string {
  return issues[0]?.message ?? "Invalid request data";
}

function effectiveStatus(batch: {
  status: string;
  expiryDate?: Date | null;
}): string {
  if (
    batch.status !== "depleted" &&
    batch.expiryDate &&
    new Date(batch.expiryDate).getTime() < Date.now()
  ) {
    return "expired";
  }

  return batch.status;
}

function toPublicBatch(batch: {
  _id: { toString(): string };
  product: { toString(): string };
  batchCode: string;
  harvestDate: Date;
  expiryDate?: Date | null;
  quantity: number;
  quantityRemaining: number;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: batch._id.toString(),
    productId: batch.product.toString(),
    batchCode: batch.batchCode,
    harvestDate: batch.harvestDate,
    expiryDate: batch.expiryDate ?? null,
    quantity: batch.quantity,
    quantityRemaining: batch.quantityRemaining,
    status: effectiveStatus(batch),
    createdAt: batch.createdAt,
    updatedAt: batch.updatedAt,
  };
}

export const createHarvestBatch = async (
  req: Request,
  res: Response
): Promise<void> => {
  const parsed = createHarvestBatchSchema.safeParse(req.body);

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

  const productId = String(req.params.productId ?? "");

  if (!isValidObjectId(productId)) {
    res.status(400).json({
      success: false,
      message: "Invalid product id",
    });
    return;
  }

  const product = await Product.findById(productId);

  if (!product) {
    res.status(404).json({
      success: false,
      message: "Product not found",
    });
    return;
  }

  if (product.operator.toString() !== req.user.id) {
    res.status(403).json({
      success: false,
      message:
        "You can only manage batches for your own products",
    });
    return;
  }

  const duplicate = await HarvestBatch.exists({
    product: product._id,
    batchCode: parsed.data.batchCode,
  });

  if (duplicate) {
    res.status(409).json({
      success: false,
      message:
        "A batch with this code already exists for the product",
    });
    return;
  }

  const batch = await HarvestBatch.create({
    product: product._id,
    operator: req.user.id,
    ...parsed.data,
    quantityRemaining: parsed.data.quantity,
    status: "active",
  });

  try {
    await syncCropFromBatches(product._id);
  } catch (error) {
    await batch.deleteOne();
    throw error;
  }

  res.status(201).json({
    success: true,
    message: "Harvest batch created successfully",
    data: toPublicBatch(batch),
  });
};

export const listHarvestBatches = async (
  req: Request,
  res: Response
): Promise<void> => {
  const productId = String(req.params.productId ?? "");

  if (!isValidObjectId(productId)) {
    res.status(400).json({
      success: false,
      message: "Invalid product id",
    });
    return;
  }

  const product = await Product.findById(productId).lean();

  if (!product) {
    res.status(404).json({
      success: false,
      message: "Product not found",
    });
    return;
  }

  if (
    req.user?.role !== "admin" &&
    product.operator.toString() !== req.user?.id
  ) {
    res.status(403).json({
      success: false,
      message:
        "You do not have permission to view these batches",
    });
    return;
  }

  await synchronizeBatches(product._id);

  const batches = await HarvestBatch.find({
    product: product._id,
  })
    .sort({ harvestDate: 1, createdAt: 1 })
    .limit(200)
    .lean();

  res.status(200).json({
    success: true,
    data: {
      batches: batches.map((batch) => toPublicBatch(batch)),
    },
  });
};

export const updateHarvestBatch = async (
  req: Request,
  res: Response
): Promise<void> => {
  const parsed = updateHarvestBatchSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: validationMessage(parsed.error.issues),
    });
    return;
  }

  if (Object.keys(parsed.data).length === 0) {
    res.status(400).json({
      success: false,
      message: "At least one batch field is required",
    });
    return;
  }

  const productId = String(req.params.productId ?? "");
  const batchId = String(req.params.batchId ?? "");

  if (
    !isValidObjectId(productId) ||
    !isValidObjectId(batchId)
  ) {
    res.status(400).json({
      success: false,
      message: "Invalid product or batch id",
    });
    return;
  }

  const product = await Product.findById(productId).lean();

  if (!product) {
    res.status(404).json({
      success: false,
      message: "Product not found",
    });
    return;
  }

  if (product.operator.toString() !== req.user?.id) {
    res.status(403).json({
      success: false,
      message:
        "You can only manage batches for your own products",
    });
    return;
  }

  const batch = await HarvestBatch.findOne({
    _id: batchId,
    product: product._id,
  });

  if (!batch) {
    res.status(404).json({
      success: false,
      message: "Harvest batch not found",
    });
    return;
  }

  if (parsed.data.batchCode !== undefined) {
    const duplicate = await HarvestBatch.exists({
      _id: { $ne: batch._id },
      product: product._id,
      batchCode: parsed.data.batchCode,
    });

    if (duplicate) {
      res.status(409).json({
        success: false,
        message:
          "A batch with this code already exists for the product",
      });
      return;
    }

    batch.batchCode = parsed.data.batchCode;
  }

  if (parsed.data.expiryDate !== undefined) {
    if (
      parsed.data.expiryDate.getTime() <
      new Date(batch.harvestDate).getTime()
    ) {
      res.status(400).json({
        success: false,
        message:
          "Expiry date must be on or after the harvest date",
      });
      return;
    }

    batch.expiryDate = parsed.data.expiryDate;
  }

  await batch.save();

  if (parsed.data.expiryDate !== undefined) {
    await synchronizeBatches(product._id);
  }

  res.status(200).json({
    success: true,
    message: "Harvest batch updated successfully",
    data: toPublicBatch(batch),
  });
};

export const deleteHarvestBatch = async (
  req: Request,
  res: Response
): Promise<void> => {
  const productId = String(req.params.productId ?? "");
  const batchId = String(req.params.batchId ?? "");

  if (
    !isValidObjectId(productId) ||
    !isValidObjectId(batchId)
  ) {
    res.status(400).json({
      success: false,
      message: "Invalid product or batch id",
    });
    return;
  }

  const product = await Product.findById(productId).lean();

  if (!product) {
    res.status(404).json({
      success: false,
      message: "Product not found",
    });
    return;
  }

  if (product.operator.toString() !== req.user?.id) {
    res.status(403).json({
      success: false,
      message:
        "You can only manage batches for your own products",
    });
    return;
  }

  const batch = await HarvestBatch.findOne({
    _id: batchId,
    product: product._id,
  });

  if (!batch) {
    res.status(404).json({
      success: false,
      message: "Harvest batch not found",
    });
    return;
  }

  await synchronizeBatches(product._id);

  const totalBatches = await HarvestBatch.countDocuments({
    product: product._id,
  });

  if (
    batch.status !== "expired" &&
    batch.quantityRemaining !== batch.quantity
  ) {
    res.status(409).json({
      success: false,
      message:
        "Cannot delete a batch after stock has been reserved or consumed",
    });
    return;
  }

  if (totalBatches === 1) {
    if (batch.quantityRemaining !== batch.quantity) {
      res.status(409).json({
        success: false,
        message:
          "Cannot delete the last batch after stock has been reserved or consumed",
      });
      return;
    }

    const updatedProduct = await Product.findOneAndUpdate(
      {
        _id: product._id,
        quantityAvailable: { $gte: batch.quantity },
      },
      { $inc: { quantityAvailable: -batch.quantity } }
    );

    if (!updatedProduct) {
      res.status(409).json({
        success: false,
        message:
          "Product stock is lower than the batch quantity; adjust stock before deleting",
      });
      return;
    }

    try {
      await batch.deleteOne();
    } catch (error) {
      await Product.updateOne(
        { _id: product._id },
        { $inc: { quantityAvailable: batch.quantity } }
      );
      throw error;
    }
  } else {
    await batch.deleteOne();
    await syncCropFromBatches(product._id);
  }

  res.status(200).json({
    success: true,
    message: "Harvest batch deleted successfully",
  });
};
