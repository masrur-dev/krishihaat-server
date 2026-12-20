import type { Types } from "mongoose";

import { HarvestBatch } from "./harvest-batch.model";
import type { IOrderBatchAllocation } from "../order/order.interface";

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
