import { Types } from "mongoose";

import { HarvestBatch } from "./harvest-batch.model";
import { Product } from "../product/product.model";
import type { IOrderBatchAllocation } from "../order/order.interface";

export async function syncCropFromBatches(
  productId: Types.ObjectId | string
): Promise<void> {
  const totalBatches = await HarvestBatch.countDocuments({
    product: productId,
  });

  if (totalBatches === 0) {
    return;
  }

  const now = new Date();
  const [summary] = await HarvestBatch.aggregate<{
    remaining: number;
  }>([
    {
      $match: {
        product: new Types.ObjectId(productId),
        status: "active",
        quantityRemaining: { $gt: 0 },
        $or: [
          { expiryDate: { $exists: false } },
          { expiryDate: null },
          { expiryDate: { $gt: now } },
        ],
      },
    },
    {
      $group: {
        _id: null,
        remaining: { $sum: "$quantityRemaining" },
      },
    },
  ]);

  const remaining = summary?.remaining ?? 0;
  const update: Record<string, unknown> = {
    quantityAvailable: remaining,
  };

  if (remaining <= 0) {
    update.isAvailable = false;
  }

  await Product.updateOne(
    { _id: productId },
    { $set: update }
  );
}

export async function expireOverdueBatches(
  productId?: Types.ObjectId | string
): Promise<void> {
  const now = new Date();
  const filter: Record<string, unknown> = {
    status: "active",
    expiryDate: { $lt: now },
  };

  if (productId) {
    filter.product = productId;
  }

  const overdue = await HarvestBatch.find(filter)
    .select("product")
    .lean();

  if (overdue.length === 0) {
    return;
  }

  await HarvestBatch.updateMany(
    {
      _id: { $in: overdue.map((batch) => batch._id) },
      status: "active",
    },
    { $set: { status: "expired" } }
  );

  const cropIds = new Set(
    overdue.map((batch) => batch.product.toString())
  );

  await Promise.all(
    [...cropIds].map((cropId) => syncCropFromBatches(cropId))
  );
}

export async function synchronizeBatches(
  productId?: Types.ObjectId | string
): Promise<void> {
  await expireOverdueBatches(productId);

  if (productId) {
    await syncCropFromBatches(productId);
  }
}

export type TBatchAllocationStatus =
  | "allocated"
  | "not_applicable"
  | "insufficient"
  | "conflict";

export interface TBatchAllocationResult {
  status: TBatchAllocationStatus;
  allocations: IOrderBatchAllocation[];
}

export async function restoreBatchAllocations(
  allocations: IOrderBatchAllocation[]
): Promise<void> {
  const now = new Date();

  for (const allocation of allocations) {
    await HarvestBatch.updateOne(
      { _id: allocation.batch },
      { $inc: { quantityRemaining: allocation.quantity } }
    );
    await HarvestBatch.updateOne(
      {
        _id: allocation.batch,
        $or: [
          { expiryDate: { $exists: false } },
          { expiryDate: null },
          { expiryDate: { $gt: now } },
        ],
      },
      { $set: { status: "active" } }
    );
  }
}

export async function allocateHarvestBatches(
  productId: Types.ObjectId | string,
  quantity: number
): Promise<TBatchAllocationResult> {
  const totalBatches = await HarvestBatch.countDocuments({
    product: productId,
  });

  if (totalBatches === 0) {
    return { status: "not_applicable", allocations: [] };
  }

  const now = new Date();
  const batches = await HarvestBatch.find({
    product: productId,
    status: "active",
    quantityRemaining: { $gt: 0 },
    $or: [
      { expiryDate: { $exists: false } },
      { expiryDate: null },
      { expiryDate: { $gt: now } },
    ],
  })
    .sort({ harvestDate: 1, createdAt: 1 })
    .lean();

  const available = batches.reduce(
    (total, batch) => total + batch.quantityRemaining,
    0
  );

  if (available < quantity) {
    return { status: "insufficient", allocations: [] };
  }

  const allocations: IOrderBatchAllocation[] = [];
  let remaining = quantity;

  for (const batch of batches) {
    if (remaining <= 0) {
      break;
    }

    const take = Math.min(
      batch.quantityRemaining,
      remaining
    );
    const updated = await HarvestBatch.findOneAndUpdate(
      {
        _id: batch._id,
        status: "active",
        quantityRemaining: { $gte: take },
      },
      { $inc: { quantityRemaining: -take } },
      { returnDocument: "after" }
    );

    if (!updated) {
      await restoreBatchAllocations(allocations);
      return { status: "conflict", allocations: [] };
    }

    if (updated.quantityRemaining === 0) {
      await HarvestBatch.updateOne(
        { _id: batch._id, quantityRemaining: 0 },
        { $set: { status: "depleted" } }
      );
    }

    allocations.push({ batch: batch._id, quantity: take });
    remaining -= take;
  }

  return { status: "allocated", allocations };
}
