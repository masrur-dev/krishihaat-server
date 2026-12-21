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
process.env.SSLCOMMERZ_STORE_ID = "sandbox-test-store";
process.env.SSLCOMMERZ_STORE_PASSWORD = "sandbox-test-password";
process.env.SSLCOMMERZ_SANDBOX = "true";
process.env.GEMINI_API_KEY = "";
process.env.AI_PROVIDER = "gemini";

const { default: app } = await import("../src/app");
const { default: connectDB } = await import("../src/config/db");
const { default: mongoose } = await import("mongoose");
const { closeAuthDatabase } = await import(
  "../src/config/auth"
);
const { Product } = await import(
  "../src/modules/product/product.model"
);
const { HarvestBatch } = await import(
  "../src/modules/harvest-batch/harvest-batch.model"
);
const { Order } = await import("../src/modules/order/order.model");
const { Payment } = await import("../src/modules/payment/payment.model");

const realFetch = globalThis.fetch.bind(globalThis);
const sandboxTransactions = new Map<string, number>();
const sandboxValidations = new Map<
  string,
  { status: string; amount: number; currency: string; tran_id: string }
>();
globalThis.fetch = async (input, init) => {
  const url = new URL(
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url
  );
  if (url.hostname !== "sandbox.sslcommerz.com") {
    return realFetch(input, init);
  }

  if (url.pathname.endsWith("/gwprocess/v4/api.php")) {
    const body = new URLSearchParams(String(init?.body ?? ""));
    const tranId = body.get("tran_id") ?? "";
    sandboxTransactions.set(
      tranId,
      Number(body.get("total_amount"))
    );
    return new Response(JSON.stringify({
      status: "SUCCESS",
      GatewayPageURL: `https://sandbox.sslcommerz.com/gwprocess/v4/${tranId}`,
    }), { status: 200 });
  }

  const valId = url.searchParams.get("val_id") ?? "";
  const validation = sandboxValidations.get(valId);
  return new Response(JSON.stringify(validation ?? {
    status: "INVALID_TRANSACTION",
  }), { status: 200 });
};

const PASSWORD = "Password1";
const suffix = `${Date.now()}.${Math.random()
  .toString(36)
  .slice(2, 8)}`;
const clientOrigin = "http://localhost:3000";

let passed = 0;

function pass(name: string): void {
  passed += 1;
  console.log(`PASS: ${name}`);
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  token?: string;
  redirect?: RequestRedirect;
}

interface ApiResponse {
  status: number;
  body: Record<string, unknown>;
  text: string;
  location: string | null;
}

async function request(
  path: string,
  options: RequestOptions = {}
): Promise<ApiResponse> {
  const headers: Record<string, string> = {
    Origin: clientOrigin,
  };

  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    redirect: options.redirect,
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

  return {
    status: response.status,
    body,
    text,
    location: response.headers.get("location"),
  };
}

function mergeCookies(setCookies: string[]): string {
  const jar = new Map<string, string>();

  for (const cookie of setCookies) {
    const pair = cookie.split(";")[0];
    const index = pair.indexOf("=");
    if (index > 0) {
      jar.set(pair.slice(0, index), pair.slice(index + 1));
    }
  }

  return [...jar.entries()]
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
}

async function registerUser(
  email: string,
  overrides: Record<string, unknown>
): Promise<void> {
  const response = await fetch(
    `${baseUrl}/api/auth/sign-up/email`,
    {
      method: "POST",
      headers: {
        Origin: clientOrigin,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: "Phase Seven Test",
        email,
        password: PASSWORD,
        phone: "01712345678",
        district: "Rajshahi",
        role: "user",
        ...overrides,
      }),
    }
  );

  assert.equal(response.status, 200);
}

async function login(email: string): Promise<string> {
  const response = await fetch(
    `${baseUrl}/api/auth/sign-in/email`,
    {
      method: "POST",
      headers: {
        Origin: clientOrigin,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email, password: PASSWORD }),
    }
  );

  assert.equal(response.status, 200);
  return mergeCookies(response.headers.getSetCookie());
}

async function getToken(cookie: string): Promise<string> {
  const response = await fetch(`${baseUrl}/api/auth/token`, {
    headers: { Origin: clientOrigin, Cookie: cookie },
  });
  assert.equal(response.status, 200);
  const body = (await response.json()) as {
    token?: unknown;
  };
  assert.equal(typeof body.token, "string");
  return body.token as string;
}

async function createProduct(
  token: string,
  name: string,
  quantityAvailable = 0
): Promise<string> {
  const response = await request("/api/products", {
    method: "POST",
    token,
    body: {
      name,
      category: "vegetables",
      description: "Phase seven harvest batch test product.",
      pricePerUnit: 100,
      unit: "kg",
      quantityAvailable,
      district: "Rajshahi",
      images: [],
      isAvailable: true,
    },
  });

  assert.equal(response.status, 201);
  const data = response.body.data as Record<string, unknown>;
  return String(data.id);
}

async function stockOf(productId: string): Promise<number> {
  const product = await Product.findById(productId).lean();
  assert.ok(product);
  return product.quantityAvailable;
}

async function batchStock(
  batchCode: string
): Promise<{ remaining: number; status: string }> {
  const batch = await HarvestBatch.findOne({ batchCode }).lean();
  assert.ok(batch);
  return {
    remaining: batch.quantityRemaining,
    status: batch.status,
  };
}

async function main(): Promise<void> {
  await connectDB();
  const server: Server = app.listen(port);
  await once(server, "listening");

  try {
    const operatorEmail = `phase7.test.operator.${suffix}@example.com`;
    const otherOperatorEmail = `phase7.test.operator2.${suffix}@example.com`;
    const buyerEmail = `phase7.test.buyer.${suffix}@example.com`;
    const otherBuyerEmail = `phase7.test.buyer2.${suffix}@example.com`;

    await registerUser(operatorEmail, {
      name: "Phase7 Operator",
      role: "operator",
      farmName: "Phase7 Farm",
    });
    await registerUser(otherOperatorEmail, {
      name: "Phase7 Other Operator",
      role: "operator",
      farmName: "Other Farm",
    });
    await registerUser(buyerEmail, {
      name: "Phase7 Buyer",
    });
    await registerUser(otherBuyerEmail, {
      name: "Phase7 Other Buyer",
    });

    const operatorToken = await getToken(
      await login(operatorEmail)
    );
    const otherOperatorToken = await getToken(
      await login(otherOperatorEmail)
    );
    const buyerToken = await getToken(
      await login(buyerEmail)
    );
    const otherBuyerToken = await getToken(
      await login(otherBuyerEmail)
    );

    const productId = await createProduct(
      operatorToken,
      `Phase7 Batch Product ${suffix}`
    );

    const harvestEarlier = new Date(
      Date.now() - 3 * 24 * 60 * 60 * 1000
    ).toISOString();
    const harvestLater = new Date(
      Date.now() - 1 * 24 * 60 * 60 * 1000
    ).toISOString();

    const batchOneResponse = await request(
      `/api/products/${productId}/batches`,
      {
        method: "POST",
        token: operatorToken,
        body: {
          batchCode: `B1-${suffix}`,
          harvestDate: harvestEarlier,
          quantity: 5,
        },
      }
    );
    assert.equal(batchOneResponse.status, 201);
    pass("operator creates first harvest batch");

    const batchTwoResponse = await request(
      `/api/products/${productId}/batches`,
      {
        method: "POST",
        token: operatorToken,
        body: {
          batchCode: `B2-${suffix}`,
          harvestDate: harvestLater,
          quantity: 3,
        },
      }
    );
    assert.equal(batchTwoResponse.status, 201);
    assert.equal(await stockOf(productId), 8);
    pass("batches increment product stock");

    const buyerBatchAttempt = await request(
      `/api/products/${productId}/batches`,
      {
        method: "POST",
        token: buyerToken,
        body: {
          batchCode: `BAD-${suffix}`,
          harvestDate: harvestEarlier,
          quantity: 1,
        },
      }
    );
    assert.equal(buyerBatchAttempt.status, 403);
    pass("buyers cannot create harvest batches");

    const badExpiry = await request(
      `/api/products/${productId}/batches`,
      {
        method: "POST",
        token: operatorToken,
        body: {
          batchCode: `B3-${suffix}`,
          harvestDate: harvestLater,
          expiryDate: harvestEarlier,
          quantity: 1,
        },
      }
    );
    assert.equal(badExpiry.status, 400);
    pass("batch expiry must follow harvest date");

    const duplicateBatch = await request(
      `/api/products/${productId}/batches`,
      {
        method: "POST",
        token: operatorToken,
        body: {
          batchCode: `B1-${suffix}`,
          harvestDate: harvestEarlier,
          quantity: 1,
        },
      }
    );
    assert.equal(duplicateBatch.status, 409);
    pass("duplicate batch code is rejected");

    const otherOperatorList = await request(
      `/api/products/${productId}/batches`,
      { token: otherOperatorToken }
    );
    assert.equal(otherOperatorList.status, 403);
    pass("only the owning operator can list batches");

    const orderResponse = await request("/api/orders", {
      method: "POST",
      token: buyerToken,
      body: {
        productId,
        quantity: 6,
        deliveryAddress: "House 7, Road 2, Rajshahi",
        paymentMethod: "cash_on_delivery",
      },
    });
    assert.equal(orderResponse.status, 201);
    const orderData = orderResponse.body.data as Record<
      string,
      unknown
    >;
    const orderId = String(orderData.id);
    assert.equal(orderData.paymentStatus, "not_required");
    assert.equal(await stockOf(productId), 2);
    const batchOneAfter = await batchStock(`B1-${suffix}`);
    const batchTwoAfter = await batchStock(`B2-${suffix}`);
    assert.equal(batchOneAfter.remaining, 0);
    assert.equal(batchOneAfter.status, "depleted");
    assert.equal(batchTwoAfter.remaining, 2);
    pass("orders allocate harvest batches FIFO");

    const cancelResponse = await request(
      `/api/orders/${orderId}/status`,
      {
        method: "PATCH",
        token: buyerToken,
        body: { status: "cancelled" },
      }
    );
    assert.equal(cancelResponse.status, 200);
    assert.equal(await stockOf(productId), 8);
    assert.equal((await batchStock(`B1-${suffix}`)).remaining, 5);
    assert.equal((await batchStock(`B2-${suffix}`)).remaining, 3);
    pass("cancellation restores batch stock");

    const expiredProductId = await createProduct(
      operatorToken,
      `Phase7 Expired Batch Product ${suffix}`
    );
    const pastHarvest = new Date(
      Date.now() - 10 * 24 * 60 * 60 * 1000
    ).toISOString();
    const pastExpiry = new Date(
      Date.now() - 5 * 24 * 60 * 60 * 1000
    ).toISOString();
    const expiredBatch = await request(
      `/api/products/${expiredProductId}/batches`,
      {
        method: "POST",
        token: operatorToken,
        body: {
          batchCode: `EXP-${suffix}`,
          harvestDate: pastHarvest,
          expiryDate: pastExpiry,
          quantity: 2,
        },
      }
    );
    assert.equal(expiredBatch.status, 201);
    const expiredOrder = await request("/api/orders", {
      method: "POST",
      token: buyerToken,
      body: {
        productId: expiredProductId,
        quantity: 1,
        deliveryAddress: "House 7, Road 2, Rajshahi",
        paymentMethod: "cash_on_delivery",
      },
    });
    assert.equal(expiredOrder.status, 400);
    assert.equal(await stockOf(expiredProductId), 0);
    pass("expired batches propagate to crop stock and cannot be ordered");

    const sslOrderResponse = await request("/api/orders", {
      method: "POST",
      token: buyerToken,
      body: {
        productId,
        quantity: 1,
        deliveryAddress: "House 7, Road 2, Rajshahi",
        paymentMethod: "sslcommerz",
      },
    });
    assert.equal(sslOrderResponse.status, 201);
    const sslOrderData = sslOrderResponse.body.data as Record<
      string,
      unknown
    >;
    assert.equal(sslOrderData.paymentStatus, "pending");
    const sslOrderId = String(sslOrderData.id);
    pass("sslcommerz orders start with pending payment");

    const otherBuyerInitiate = await request(
      "/api/payments/sslcommerz/initiate",
      {
        method: "POST",
        token: otherBuyerToken,
        body: { orderId: sslOrderId },
      }
    );
    assert.equal(otherBuyerInitiate.status, 403);
    pass("only the buyer owner can initiate payment");

    const initiateResponse = await request(
      "/api/payments/sslcommerz/initiate",
      {
        method: "POST",
        token: buyerToken,
        body: { orderId: sslOrderId },
      }
    );
    assert.equal(initiateResponse.status, 200);
    const paymentSession = initiateResponse.body.data as Record<
      string,
      unknown
    >;
    const gatewayUrl = new URL(String(paymentSession.gatewayUrl));
    assert.equal(gatewayUrl.hostname, "sandbox.sslcommerz.com");
    const sslTranId = String(paymentSession.transactionId);
    assert.equal(sslTranId.length, 30);
    assert.equal(sandboxTransactions.has(sslTranId), true);
    const pendingPayment = await Payment.findOne({
      order: sslOrderId,
    }).lean();
    assert.equal(pendingPayment?.status, "pending");
    pass("sandbox payment session is created with a valid transaction ID and payment history");

    const duplicateInitiate = await request(
      "/api/payments/sslcommerz/initiate",
      {
        method: "POST",
        token: buyerToken,
        body: { orderId: sslOrderId },
      }
    );
    assert.equal(duplicateInitiate.status, 409);
    pass("duplicate payment initiation is rejected");

    const stockBeforeSuccess = await stockOf(productId);
    sandboxValidations.set("phase7-valid-success", {
      status: "VALID",
      amount: Number(sandboxTransactions.get(sslTranId)),
      currency: "BDT",
      tran_id: sslTranId,
    });
    const successCallback = await request(
      "/api/payments/sslcommerz/success",
      {
        method: "POST",
        redirect: "manual",
        body: { val_id: "phase7-valid-success", tran_id: sslTranId },
      }
    );
    assert.equal(successCallback.status, 302);
    assert.match(successCallback.location ?? "", /payment=success/);
    const paidOrder = await Order.findById(sslOrderId).lean();
    const paidPayment = await Payment.findOne({ order: sslOrderId }).lean();
    assert.equal(paidOrder?.paymentStatus, "paid");
    assert.equal(paidPayment?.status, "paid");
    assert.equal(await stockOf(productId), stockBeforeSuccess);
    pass("validated sandbox success updates order and payment without changing reserved stock");

    const replayCallback = await request(
      "/api/payments/sslcommerz/ipn",
      {
        method: "POST",
        body: { val_id: "phase7-valid-success", tran_id: sslTranId },
      }
    );
    assert.equal(replayCallback.status, 200);
    assert.equal((await Payment.findOne({ order: sslOrderId }).lean())?.status, "paid");
    pass("duplicate validated success callback is idempotent");

    const statusResponse = await request(
      "/api/payments/sslcommerz/status"
    );
    assert.equal(statusResponse.status, 200);
    assert.equal(
      (statusResponse.body.data as { enabled: boolean })
        .enabled,
      true
    );
    pass("sandbox payment status reports configured credentials");

    const failedOrderResponse = await request("/api/orders", {
      method: "POST",
      token: buyerToken,
      body: {
        productId,
        quantity: 1,
        deliveryAddress: "House 8, Road 2, Rajshahi",
        paymentMethod: "sslcommerz",
      },
    });
    assert.equal(failedOrderResponse.status, 201);
    const failedOrderId = String(
      (failedOrderResponse.body.data as Record<string, unknown>).id
    );
    const failedInitiation = await request(
      "/api/payments/sslcommerz/initiate",
      { method: "POST", token: buyerToken, body: { orderId: failedOrderId } }
    );
    assert.equal(failedInitiation.status, 200);
    const failedTranId = String(
      (failedInitiation.body.data as Record<string, unknown>).transactionId
    );
    const failCallback = await request(
      "/api/payments/sslcommerz/fail",
      { method: "POST", redirect: "manual", body: { tran_id: failedTranId } }
    );
    assert.match(failCallback.location ?? "", /payment=failed/);
    assert.equal((await Order.findById(failedOrderId).lean())?.paymentStatus, "failed");
    assert.equal((await Payment.findOne({ order: failedOrderId }).lean())?.status, "failed");
    const retryInitiation = await request(
      "/api/payments/sslcommerz/initiate",
      { method: "POST", token: buyerToken, body: { orderId: failedOrderId } }
    );
    assert.equal(retryInitiation.status, 200);
    assert.notEqual(
      (retryInitiation.body.data as Record<string, unknown>).transactionId,
      failedTranId
    );
    sandboxValidations.set("phase7-stale-success", {
      status: "VALID",
      amount: Number(sandboxTransactions.get(failedTranId)),
      currency: "BDT",
      tran_id: failedTranId,
    });
    const staleSuccess = await request(
      "/api/payments/sslcommerz/success",
      {
        method: "POST",
        redirect: "manual",
        body: { val_id: "phase7-stale-success", tran_id: failedTranId },
      }
    );
    assert.match(staleSuccess.location ?? "", /payment=failed/);
    assert.equal((await Order.findById(failedOrderId).lean())?.paymentStatus, "pending");
    assert.equal((await Payment.findOne({ order: failedOrderId }).lean())?.status, "pending");
    pass("sandbox failure records history and allows a fresh retry transaction");

    const cancelGatewayOrder = await request("/api/orders", {
      method: "POST",
      token: buyerToken,
      body: {
        productId,
        quantity: 1,
        deliveryAddress: "House 9, Road 2, Rajshahi",
        paymentMethod: "sslcommerz",
      },
    });
    assert.equal(cancelGatewayOrder.status, 201);
    const cancelGatewayOrderId = String(
      (cancelGatewayOrder.body.data as Record<string, unknown>).id
    );
    const cancelInitiation = await request(
      "/api/payments/sslcommerz/initiate",
      { method: "POST", token: buyerToken, body: { orderId: cancelGatewayOrderId } }
    );
    assert.equal(cancelInitiation.status, 200);
    const cancelTranId = String(
      (cancelInitiation.body.data as Record<string, unknown>).transactionId
    );
    sandboxValidations.set("phase7-wrong-amount", {
      status: "VALID",
      amount: Number(sandboxTransactions.get(cancelTranId)) + 1,
      currency: "BDT",
      tran_id: cancelTranId,
    });
    const wrongValidation = await request(
      "/api/payments/sslcommerz/success",
      { method: "POST", redirect: "manual", body: { val_id: "phase7-wrong-amount", tran_id: cancelTranId } }
    );
    assert.match(wrongValidation.location ?? "", /payment=failed/);
    assert.equal((await Order.findById(cancelGatewayOrderId).lean())?.paymentStatus, "pending");
    sandboxValidations.set("phase7-wrong-currency", {
      status: "VALID",
      amount: Number(sandboxTransactions.get(cancelTranId)),
      currency: "USD",
      tran_id: cancelTranId,
    });
    const wrongCurrency = await request(
      "/api/payments/sslcommerz/success",
      {
        method: "POST",
        redirect: "manual",
        body: { val_id: "phase7-wrong-currency", tran_id: cancelTranId },
      }
    );
    assert.match(wrongCurrency.location ?? "", /payment=failed/);
    assert.equal((await Payment.findOne({ order: cancelGatewayOrderId }).lean())?.status, "pending");
    const cancelCallback = await request(
      "/api/payments/sslcommerz/cancel",
      { method: "POST", redirect: "manual", body: { tran_id: cancelTranId } }
    );
    assert.match(cancelCallback.location ?? "", /payment=cancelled/);
    assert.equal((await Order.findById(cancelGatewayOrderId).lean())?.paymentStatus, "failed");
    assert.equal((await Payment.findOne({ order: cancelGatewayOrderId }).lean())?.status, "cancelled");
    pass("invalid validation cannot pay an order and sandbox cancellation is recorded");

    const buyerAiAttempt = await request("/api/ai/advisory", {
      method: "POST",
      token: buyerToken,
      body: { question: "How should I store potatoes?" },
    });
    assert.equal(buyerAiAttempt.status, 403);
    pass("AI advisory is restricted to operators");

    const aiResponse = await request("/api/ai/advisory", {
      method: "POST",
      token: operatorToken,
      body: {
        question: "How should I store potatoes?",
        productId,
      },
    });
    assert.equal(aiResponse.status, 503);
    pass("AI advisory requires Gemini credentials");

    const descriptionResponse = await request(
      "/api/ai/product-description",
      {
        method: "POST",
        token: operatorToken,
        body: {
          name: "Fresh Potatoes",
          category: "vegetables",
          unit: "kg",
          district: "Rajshahi",
          pricePerUnit: 35,
        },
      }
    );
    assert.equal(descriptionResponse.status, 503);
    pass("AI description generation requires Gemini credentials");

    const cancelledPaymentOrder = await request(
      "/api/orders",
      {
        method: "POST",
        token: buyerToken,
        body: {
          productId,
          quantity: 1,
          deliveryAddress: "House 7, Road 2, Rajshahi",
          paymentMethod: "sslcommerz",
        },
      }
    );
    assert.equal(cancelledPaymentOrder.status, 201);
    const cancelledPaymentOrderId = String(
      (cancelledPaymentOrder.body.data as Record<string, unknown>)
        .id
    );
    await request(
      `/api/orders/${cancelledPaymentOrderId}/status`,
      {
        method: "PATCH",
        token: buyerToken,
        body: { status: "cancelled" },
      }
    );
    const initiateCancelled = await request(
      "/api/payments/sslcommerz/initiate",
      {
        method: "POST",
        token: buyerToken,
        body: { orderId: cancelledPaymentOrderId },
      }
    );
    assert.equal(initiateCancelled.status, 400);
    pass("cancelled orders cannot be paid");

    console.log(`\nPhase 7 suite passed: ${passed} tests`);
  } finally {
    server.close();
    server.closeAllConnections();
    await mongoose.disconnect();
    await closeAuthDatabase();
  }
}

await main();
