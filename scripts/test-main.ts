import assert from "node:assert/strict";
import net from "node:net";
import { once } from "node:events";

import type { Server } from "node:http";

async function getAvailablePort(): Promise<number> {
  const probe = net.createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const address = probe.address();
  if (!address || typeof address === "string") {
    probe.close();
    throw new Error("Unable to allocate a test port");
  }
  const { port } = address;
  await new Promise<void>((resolve, reject) => {
    probe.close((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
  return port;
}

const port = await getAvailablePort();
const baseUrl = `http://localhost:${port}`;

process.env.PORT = String(port);
process.env.BETTER_AUTH_URL = baseUrl;
process.env.CLIENT_URL = "http://localhost:3000";
process.env.SSLCOMMERZ_STORE_ID = "";
process.env.SSLCOMMERZ_STORE_PASSWORD = "";
process.env.GEMINI_API_KEY = "";

const { default: app } = await import("../src/app");
const { default: connectDB } = await import("../src/config/db");
const { default: mongoose } = await import("mongoose");
const { closeAuthDatabase } = await import("../src/config/auth");
const { User } = await import("../src/modules/user/user.model");
const { Product } = await import("../src/modules/product/product.model");
const { HarvestBatch } = await import("../src/modules/harvest-batch/harvest-batch.model");
const { Order } = await import("../src/modules/order/order.model");
const { Payment } = await import("../src/modules/payment/payment.model");

const PASSWORD = "Password1";
const suffix = `${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
const clientOrigin = "http://localhost:3000";
let passed = 0;
const pass = (name: string) => {
  passed += 1;
  console.log(`PASS: ${name}`);
};

interface RequestOptions {
  method?: string;
  body?: unknown;
  token?: string;
}
interface ApiResponse {
  status: number;
  body: Record<string, unknown>;
  headers: Headers;
}

async function request(
  path: string,
  options: RequestOptions = {}
): Promise<ApiResponse> {
  const headers: Record<string, string> = { Origin: clientOrigin };
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    redirect: "manual",
    body:
      options.body !== undefined
        ? JSON.stringify(options.body)
        : undefined,
  });
  const text = await response.text();
  let body: Record<string, unknown> = {};
  try {
    const parsed: unknown = text ? JSON.parse(text) : {};
    body =
      parsed && typeof parsed === "object"
        ? (parsed as Record<string, unknown>)
        : {};
  } catch {
    body = { raw: text };
  }
  return { status: response.status, body, headers: response.headers };
}

function mergeCookies(setCookies: string[]): string {
  const jar = new Map<string, string>();
  for (const cookie of setCookies) {
    const pair = cookie.split(";")[0];
    const index = pair.indexOf("=");
    if (index > 0) jar.set(pair.slice(0, index), pair.slice(index + 1));
  }
  return [...jar.entries()].map(([n, v]) => `${n}=${v}`).join("; ");
}

async function register(
  email: string,
  overrides: Record<string, unknown>
): Promise<void> {
  const response = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { Origin: clientOrigin, "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Main Test User",
      email,
      password: PASSWORD,
      phone: "01712345678",
      district: "Rajshahi",
      role: "user",
      ...overrides,
    }),
  });
  assert.equal(response.status, 200);
}

async function tokenFor(email: string): Promise<{ token: string; id: string }> {
  const response = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { Origin: clientOrigin, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  assert.equal(response.status, 200);
  const cookie = mergeCookies(response.headers.getSetCookie());
  const user = (await response.json()) as { user?: { id?: string } };
  const tokenResponse = await fetch(`${baseUrl}/api/auth/token`, {
    headers: { Origin: clientOrigin, Cookie: cookie },
  });
  assert.equal(tokenResponse.status, 200);
  const tokenBody = (await tokenResponse.json()) as { token?: unknown };
  assert.equal(typeof tokenBody.token, "string");
  return {
    token: tokenBody.token as string,
    id: String(user.user?.id ?? ""),
  };
}

async function main(): Promise<void> {
  await connectDB();
  const server: Server = app.listen(port);
  await once(server, "listening");

  try {
    const operatorEmail = `main.test.operator.${suffix}@example.com`;
    const buyerEmail = `main.test.buyer.${suffix}@example.com`;
    const otherEmail = `main.test.other.${suffix}@example.com`;
    const adminEmail = `main.test.admin.${suffix}@example.com`;

    await register(operatorEmail, {
      role: "operator",
      farmName: "Main Test Farm",
    });
    await register(buyerEmail, {});
    await register(otherEmail, {});
    await register(adminEmail, {});

    const adminRecord = await User.findOne({ email: adminEmail });
    assert.ok(adminRecord);
    await User.updateOne(
      { _id: adminRecord._id },
      { $set: { role: "admin", isVerified: true } }
    );

    const operator = await tokenFor(operatorEmail);
    const buyer = await tokenFor(buyerEmail);
    const other = await tokenFor(otherEmail);
    const admin = await tokenFor(adminEmail);

    const publicStats = await request("/api/stats/public");
    assert.equal(publicStats.status, 200);
    assert.ok(
      typeof (publicStats.body.data as Record<string, unknown>)
        .totalCrops === "number"
    );
    pass("public aggregation stats endpoint");

    const adminStatsUnauthorized = await request("/api/stats/admin");
    assert.equal(adminStatsUnauthorized.status, 401);
    const adminStatsForbidden = await request("/api/stats/admin", {
      token: buyer.token,
    });
    assert.equal(adminStatsForbidden.status, 403);
    const adminStats = await request("/api/stats/admin", {
      token: admin.token,
    });
    assert.equal(adminStats.status, 200);
    const statsData = adminStats.body.data as Record<string, unknown>;
    assert.ok(statsData.summary);
    assert.ok(Array.isArray(statsData.cropsByCategory));
    assert.ok(Array.isArray(statsData.ordersByStatus));
    assert.ok(Array.isArray(statsData.revenueByMonth));
    assert.ok(Array.isArray(statsData.batchesByStatus));
    assert.ok(Array.isArray(statsData.paymentsByStatus));
    pass("admin aggregation stats JWT authorization");

    const cropResponse = await request("/api/products", {
      method: "POST",
      token: operator.token,
      body: {
        name: `Main Crop ${suffix}`,
        category: "vegetables",
        description: "Main test crop",
        pricePerUnit: 100,
        unit: "kg",
        quantityAvailable: 0,
        district: "Rajshahi",
        images: [],
        isAvailable: true,
      },
    });
    assert.equal(cropResponse.status, 201);
    const cropId = String(
      (cropResponse.body.data as Record<string, unknown>).id
    );

    const harvest = new Date(Date.now() - 86400000).toISOString();
    const batchResponse = await request(
      `/api/products/${cropId}/batches`,
      {
        method: "POST",
        token: operator.token,
        body: {
          batchCode: `MAIN-B1-${suffix}`,
          harvestDate: harvest,
          quantity: 10,
        },
      }
    );
    assert.equal(batchResponse.status, 201);
    const batchId = String(
      (batchResponse.body.data as Record<string, unknown>).id
    );
    const cropAfterBatch = await Product.findById(cropId).lean();
    assert.equal(cropAfterBatch?.quantityAvailable, 10);

    const updateBatch = await request(
      `/api/products/${cropId}/batches/${batchId}`,
      {
        method: "PATCH",
        token: operator.token,
        body: {
          batchCode: `MAIN-B1-${suffix}`,
          expiryDate: new Date(Date.now() + 5 * 86400000).toISOString(),
        },
      }
    );
    assert.equal(updateBatch.status, 200);
    pass("operator batch management update");

    const orderResponse = await request("/api/orders", {
      method: "POST",
      token: buyer.token,
      body: {
        productId: cropId,
        quantity: 2,
        deliveryAddress: "House 3, Road 9, Rajshahi",
        paymentMethod: "sslcommerz",
      },
    });
    assert.equal(orderResponse.status, 201);
    const orderData = orderResponse.body.data as Record<string, unknown>;
    const orderId = String(orderData.id);
    const cropAfterOrder = await Product.findById(cropId).lean();
    const batchAfterOrder = await HarvestBatch.findById(batchId).lean();
    assert.equal(cropAfterOrder?.quantityAvailable, 8);
    assert.equal(batchAfterOrder?.quantityRemaining, 8);
    pass("atomic stock and batch reduction");

    const reservedDelete = await request(
      `/api/products/${cropId}/batches/${batchId}`,
      { method: "DELETE", token: operator.token }
    );
    assert.equal(reservedDelete.status, 409);
    pass("batch with reserved stock cannot be deleted");

    const paymentRecord = await Payment.create({
      order: orderId,
      buyer: buyer.id,
      operator: operator.id,
      amount: Number(orderData.totalPrice),
      currency: "BDT",
      method: "sslcommerz",
      status: "paid",
      transactionId: `MAIN-TXN-${suffix}`,
      gatewayReference: `MAIN-VAL-${suffix}`,
      paidAt: new Date(),
    });
    await Order.updateOne(
      { _id: orderId },
      {
        $set: {
          paymentStatus: "paid",
          paymentTransactionId: `MAIN-TXN-${suffix}`,
          paymentReference: `MAIN-VAL-${suffix}`,
          paidAt: new Date(),
        },
      }
    );

    const cancelResponse = await request(
      `/api/orders/${orderId}/status`,
      {
        method: "PATCH",
        token: buyer.token,
        body: { status: "cancelled" },
      }
    );
    assert.equal(cancelResponse.status, 200);
    const cancelledOrder = await Order.findById(orderId).lean();
    const refundPayment = await Payment.findById(paymentRecord._id).lean();
    assert.equal(cancelledOrder?.paymentStatus, "refund_pending");
    assert.equal(refundPayment?.status, "refund_pending");
    assert.ok(refundPayment?.refundRequestedAt);
    const cropAfterCancel = await Product.findById(cropId).lean();
    const batchAfterCancel = await HarvestBatch.findById(batchId).lean();
    assert.equal(cropAfterCancel?.quantityAvailable, 10);
    assert.equal(batchAfterCancel?.quantityRemaining, 10);
    pass("cancelling a paid order enters refund_pending and restores stock");

    const paymentsUnauthorized = await request("/api/payments", {
      token: buyer.token,
    });
    assert.equal(paymentsUnauthorized.status, 403);
    const paymentsList = await request(
      `/api/payments?status=refund_pending&limit=9`,
      { token: admin.token }
    );
    assert.equal(paymentsList.status, 200);
    const paymentsData = paymentsList.body.data as {
      payments: Array<Record<string, unknown>>;
      pagination: { limit: number };
    };
    assert.equal(paymentsData.pagination.limit, 9);
    assert.ok(
      paymentsData.payments.some((payment) => payment.id === String(paymentRecord._id))
    );
    pass("admin payment listing with pagination and JWT guard");

    const refundForbidden = await request(
      `/api/payments/${paymentRecord._id}/refund`,
      { method: "PATCH", token: other.token, body: {} }
    );
    assert.equal(refundForbidden.status, 403);
    const refundResponse = await request(
      `/api/payments/${paymentRecord._id}/refund`,
      { method: "PATCH", token: admin.token, body: {} }
    );
    assert.equal(refundResponse.status, 200);
    const completedOrder = await Order.findById(orderId).lean();
    const completedPayment = await Payment.findById(paymentRecord._id).lean();
    assert.equal(completedPayment?.status, "refunded");
    assert.equal(completedOrder?.paymentStatus, "refunded");
    assert.ok(completedPayment?.refundedAt);
    const refundAgain = await request(
      `/api/payments/${paymentRecord._id}/refund`,
      { method: "PATCH", token: admin.token, body: {} }
    );
    assert.equal(refundAgain.status, 409);
    pass("admin refund completion is idempotent-guarded");

    const cropList = await request(
      `/api/products?district=Rajshahi&category=vegetables&limit=9&page=1`
    );
    assert.equal(cropList.status, 200);
    const cropListData = cropList.body.data as {
      products: Array<Record<string, unknown>>;
      pagination: { limit: number; page: number };
    };
    assert.equal(cropListData.pagination.limit, 9);
    assert.ok(cropListData.products.length <= 9);
    assert.ok(
      cropListData.products.every(
        (crop) =>
          crop.district === "Rajshahi" &&
          crop.category === "vegetables"
      )
    );

    const defaultCropList = await request("/api/products");
    assert.equal(defaultCropList.status, 200);
    assert.equal(
      (defaultCropList.body.data as { pagination: { limit: number } })
        .pagination.limit,
      9
    );
    pass("public crop URL filters and 9-per-page pagination");

    const sortedCrops = await request(
      "/api/products?sort=price_asc&limit=50"
    );
    assert.equal(sortedCrops.status, 200);
    const sortedPrices = (
      sortedCrops.body.data as {
        products: Array<{ pricePerUnit: number }>;
      }
    ).products.map((crop) => crop.pricePerUnit);
    assert.ok(
      sortedPrices.every(
        (price, index) =>
          index === 0 || price >= sortedPrices[index - 1]
      )
    );
    const invalidSort = await request("/api/products?sort=unknown");
    assert.equal(invalidSort.status, 400);
    pass("public crop sorting validates options and orders by price");

    const deleteBatch = await request(
      `/api/products/${cropId}/batches/${batchId}`,
      { method: "DELETE", token: operator.token }
    );
    assert.equal(deleteBatch.status, 200);
    const cropAfterDelete = await Product.findById(cropId).lean();
    assert.equal(cropAfterDelete?.quantityAvailable, 0);
    pass("restored batch deletion keeps crop stock in sync");

    console.log(`\nMain part suite passed: ${passed} tests`);
  } finally {
    server.close();
    server.closeAllConnections();
    await mongoose.disconnect();
    await closeAuthDatabase();
  }
}

await main();
