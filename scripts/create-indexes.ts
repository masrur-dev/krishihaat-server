import mongoose from "mongoose";

import connectDB from "../src/config/db";
import { HarvestBatch } from "../src/modules/harvest-batch/harvest-batch.model";
import { Order } from "../src/modules/order/order.model";
import { Payment } from "../src/modules/payment/payment.model";
import { Product } from "../src/modules/product/product.model";

const indexedModels = [Product, HarvestBatch, Order, Payment];

try {
  await connectDB();

  const userCollection = mongoose.connection.db?.collection("users");
  if (!userCollection) {
    throw new Error("The users collection is unavailable");
  }
  const currentUserIndexes = await userCollection.indexes();
  const hasUniqueEmailIndex = currentUserIndexes.some(
    (index) => index.key.email === 1 && index.unique === true
  );
  const conflictingEmailIndex = currentUserIndexes.some(
    (index) => index.key.email === 1 && index.unique !== true
  );
  if (conflictingEmailIndex && !hasUniqueEmailIndex) {
    throw new Error(
      "A non-unique users.email index exists; resolve it manually before provisioning the unique index"
    );
  }
  if (!hasUniqueEmailIndex) {
    await userCollection.createIndex(
      { email: 1 },
      { unique: true, name: "users_email_uidx" }
    );
  }
  console.log("Verified users email unique index");

  for (const model of indexedModels) {
    await model.createIndexes();
    const indexes = await model.listIndexes();
    console.log(
      `Verified ${model.collection.collectionName} indexes (${indexes.length})`
    );
  }
} catch (error) {
  console.error("Index provisioning failed; no records were deleted.");
  console.error(
    error instanceof Error ? error.message : "Unknown database error"
  );
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
