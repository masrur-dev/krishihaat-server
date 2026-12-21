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
    if (input.role === "operator") {
      await User.updateOne(
        { _id: existing._id },
        {
          $set: {
            role: "operator",
            isVerified: input.isVerified ?? false,
            ...(input.farmName ? { farmName: input.farmName } : {}),
          },
        }
      );
      return (await User.findById(existing._id)) ?? existing;
    }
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

  const operatorThree = await ensureUser({
    name: "Seed Operator Three",
    email: "seed.operator3@krishihaat.test",
    password: "Operator123",
    phone: "01700000005",
    district: "Jashore",
    role: "operator",
    farmName: "Seed Padma Farm",
    isVerified: true,
  });

  const operatorFour = await ensureUser({
    name: "Seed Operator Four",
    email: "seed.operator4@krishihaat.test",
    password: "Operator123",
    phone: "01700000006",
    district: "Cumilla",
    role: "operator",
    farmName: "Seed Meghna Farm",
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
  console.log(`Operators: ${operator.email}, ${operatorTwo.email}, ${operatorThree.email}, ${operatorFour.email}`);
  console.log(`Buyer: ${buyer.email}`);
  console.log("Demo credentials:");
  console.log("  Admin   : seed.admin@krishihaat.test / Admin12345");
  console.log("  Operator: seed.operator@krishihaat.test / Operator123");
  console.log("  Operator: seed.operator2@krishihaat.test / Operator123");
  console.log("  Operator: seed.operator3@krishihaat.test / Operator123");
  console.log("  Operator: seed.operator4@krishihaat.test / Operator123");
  console.log("  Buyer   : seed.buyer@krishihaat.test / Buyer12345");

  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;

  const cropDefinitions = [
    {
      name: "Rajshahi Fresh Tomatoes",
      legacyName: "Seed: Fresh Tomatoes",
      illustration: "tomatoes",
      category: "vegetables",
      description: "Firm, sun-ripened tomatoes picked from a Rajshahi family farm. Ideal for bhorta, curries and salads.",
      unit: "kg",
      price: 65,
      district: "Rajshahi",
      operator: operator._id,
      batches: [
        { code: "SEED-TOM-1", qty: 120, harvestDays: -2, expiryDays: 6 },
        { code: "SEED-TOM-2", qty: 80, harvestDays: -1, expiryDays: 8 },
      ],
    },
    {
      name: "Chapainawabganj Fazli Mango",
      legacyName: "Seed: Green Mango",
      illustration: "mango",
      category: "fruits",
      description: "Fragrant Fazli mangoes from Chapainawabganj, harvested firm for a balanced sweet and tangy flavour.",
      unit: "kg",
      price: 120,
      district: "Chapainawabganj",
      operator: operator._id,
      batches: [
        { code: "SEED-MANGO-1", qty: 100, harvestDays: -1, expiryDays: 10 },
      ],
    },
    {
      name: "Dinajpur Miniket Rice",
      legacyName: "Seed: Miniket Rice",
      illustration: "rice",
      category: "grains",
      description: "Clean, slender Miniket rice from Dinajpur fields, naturally aged for fluffy everyday meals.",
      unit: "kg",
      price: 75,
      district: "Dinajpur",
      operator: operatorTwo._id,
      batches: [
        { code: "SEED-RICE-1", qty: 500, harvestDays: -5, expiryDays: 180 },
      ],
    },
    {
      name: "Rajshahi Masoor Dal",
      legacyName: "Seed: Red Lentils",
      illustration: "lentils",
      category: "pulses",
      description: "Sun-dried red lentils from Rajshahi, sorted for quick-cooking dal and home-style khichuri.",
      unit: "kg",
      price: 135,
      district: "Rajshahi",
      operator: operator._id,
      batches: [
        { code: "SEED-LENTIL-1", qty: 200, harvestDays: -7, expiryDays: 150 },
      ],
    },
    {
      name: "Rajshahi Mustard Seeds",
      legacyName: "Seed: Mustard Oil",
      illustration: "mustard-seeds",
      category: "oilseeds",
      description: "Aromatic golden mustard seeds grown in Rajshahi, ready for fresh oil pressing or traditional seasoning.",
      unit: "kg",
      price: 140,
      district: "Rajshahi",
      operator: operator._id,
      batches: [
        { code: "SEED-MUSTARD-1", qty: 60, harvestDays: -4, expiryDays: 120 },
      ],
    },
    {
      name: "Dinajpur Misti Kumra",
      legacyName: "Seed: Sweet Pumpkin",
      illustration: "pumpkin",
      category: "vegetables",
      description: "Sweet-fleshed Dinajpur misti kumra, freshly picked and suited to bhaji, dal and family curries.",
      unit: "piece",
      price: 45,
      district: "Dinajpur",
      operator: operatorTwo._id,
      batches: [
        { code: "SEED-PUMPKIN-1", qty: 70, harvestDays: -2, expiryDays: 21 },
      ],
    },
    {
      name: "Rajshahi Green Chili",
      legacyName: "Seed: Green Chili",
      illustration: "green-chili",
      category: "spices",
      description: "Crisp, lively green chilies from Rajshahi, harvested fresh for everyday Bangladeshi cooking.",
      unit: "kg",
      price: 160,
      district: "Rajshahi",
      operator: operator._id,
      batches: [
        { code: "SEED-CHILI-1", qty: 45, harvestDays: -1, expiryDays: 7 },
      ],
    },
    {
      name: "Rajshahi Fresh Cow Milk",
      legacyName: "Seed: Fresh Milk",
      illustration: "milk",
      category: "dairy",
      description: "Fresh cow milk collected daily from a Rajshahi dairy farm and chilled for local delivery.",
      unit: "liter",
      price: 90,
      district: "Rajshahi",
      operator: operator._id,
      batches: [
        { code: "SEED-MILK-1", qty: 50, harvestDays: 0, expiryDays: 3 },
      ],
    },
    {
      name: "Rajshahi Pond Rui",
      legacyName: "Seed: Rui Fish",
      illustration: "rui-fish",
      category: "fish",
      description: "Fresh pond-raised rui from Rajshahi, harvested to order and prepared for a classic fish curry.",
      unit: "kg",
      price: 380,
      district: "Rajshahi",
      operator: operator._id,
      batches: [
        { code: "SEED-FISH-1", qty: 40, harvestDays: 0, expiryDays: 2 },
      ],
    },
    {
      name: "Dinajpur Granola Potato",
      legacyName: "Seed: Potato",
      illustration: "potato",
      category: "vegetables",
      description: "Firm, soil-grown potato tubers from Dinajpur, sorted for bhorta, fries and everyday curries.",
      unit: "kg",
      price: 42,
      district: "Dinajpur",
      operator: operatorTwo._id,
      batches: [{ code: "SEED-POTATO-1", qty: 180, harvestDays: -5, expiryDays: 45 }],
    },
    {
      name: "Jashore Long Purple Eggplant",
      legacyName: "Seed: Eggplant",
      illustration: "eggplant",
      category: "vegetables",
      description: "Tender long-purple begun from Jashore, freshly picked for bhaja, bhorta and seasonal curries.",
      unit: "kg",
      price: 58,
      district: "Jashore",
      operator: operatorThree._id,
      batches: [{ code: "SEED-EGGPLANT-1", qty: 75, harvestDays: -1, expiryDays: 5 }],
    },
    {
      name: "Cumilla Winter Cauliflower",
      legacyName: "Seed: Cauliflower",
      illustration: "cauliflower",
      category: "vegetables",
      description: "Compact winter cauliflower heads grown in Cumilla and harvested at peak tenderness.",
      unit: "piece",
      price: 48,
      district: "Cumilla",
      operator: operatorFour._id,
      batches: [{ code: "SEED-CAULIFLOWER-1", qty: 90, harvestDays: -1, expiryDays: 6 }],
    },
    {
      name: "Jashore Himsagar Mango",
      legacyName: "Seed: Himsagar Mango",
      illustration: "mango",
      category: "fruits",
      description: "Small-lot Himsagar mangoes from Jashore, hand graded for their smooth flesh and floral sweetness.",
      unit: "kg",
      price: 145,
      district: "Jashore",
      operator: operatorThree._id,
      batches: [{ code: "SEED-HIMSAGAR-1", qty: 65, harvestDays: -2, expiryDays: 9 }],
    },
    {
      name: "Cumilla Sweet Jackfruit",
      legacyName: "Seed: Jackfruit",
      illustration: "jackfruit",
      category: "fruits",
      description: "Tree-ripened kathal from a Cumilla orchard, selected for fragrant golden bulbs and firm texture.",
      unit: "piece",
      price: 260,
      district: "Cumilla",
      operator: operatorFour._id,
      batches: [{ code: "SEED-JACKFRUIT-1", qty: 35, harvestDays: -1, expiryDays: 5 }],
    },
    {
      name: "Jashore Thai Guava",
      legacyName: "Seed: Guava",
      illustration: "guava",
      category: "fruits",
      description: "Crisp, pale-fleshed guavas from Jashore, picked firm and packed in small farm lots.",
      unit: "kg",
      price: 95,
      district: "Jashore",
      operator: operatorThree._id,
      batches: [{ code: "SEED-GUAVA-1", qty: 80, harvestDays: -1, expiryDays: 7 }],
    },
    {
      name: "Dinajpur Aromatic Chinigura Rice",
      legacyName: "Seed: Chinigura Rice",
      illustration: "rice",
      category: "grains",
      description: "Small-grain Chinigura rice from Dinajpur, cleaned and gently aged for fragrant pulao and payesh.",
      unit: "kg",
      price: 118,
      district: "Dinajpur",
      operator: operatorTwo._id,
      batches: [{ code: "SEED-CHINIGURA-1", qty: 240, harvestDays: -70, expiryDays: 300 }],
    },
    {
      name: "Cumilla Whole Wheat Flour",
      legacyName: "Seed: Wheat Flour",
      illustration: "rice",
      category: "grains",
      description: "Stone-milled whole wheat atta from Cumilla, packed fresh for roti, paratha and home baking.",
      unit: "kg",
      price: 72,
      district: "Cumilla",
      operator: operatorFour._id,
      batches: [{ code: "SEED-ATTA-1", qty: 150, harvestDays: -35, expiryDays: 120 }],
    },
    {
      name: "Rajshahi Golden Mung Dal",
      legacyName: "Seed: Mung Dal",
      illustration: "lentils",
      category: "pulses",
      description: "Cleaned whole mung beans from Rajshahi, sun-dried and ready for dal, sprouts or khichuri.",
      unit: "kg",
      price: 155,
      district: "Rajshahi",
      operator: operator._id,
      batches: [{ code: "SEED-MUNG-1", qty: 110, harvestDays: -40, expiryDays: 180 }],
    },
    {
      name: "Jashore Hulled Sesame Seeds",
      legacyName: "Seed: Sesame",
      illustration: "mustard-seeds",
      category: "oilseeds",
      description: "Creamy sesame seeds from Jashore, carefully cleaned for tahini, sweets and traditional seasoning.",
      unit: "kg",
      price: 210,
      district: "Jashore",
      operator: operatorThree._id,
      batches: [{ code: "SEED-SESAME-1", qty: 55, harvestDays: -55, expiryDays: 180 }],
    },
    {
      name: "Cumilla Fresh Ginger",
      legacyName: "Seed: Ginger",
      illustration: "ginger",
      category: "spices",
      description: "Aromatic fresh ada from Cumilla, washed and selected for tea, spice pastes and curries.",
      unit: "kg",
      price: 185,
      district: "Cumilla",
      operator: operatorFour._id,
      batches: [{ code: "SEED-GINGER-1", qty: 50, harvestDays: -2, expiryDays: 18 }],
    },
    {
      name: "Rajshahi Plain Farm Yogurt",
      legacyName: "Seed: Yogurt",
      illustration: "milk",
      category: "dairy",
      description: "Thick, unsweetened doi cultured in small batches from chilled Rajshahi cow milk.",
      unit: "liter",
      price: 150,
      district: "Rajshahi",
      operator: operator._id,
      batches: [{ code: "SEED-YOGURT-1", qty: 32, harvestDays: 0, expiryDays: 4 }],
    },
    {
      name: "Cumilla Fresh Tilapia",
      legacyName: "Seed: Tilapia",
      illustration: "rui-fish",
      category: "fish",
      description: "Pond-raised tilapia from Cumilla, harvested to order and chilled promptly for delivery.",
      unit: "kg",
      price: 240,
      district: "Cumilla",
      operator: operatorFour._id,
      batches: [{ code: "SEED-TILAPIA-1", qty: 38, harvestDays: 0, expiryDays: 2 }],
    },
    {
      name: "Dinajpur Farm Chicken",
      legacyName: "Seed: Chicken",
      illustration: "meat",
      category: "meat",
      description: "Fresh farm-raised chicken from Dinajpur, cleaned and chilled after morning processing.",
      unit: "kg",
      price: 320,
      district: "Dinajpur",
      operator: operatorTwo._id,
      batches: [{ code: "SEED-CHICKEN-1", qty: 28, harvestDays: 0, expiryDays: 2 }],
    },
    {
      name: "Jashore Raw Mustard Flower Honey",
      legacyName: "Seed: Raw Honey",
      illustration: "honey",
      category: "other",
      description: "Small-batch raw honey collected near Jashore mustard fields and strained without added syrup.",
      unit: "liter",
      price: 680,
      district: "Jashore",
      operator: operatorThree._id,
      batches: [{ code: "SEED-HONEY-1", qty: 22, harvestDays: -20, expiryDays: 300 }],
    },
  ];

  if (cropDefinitions.length !== 24) {
    throw new Error("The marketplace seed must contain exactly 24 crops");
  }

  const crops = new Map<string, { id: string; price: number; operator: unknown; name: string }>();

  for (const definition of cropDefinitions) {
    let crop = await Product.findOne({
      name: { $in: [definition.name, definition.legacyName] },
      operator: definition.operator,
    });

    const productFields = {
      name: definition.name,
      category: definition.category,
      description: definition.description,
      pricePerUnit: definition.price,
      unit: definition.unit,
      district: definition.district,
      harvestDate: new Date(
        now + definition.batches[0].harvestDays * day
      ),
      images: [
        `${config.clientUrl}/illustrations/crops/${definition.illustration}.svg`,
      ],
    };

    if (!crop) {
      crop = await Product.create({
        ...productFields,
        quantityAvailable: 0,
        isAvailable: true,
        operator: definition.operator,
      });
    } else {
      Object.assign(crop, productFields);
      await crop.save();
    }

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
        crop: "Rajshahi Fresh Tomatoes",
        quantity: 10,
        status: "delivered",
        paymentMethod: "sslcommerz",
        paymentStatus: "paid",
        monthBack: 2,
        consume: true,
      },
      {
        crop: "Chapainawabganj Fazli Mango",
        quantity: 8,
        status: "confirmed",
        paymentMethod: "sslcommerz",
        paymentStatus: "paid",
        monthBack: 1,
        consume: true,
      },
      {
        crop: "Dinajpur Miniket Rice",
        quantity: 25,
        status: "delivered",
        paymentMethod: "cash_on_delivery",
        paymentStatus: "not_required",
        monthBack: 1,
        consume: true,
      },
      {
        crop: "Rajshahi Masoor Dal",
        quantity: 6,
        status: "pending",
        paymentMethod: "sslcommerz",
        paymentStatus: "pending",
        monthBack: 0,
        consume: false,
      },
      {
        crop: "Rajshahi Mustard Seeds",
        quantity: 4,
        status: "cancelled",
        paymentMethod: "sslcommerz",
        paymentStatus: "refund_pending",
        monthBack: 0,
        consume: false,
      },
      {
        crop: "Dinajpur Misti Kumra",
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
