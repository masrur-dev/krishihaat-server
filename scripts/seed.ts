import connectDB from "../src/config/db";
import config from "../src/config/index";
import { auth, closeAuthDatabase } from "../src/config/auth";
import mongoose from "mongoose";
import { User } from "../src/modules/user/user.model";
import { Product } from "../src/modules/product/product.model";
import { HarvestBatch } from "../src/modules/harvest-batch/harvest-batch.model";
import { Order } from "../src/modules/order/order.model";
import { Payment } from "../src/modules/payment/payment.model";
import { syncCropFromBatches } from "../src/modules/harvest-batch/harvest-batch.service";

async function ensureUser(input: {
  name: string;
  email: string;
  password: string;
  phone: string;
  district: string;
  role: "user" | "operator" | "admin";
  farmName?: string;
  isVerified?: boolean;
}) {
  const existing = await User.findOne({ email: input.email });

  if (existing) {
    return existing;
  }

  await auth.api.signUpEmail({
    body: {
      name: input.name,
      email: input.email,
      password: input.password,
      phone: input.phone,
      district: input.district,
      role: input.role === "operator" ? "operator" : "user",
      ...(input.farmName
        ? { farmName: input.farmName }
        : {}),
    },
  });

  const user = await User.findOneAndUpdate(
    { email: input.email },
    {
      $set: {
        role: input.role,
        isVerified: input.isVerified ?? false,
        ...(input.farmName
          ? { farmName: input.farmName }
          : {}),
      },
    },
    { returnDocument: "after" }
  );

  if (!user) {
    throw new Error(`Failed to seed user ${input.email}`);
  }

  return user;
}

async function consumeBatches(
  cropId: string,
  quantity: number
) {
  const batches = await HarvestBatch.find({
    product: cropId,
    status: "active",
    quantityRemaining: { $gt: 0 },
  }).sort({ harvestDate: 1, createdAt: 1 });

  let remaining = quantity;
  const allocations: Array<{
    batch: typeof batches[number]["_id"];
    quantity: number;
  }> = [];

  for (const batch of batches) {
    if (remaining <= 0) break;
    const take = Math.min(batch.quantityRemaining, remaining);
    batch.quantityRemaining -= take;
    if (batch.quantityRemaining === 0) {
      batch.status = "depleted";
    }
    await batch.save();
    allocations.push({ batch: batch._id, quantity: take });
    remaining -= take;
  }

  if (remaining > 0) {
    return null;
  }

  await syncCropFromBatches(cropId);
  return allocations;
}

async function backdate(
  model: typeof Order | typeof Payment,
  id: unknown,
  date: Date
) {
  await model.updateOne(
    { _id: id },
    { $set: { createdAt: date } }
  );
}

async function main(): Promise<void> {
  await connectDB();

  const admin = await ensureUser({
    name: "Seed Admin",
    email: "seed.admin@krishihaat.test",
    password: "Admin12345",
    phone: "01700000001",
    district: "Dhaka",
    role: "admin",
    isVerified: true,
  });

  const operator = await ensureUser({
    name: "Seed Operator",
    email: "seed.operator@krishihaat.test",
    password: "Operator123",
    phone: "01700000002",
    district: "Rajshahi",
    role: "operator",
    farmName: "Seed Green Farm",
    isVerified: true,
  });

  const operatorTwo = await ensureUser({
    name: "Seed Operator Two",
    email: "seed.operator2@krishihaat.test",
    password: "Operator123",
    phone: "01700000003",
    district: "Dinajpur",
    role: "operator",
    farmName: "Seed Sunrise Farm",
    isVerified: true,
  });

  const buyer = await ensureUser({
    name: "Seed Buyer",
    email: "seed.buyer@krishihaat.test",
    password: "Buyer12345",
    phone: "01700000004",
    district: "Dhaka",
    role: "user",
  });

  console.log(`Admin: ${admin.email}`);
  console.log(`Operators: ${operator.email}, ${operatorTwo.email}`);
  console.log(`Buyer: ${buyer.email}`);
  console.log("Demo credentials:");
  console.log("  Admin   : seed.admin@krishihaat.test / Admin12345");
  console.log("  Operator: seed.operator@krishihaat.test / Operator123");
  console.log("  Operator: seed.operator2@krishihaat.test / Operator123");
  console.log("  Buyer   : seed.buyer@krishihaat.test / Buyer12345");

  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;

  const cropDefinitions = [
    {
      name: "Seed: Fresh Tomatoes",
      category: "vegetables",
      unit: "kg",
      price: 60,
      district: "Rajshahi",
      operator: operator._id,
      batches: [
        { code: "SEED-TOM-1", qty: 120, harvestDays: -2, expiryDays: 6 },
        { code: "SEED-TOM-2", qty: 80, harvestDays: -1, expiryDays: 8 },
      ],
    },
    {
      name: "Seed: Green Mango",
      category: "fruits",
      unit: "kg",
      price: 90,
      district: "Rajshahi",
      operator: operator._id,
      batches: [
        { code: "SEED-MANGO-1", qty: 100, harvestDays: -1, expiryDays: 10 },
      ],
    },
    {
      name: "Seed: Miniket Rice",
      category: "grains",
      unit: "kg",
      price: 75,
      district: "Dinajpur",
      operator: operatorTwo._id,
      batches: [
        { code: "SEED-RICE-1", qty: 500, harvestDays: -5, expiryDays: 180 },
      ],
    },
    {
      name: "Seed: Red Lentils",
      category: "pulses",
      unit: "kg",
      price: 140,
      district: "Rajshahi",
      operator: operator._id,
      batches: [
        { code: "SEED-LENTIL-1", qty: 200, harvestDays: -7, expiryDays: 150 },
      ],
    },
    {
      name: "Seed: Mustard Oil",
      category: "oilseeds",
      unit: "liter",
      price: 190,
      district: "Rajshahi",
      operator: operator._id,
      batches: [
        { code: "SEED-MUSTARD-1", qty: 60, harvestDays: -4, expiryDays: 120 },
      ],
    },
    {
      name: "Seed: Sweet Pumpkin",
      category: "vegetables",
      unit: "piece",
      price: 40,
      district: "Dinajpur",
      operator: operatorTwo._id,
      batches: [
        { code: "SEED-PUMPKIN-1", qty: 70, harvestDays: -2, expiryDays: 21 },
      ],
    },
    {
      name: "Seed: Green Chili",
      category: "spices",
      unit: "kg",
      price: 120,
      district: "Rajshahi",
      operator: operator._id,
      batches: [
        { code: "SEED-CHILI-1", qty: 45, harvestDays: -1, expiryDays: 7 },
      ],
    },
    {
      name: "Seed: Fresh Milk",
      category: "dairy",
      unit: "liter",
      price: 80,
      district: "Rajshahi",
      operator: operator._id,
      batches: [
        { code: "SEED-MILK-1", qty: 50, harvestDays: 0, expiryDays: 3 },
      ],
    },
    {
      name: "Seed: Rui Fish",
      category: "fish",
      unit: "kg",
      price: 320,
      district: "Rajshahi",
      operator: operator._id,
      batches: [
        { code: "SEED-FISH-1", qty: 40, harvestDays: 0, expiryDays: 2 },
      ],
    },
  ];

  const crops = new Map<string, { id: string; price: number; operator: unknown; name: string }>();

  for (const definition of cropDefinitions) {
    let crop = await Product.findOne({
      name: definition.name,
      operator: definition.operator,
    });

    if (!crop) {
      crop = await Product.create({
        name: definition.name,
        category: definition.category,
        description: `${definition.name.replace("Seed: ", "")} from a verified local farm.`,
        pricePerUnit: definition.price,
        unit: definition.unit,
        quantityAvailable: 0,
        district: definition.district,
        harvestDate: new Date(now - day),
        images: [],
        isAvailable: true,
        operator: definition.operator,
      });

      for (const batch of definition.batches) {
        const exists = await HarvestBatch.exists({
          product: crop._id,
          batchCode: batch.code,
        });

        if (!exists) {
          await HarvestBatch.create({
            product: crop._id,
            operator: definition.operator,
            batchCode: batch.code,
            harvestDate: new Date(now + batch.harvestDays * day),
            expiryDate: new Date(now + batch.expiryDays * day),
            quantity: batch.qty,
            quantityRemaining: batch.qty,
            status: "active",
          });
        }
      }

      await syncCropFromBatches(crop._id);
    }

    crops.set(definition.name, {
      id: crop._id.toString(),
      price: crop.pricePerUnit,
      operator: crop.operator,
      name: crop.name,
    });
  }

  const seededOrders = await Order.exists({
    buyerNote: /^\[SEED\]/,
  });

  if (!seededOrders) {
    const orderSpecs = [
      {
        crop: "Seed: Fresh Tomatoes",
        quantity: 10,
        status: "delivered",
        paymentMethod: "sslcommerz",
        paymentStatus: "paid",
        monthBack: 2,
        consume: true,
      },
      {
        crop: "Seed: Green Mango",
        quantity: 8,
        status: "confirmed",
        paymentMethod: "sslcommerz",
        paymentStatus: "paid",
        monthBack: 1,
        consume: true,
      },
      {
        crop: "Seed: Miniket Rice",
        quantity: 25,
        status: "delivered",
        paymentMethod: "cash_on_delivery",
        paymentStatus: "not_required",
        monthBack: 1,
        consume: true,
      },
      {
        crop: "Seed: Red Lentils",
        quantity: 6,
        status: "pending",
        paymentMethod: "sslcommerz",
        paymentStatus: "pending",
        monthBack: 0,
        consume: false,
      },
      {
        crop: "Seed: Mustard Oil",
        quantity: 4,
        status: "cancelled",
        paymentMethod: "sslcommerz",
        paymentStatus: "refund_pending",
        monthBack: 0,
        consume: false,
      },
      {
        crop: "Seed: Sweet Pumpkin",
        quantity: 12,
        status: "pending",
        paymentMethod: "cash_on_delivery",
        paymentStatus: "not_required",
        monthBack: 0,
        consume: true,
      },
    ] as const;

    let paymentCounter = 1;

    for (const spec of orderSpecs) {
      const crop = crops.get(spec.crop);

      if (!crop) continue;

      const allocations = spec.consume
        ? await consumeBatches(crop.id, spec.quantity)
        : [];

      if (spec.consume && !allocations) {
        continue;
      }

      const createdAt = new Date(
        now - spec.monthBack * 30 * day
      );
      const totalPrice =
        Math.round(crop.price * spec.quantity * 100) / 100;

      const order = await Order.create({
        product: crop.id,
        buyer: buyer._id,
        operator: crop.operator,
        quantity: spec.quantity,
        unitPrice: crop.price,
        totalPrice,
        buyerNote: `[SEED] Demo ${spec.status} order`,
        deliveryAddress: "House 10, Road 4, Dhanmondi, Dhaka",
        paymentMethod: spec.paymentMethod,
        paymentStatus: spec.paymentStatus,
        paymentTransactionId:
          spec.paymentMethod === "sslcommerz"
            ? `SEED-TXN-${paymentCounter}`
            : undefined,
        paymentReference:
          spec.paymentStatus === "paid"
            ? `SEED-VAL-${paymentCounter}`
            : undefined,
        paidAt:
          spec.paymentStatus === "paid" ||
          spec.paymentStatus === "refund_pending"
            ? createdAt
            : undefined,
        batchAllocations: allocations ?? [],
        status: spec.status,
      });

      await backdate(Order, order._id, createdAt);

      if (spec.paymentMethod === "sslcommerz") {
        const payment = await Payment.create({
          order: order._id,
          buyer: buyer._id,
          operator: crop.operator,
          amount: totalPrice,
          currency: "BDT",
          method: "sslcommerz",
          status:
            spec.paymentStatus === "not_required"
              ? "pending"
              : spec.paymentStatus,
          transactionId: `SEED-TXN-${paymentCounter}`,
          gatewayReference:
            spec.paymentStatus === "paid" ||
            spec.paymentStatus === "refund_pending"
              ? `SEED-VAL-${paymentCounter}`
              : undefined,
          paidAt:
            spec.paymentStatus === "paid" ||
            spec.paymentStatus === "refund_pending"
              ? createdAt
              : undefined,
          refundRequestedAt:
            spec.paymentStatus === "refund_pending"
              ? new Date()
              : undefined,
        });

        await backdate(Payment, payment._id, createdAt);
        paymentCounter += 1;
      }
    }
  }

  console.log("Seed completed without deleting existing records.");
  console.log(`Database: ${config.mongodbUri.replace(/\/\/.*@/, "//***@")}`);
}

try {
  await main();
} catch (error) {
  console.error("Seed failed:");
  console.error(
    error instanceof Error ? error.message : error
  );
  process.exitCode = 1;
} finally {
  try {
    await mongoose.disconnect();
    await closeAuthDatabase();
  } catch {
    // Ignore shutdown errors.
  }
}
