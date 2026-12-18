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
process.env.GOOGLE_CLIENT_ID = "test-google-client-id";
process.env.GOOGLE_CLIENT_SECRET = "test-google-client-secret";

const { default: app } = await import("../src/app");
const { default: connectDB } = await import("../src/config/db");
const { default: mongoose } = await import("mongoose");
const { closeAuthDatabase } = await import(
  "../src/config/auth"
);
const { Product } = await import(
  "../src/modules/product/product.model"
);
const { Order } = await import(
  "../src/modules/order/order.model"
);
const { User } = await import(
  "../src/modules/user/user.model"
);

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
  cookie?: string;
  token?: string;
}

interface ApiResponse {
  status: number;
  body: Record<string, unknown>;
  cookies: string[];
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

  if (options.cookie) {
    headers.Cookie = options.cookie;
  }

  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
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
    cookies: response.headers.getSetCookie(),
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
  const response = await request(
    "/api/auth/sign-up/email",
    {
      method: "POST",
      body: {
        name: "Order Test User",
        email,
        password: PASSWORD,
        phone: "01712345678",
        district: "Dhaka",
        role: "user",
        ...overrides,
      },
    }
  );

  assert.equal(response.status, 200);
}

async function login(
  email: string
): Promise<{ cookie: string; user: Record<string, unknown> }> {
  const response = await request(
    "/api/auth/sign-in/email",
    {
      method: "POST",
      body: { email, password: PASSWORD },
    }
  );

  assert.equal(response.status, 200);

  return {
    user: (response.body.user ?? {}) as Record<
      string,
      unknown
    >,
    cookie: mergeCookies(response.cookies),
  };
}

async function getToken(cookie: string): Promise<string> {
  const response = await request("/api/auth/token", {
    cookie,
  });

  assert.equal(response.status, 200);
  assert.equal(typeof response.body.token, "string");

  return response.body.token as string;
}

async function createProduct(
  token: string,
  overrides: Record<string, unknown> = {}
): Promise<ApiResponse> {
  return request("/api/products", {
    method: "POST",
    token,
    body: {
      name: `Order Test Harvest ${suffix}`,
      category: "vegetables",
      description: "Fresh vegetables for order tests.",
      pricePerUnit: 100,
      unit: "kg",
      quantityAvailable: 5,
      district: "Rajshahi",
      images: [],
      isAvailable: true,
      ...overrides,
    },
  });
}

function orderPayload(
  productId: string,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    productId,
    quantity: 2,
    deliveryAddress: "House 12, Road 5, Dhaka",
    buyerNote: "Deliver in the morning",
    paymentMethod: "cash_on_delivery",
    ...overrides,
  };
}

async function createOrder(
  token: string,
  productId: string,
  overrides: Record<string, unknown> = {}
): Promise<ApiResponse> {
  return request("/api/orders", {
    method: "POST",
    token,
    body: orderPayload(productId, overrides),
  });
}

function orderList(
  response: ApiResponse
): Array<Record<string, unknown>> {
  const data = response.body.data as {
    orders?: Array<Record<string, unknown>>;
  };
  return data?.orders ?? [];
}

async function updateStatus(
  token: string,
  orderId: string,
  status: string
): Promise<ApiResponse> {
  return request(`/api/orders/${orderId}/status`, {
    method: "PATCH",
    token,
    body: { status },
  });
}

async function stockOf(productId: string): Promise<number> {
  const product = await Product.findById(productId).lean();
  assert.ok(product);
  return product.quantityAvailable;
}

async function main(): Promise<void> {
  await connectDB();

  const server: Server = app.listen(port);

  await once(server, "listening");

  const adminEmail = `phase5.test.admin.${suffix}@example.com`;

  try {
    const operatorOneEmail = `phase5.test.operator1.${suffix}@example.com`;
    const operatorTwoEmail = `phase5.test.operator2.${suffix}@example.com`;
    const buyerOneEmail = `phase5.test.buyer1.${suffix}@example.com`;
    const buyerTwoEmail = `phase5.test.buyer2.${suffix}@example.com`;

    await registerUser(operatorOneEmail, {
      name: "Order Operator One",
      role: "operator",
      farmName: "Rajshahi Order Farm",
      district: "Rajshahi",
    });
    await registerUser(operatorTwoEmail, {
      name: "Order Operator Two",
      role: "operator",
      farmName: "Dinajpur Order Farm",
      district: "Dinajpur",
    });
    await registerUser(buyerOneEmail, {
      name: "Order Buyer One",
    });
    await registerUser(buyerTwoEmail, {
      name: "Order Buyer Two",
    });
    await registerUser(adminEmail, {
      name: "Order Admin",
    });

    const operatorOneLogin = await login(operatorOneEmail);
    const operatorTwoLogin = await login(operatorTwoEmail);
    const buyerOneLogin = await login(buyerOneEmail);
    const buyerTwoLogin = await login(buyerTwoEmail);
    const operatorOneToken = await getToken(
      operatorOneLogin.cookie
    );
    const operatorTwoToken = await getToken(
      operatorTwoLogin.cookie
    );
    const buyerOneToken = await getToken(buyerOneLogin.cookie);
    const buyerTwoToken = await getToken(buyerTwoLogin.cookie);
    const operatorOneId = String(
      operatorOneLogin.user.id
    );
    const buyerOneId = String(buyerOneLogin.user.id);

    const adminRecord = await User.findOne({
      email: adminEmail,
    });

    assert.ok(adminRecord);
    await User.updateOne(
      { _id: adminRecord._id },
      { $set: { role: "admin" } }
    );

    const adminLogin = await login(adminEmail);
    const adminToken = await getToken(adminLogin.cookie);

    const productAResponse = await createProduct(
      operatorOneToken,
      {
        name: `Order Product A ${suffix}`,
        quantityAvailable: 5,
        pricePerUnit: 100,
      }
    );
    const productAId = String(
      (productAResponse.body.data as Record<string, unknown>)
        .id
    );

    assert.equal(productAResponse.status, 201);

    const productBResponse = await createProduct(
      operatorOneToken,
      {
        name: `Order Product B ${suffix}`,
        quantityAvailable: 3,
        pricePerUnit: 50,
      }
    );
    const productBId = String(
      (productBResponse.body.data as Record<string, unknown>)
        .id
    );

    assert.equal(productBResponse.status, 201);

    const unavailableProduct = await createProduct(
      operatorOneToken,
      {
        name: `Unavailable Product ${suffix}`,
        quantityAvailable: 2,
        isAvailable: false,
      }
    );
    const unavailableProductId = String(
      (
        unavailableProduct.body.data as Record<
          string,
          unknown
        >
      ).id
    );

    assert.equal(unavailableProduct.status, 201);

    assert.equal(
      (
        await request("/api/orders", {
          method: "POST",
          body: orderPayload(productAId),
        })
      ).status,
      401
    );
    assert.equal(
      (
        await createOrder(operatorOneToken, productAId)
      ).status,
      403
    );
    assert.equal(
      (await createOrder(adminToken, productAId)).status,
      403
    );
    assert.equal(
      (
        await createOrder(
          buyerOneToken,
          "507f1f77bcf86cd799439011"
        )
      ).status,
      404
    );
    pass(
      "order creation is restricted to authenticated buyers and valid products"
    );

    const orderAResponse = await createOrder(
      buyerOneToken,
      productAId
    );
    const orderA = orderAResponse.body
      .data as Record<string, unknown>;

    assert.equal(orderAResponse.status, 201);
    assert.equal(orderA.status, "pending");
    assert.equal(orderA.quantity, 2);
    assert.equal(orderA.unitPrice, 100);
    assert.equal(orderA.totalPrice, 200);
    assert.equal(orderA.paymentMethod, "cash_on_delivery");
    assert.equal(orderA.deliveryAddress, "House 12, Road 5, Dhaka");
    assert.equal(orderA.buyerNote, "Deliver in the morning");
    assert.equal(
      (orderA.buyer as Record<string, unknown>).id,
      buyerOneId
    );
    assert.equal(
      (orderA.operator as Record<string, unknown>).id,
      operatorOneId
    );
    assert.equal(
      (orderA.product as Record<string, unknown>).id,
      productAId
    );
    assert.equal(await stockOf(productAId), 3);

    const persistedOrder = await Order.findById(
      String(orderA.id)
    ).lean();

    assert.ok(persistedOrder);
    assert.equal(persistedOrder.status, "pending");
    assert.equal(persistedOrder.totalPrice, 200);
    pass(
      "buyer pre-order reserves stock and stores price snapshot"
    );

    const invalidQuantityZero = await createOrder(
      buyerOneToken,
      productAId,
      { quantity: 0 }
    );
    const invalidQuantityNegative = await createOrder(
      buyerOneToken,
      productAId,
      { quantity: -1 }
    );
    const invalidProductId = await createOrder(
      buyerOneToken,
      "not-an-object-id"
    );
    const shortAddress = await createOrder(
      buyerOneToken,
      productAId,
      { deliveryAddress: "abc" }
    );
    const invalidPayment = await createOrder(
      buyerOneToken,
      productAId,
      { paymentMethod: "online" }
    );
    const statusInjection = await createOrder(
      buyerOneToken,
      productAId,
      { status: "confirmed" }
    );
    const buyerInjection = await createOrder(
      buyerOneToken,
      productAId,
      { buyer: buyerOneId }
    );
    const insufficientStock = await createOrder(
      buyerOneToken,
      productAId,
      { quantity: 10 }
    );
    const unavailableOrder = await createOrder(
      buyerOneToken,
      unavailableProductId
    );

    assert.equal(invalidQuantityZero.status, 400);
    assert.equal(invalidQuantityNegative.status, 400);
    assert.equal(invalidProductId.status, 400);
    assert.equal(shortAddress.status, 400);
    assert.equal(invalidPayment.status, 400);
    assert.equal(statusInjection.status, 400);
    assert.equal(buyerInjection.status, 400);
    assert.equal(insufficientStock.status, 400);
    assert.equal(unavailableOrder.status, 400);
    assert.equal(await stockOf(productAId), 3);
    assert.equal(await stockOf(unavailableProductId), 2);
    pass(
      "order validation rejects invalid quantities, fields and stock requests"
    );

    const concurrentOrders = await Promise.all([
      createOrder(buyerOneToken, productBId, { quantity: 2 }),
      createOrder(buyerOneToken, productBId, { quantity: 2 }),
      createOrder(buyerOneToken, productBId, { quantity: 2 }),
    ]);
    const successfulConcurrent = concurrentOrders.filter(
      (response) => response.status === 201
    );
    const rejectedConcurrent = concurrentOrders.filter(
      (response) => response.status !== 201
    );

    assert.equal(successfulConcurrent.length, 1);
    assert.equal(rejectedConcurrent.length, 2);
    for (const response of rejectedConcurrent) {
      assert.ok(
        response.status === 400 || response.status === 409
      );
    }
    assert.equal(await stockOf(productBId), 1);
    pass(
      "concurrent pre-orders cannot oversell available stock"
    );

    const myOrders = await request("/api/orders/my", {
      token: buyerOneToken,
    });
    const otherBuyerOrders = await request(
      "/api/orders/my",
      { token: buyerTwoToken }
    );

    assert.equal(myOrders.status, 200);
    assert.ok(
      orderList(myOrders).some(
        (order) => order.id === orderA.id
      )
    );
    assert.equal(
      orderList(otherBuyerOrders).some(
        (order) => order.id === orderA.id
      ),
      false
    );
    assert.equal(
      (
        await request("/api/orders/my", {
          token: operatorOneToken,
        })
      ).status,
      403
    );
    pass(
      "buyers can view only their own order history"
    );

    const incomingOrders = await request(
      "/api/orders/incoming",
      { token: operatorOneToken }
    );
    const otherIncoming = await request(
      "/api/orders/incoming",
      { token: operatorTwoToken }
    );

    assert.equal(incomingOrders.status, 200);
    assert.ok(
      orderList(incomingOrders).some(
        (order) => order.id === orderA.id
      )
    );
    assert.equal(
      orderList(otherIncoming).some(
        (order) => order.id === orderA.id
      ),
      false
    );
    assert.equal(
      (
        await request("/api/orders/incoming", {
          token: buyerOneToken,
        })
      ).status,
      403
    );
    assert.equal(
      (await request("/api/orders/incoming")).status,
      401
    );
    pass(
      "operators can view only their own incoming orders"
    );

    const orderId = String(orderA.id);

    assert.equal(
      (
        await request(`/api/orders/${orderId}`, {
          token: buyerOneToken,
        })
      ).status,
      200
    );
    assert.equal(
      (
        await request(`/api/orders/${orderId}`, {
          token: buyerTwoToken,
        })
      ).status,
      403
    );
    assert.equal(
      (
        await request(`/api/orders/${orderId}`, {
          token: operatorOneToken,
        })
      ).status,
      200
    );
    assert.equal(
      (
        await request(`/api/orders/${orderId}`, {
          token: operatorTwoToken,
        })
      ).status,
      403
    );
    assert.equal(
      (
        await request(`/api/orders/${orderId}`, {
          token: adminToken,
        })
      ).status,
      200
    );
    assert.equal(
      (
        await request("/api/orders/not-an-id", {
          token: buyerOneToken,
        })
      ).status,
      400
    );
    assert.equal(
      (
        await request(
          "/api/orders/507f1f77bcf86cd799439011",
          { token: buyerOneToken }
        )
      ).status,
      404
    );
    pass(
      "order details enforce buyer, operator and admin access"
    );

    const adminOrders = await request(
      `/api/orders?status=pending&limit=5&search=${encodeURIComponent("House 12")}`,
      { token: adminToken }
    );
    const adminPendingData = adminOrders.body.data as {
      orders?: Array<Record<string, unknown>>;
      pagination?: Record<string, number>;
    };

    assert.equal(adminOrders.status, 200);
    assert.ok(
      (adminPendingData.orders ?? []).some(
        (order) => order.id === orderA.id
      )
    );
    assert.equal(adminPendingData.pagination?.page, 1);
    assert.equal(adminPendingData.pagination?.limit, 5);

    const adminDelivered = await request(
      "/api/orders?status=delivered",
      { token: adminToken }
    );

    assert.equal(adminDelivered.status, 200);
    assert.equal(
      orderList(adminDelivered).some(
        (order) => order.id === orderA.id
      ),
      false
    );
    assert.equal(
      (
        await request("/api/orders", {
          token: buyerOneToken,
        })
      ).status,
      403
    );
    assert.equal(
      (
        await request("/api/orders", {
          token: operatorOneToken,
        })
      ).status,
      403
    );
    assert.equal(
      (
        await request("/api/orders?status=invalid", {
          token: adminToken,
        })
      ).status,
      400
    );
    assert.equal(
      (
        await request("/api/orders?limit=100", {
          token: adminToken,
        })
      ).status,
      400
    );
    pass(
      "admin can oversee and filter all orders"
    );

    assert.equal(
      (
        await updateStatus(
          buyerOneToken,
          orderId,
          "confirmed"
        )
      ).status,
      403
    );
    assert.equal(
      (
        await updateStatus(
          operatorTwoToken,
          orderId,
          "confirmed"
        )
      ).status,
      403
    );
    assert.equal(
      (
        await updateStatus(adminToken, orderId, "confirmed")
      ).status,
      403
    );
    assert.equal(
      (
        await request(`/api/orders/${orderId}/status`, {
          method: "PATCH",
          token: operatorOneToken,
          body: { status: "pending" },
        })
      ).status,
      400
    );
    pass(
      "order confirmation is restricted to the assigned operator"
    );

    const confirmedOrder = await updateStatus(
      operatorOneToken,
      orderId,
      "confirmed"
    );

    assert.equal(confirmedOrder.status, 200);
    assert.equal(
      (confirmedOrder.body.data as Record<string, unknown>)
        .status,
      "confirmed"
    );
    assert.equal(await stockOf(productAId), 3);
    assert.equal(
      (
        await updateStatus(buyerOneToken, orderId, "cancelled")
      ).status,
      403
    );
    assert.equal(
      (
        await updateStatus(
          operatorOneToken,
          orderId,
          "cancelled"
        )
      ).status,
      403
    );
    assert.equal(
      (
        await updateStatus(
          operatorTwoToken,
          orderId,
          "delivered"
        )
      ).status,
      403
    );

    const deliveredOrder = await updateStatus(
      operatorOneToken,
      orderId,
      "delivered"
    );

    assert.equal(deliveredOrder.status, 200);
    assert.equal(
      (deliveredOrder.body.data as Record<string, unknown>)
        .status,
      "delivered"
    );
    assert.equal(await stockOf(productAId), 3);
    assert.equal(
      (
        await updateStatus(adminToken, orderId, "cancelled")
      ).status,
      400
    );
    assert.equal(
      (
        await updateStatus(
          operatorOneToken,
          orderId,
          "confirmed"
        )
      ).status,
      400
    );
    pass(
      "orders follow pending, confirmed and delivered transitions securely"
    );

    const orderDResponse = await createOrder(
      buyerOneToken,
      productAId,
      { quantity: 1 }
    );
    const orderDId = String(
      (orderDResponse.body.data as Record<string, unknown>)
        .id
    );

    assert.equal(orderDResponse.status, 201);
    assert.equal(await stockOf(productAId), 2);
    assert.equal(
      (
        await updateStatus(
          operatorOneToken,
          orderDId,
          "confirmed"
        )
      ).status,
      200
    );

    const adminCancelled = await updateStatus(
      adminToken,
      orderDId,
      "cancelled"
    );

    assert.equal(adminCancelled.status, 200);
    assert.equal(
      (adminCancelled.body.data as Record<string, unknown>)
        .status,
      "cancelled"
    );
    assert.equal(await stockOf(productAId), 3);
    assert.equal(
      (
        await updateStatus(
          adminToken,
          orderDId,
          "cancelled"
        )
      ).status,
      400
    );
    assert.equal(await stockOf(productAId), 3);
    pass(
      "admin can cancel confirmed orders and stock is restored once"
    );

    const orderEResponse = await createOrder(
      buyerOneToken,
      productAId,
      { quantity: 1 }
    );
    const orderEId = String(
      (orderEResponse.body.data as Record<string, unknown>)
        .id
    );

    assert.equal(orderEResponse.status, 201);
    assert.equal(await stockOf(productAId), 2);

    const buyerCancelled = await updateStatus(
      buyerOneToken,
      orderEId,
      "cancelled"
    );

    assert.equal(buyerCancelled.status, 200);
    assert.equal(await stockOf(productAId), 3);

    const orderFResponse = await createOrder(
      buyerOneToken,
      productAId,
      { quantity: 1 }
    );
    const orderFId = String(
      (orderFResponse.body.data as Record<string, unknown>)
        .id
    );

    assert.equal(orderFResponse.status, 201);
    assert.equal(await stockOf(productAId), 2);
    assert.equal(
      (
        await updateStatus(
          buyerTwoToken,
          orderFId,
          "cancelled"
        )
      ).status,
      403
    );
    assert.equal(
      (
        await updateStatus(
          operatorTwoToken,
          orderFId,
          "cancelled"
        )
      ).status,
      403
    );

    const operatorCancelled = await updateStatus(
      operatorOneToken,
      orderFId,
      "cancelled"
    );

    assert.equal(operatorCancelled.status, 200);
    assert.equal(await stockOf(productAId), 3);
    pass(
      "buyer and assigned operator can cancel pending orders and restore stock"
    );

    assert.equal(
      (
        await request(`/api/products/${productAId}`, {
          method: "DELETE",
          token: operatorOneToken,
        })
      ).status,
      409
    );
    assert.ok(await Product.findById(productAId));
    pass(
      "products with existing orders cannot be deleted"
    );

    console.log(`\nAll ${passed} order tests passed.`);
  } finally {
    if (adminEmail) {
      await User.updateOne(
        { email: adminEmail },
        { $set: { role: "user" } }
      );
    }

    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });

    await mongoose.disconnect();
    await closeAuthDatabase();
  }
}

try {
  await main();
} catch (error) {
  console.error("Order test failed:");
  console.error(
    error instanceof Error ? error.message : error
  );
  process.exitCode = 1;

  try {
    await User.updateOne(
      { email: `phase5.test.admin.${suffix}@example.com` },
      { $set: { role: "user" } }
    );
  } catch {
    // Ignore cleanup errors during failure handling.
  }

  try {
    await mongoose.disconnect();
    await closeAuthDatabase();
  } catch {
    // Ignore disconnect errors during failure cleanup.
  }
}
