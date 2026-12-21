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
  includeTestFixtures?: boolean;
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

  const requestUrl = new URL(path, baseUrl);
  if (
    (options.method ?? "GET") === "GET" &&
    requestUrl.pathname.startsWith("/api/products") &&
    options.includeTestFixtures !== false &&
    !requestUrl.searchParams.has("excludeAutomatedTests")
  ) {
    requestUrl.searchParams.set("excludeAutomatedTests", "false");
  }

  const response = await fetch(requestUrl, {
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

function mergeCookies(
  existing: string | undefined,
  setCookies: string[]
): string {
  const jar = new Map<string, string>();

  if (existing) {
    for (const pair of existing.split("; ")) {
      const index = pair.indexOf("=");

      if (index > 0) {
        jar.set(pair.slice(0, index), pair.slice(index + 1));
      }
    }
  }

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
        name: "Product Test User",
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
    cookie: mergeCookies(undefined, response.cookies),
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

function productPayload(
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    name: `Fresh Tomato ${suffix}`,
    category: "vegetables",
    description: "Farm fresh tomatoes from Rajshahi.",
    pricePerUnit: 80,
    unit: "kg",
    quantityAvailable: 50,
    district: "Rajshahi",
    harvestDate: new Date(
      Date.now() + 86_400_000
    ).toISOString(),
    images: ["https://example.com/tomato.jpg"],
    isAvailable: true,
    ...overrides,
  };
}

function productList(
  response: ApiResponse
): Array<Record<string, unknown>> {
  const data = response.body.data as {
    products?: Array<Record<string, unknown>>;
  };
  return data?.products ?? [];
}

async function main(): Promise<void> {
  await connectDB();

  const server: Server = app.listen(port);

  await once(server, "listening");

  try {
    const operatorOneEmail = `phase4.test.operator1.${suffix}@example.com`;
    const operatorTwoEmail = `phase4.test.operator2.${suffix}@example.com`;
    const buyerEmail = `phase4.test.buyer.${suffix}@example.com`;

    await registerUser(operatorOneEmail, {
      name: "Product Operator One",
      role: "operator",
      farmName: "Rajshahi Fresh Farm",
      district: "Rajshahi",
    });
    await registerUser(operatorTwoEmail, {
      name: "Product Operator Two",
      role: "operator",
      farmName: "Dinajpur Mango Farm",
      district: "Dinajpur",
    });
    await registerUser(buyerEmail, {
      name: "Product Test Buyer",
    });

    const operatorOneLogin = await login(operatorOneEmail);
    const operatorTwoLogin = await login(operatorTwoEmail);
    const buyerLogin = await login(buyerEmail);
    const operatorOneToken = await getToken(
      operatorOneLogin.cookie
    );
    const operatorTwoToken = await getToken(
      operatorTwoLogin.cookie
    );
    const buyerToken = await getToken(buyerLogin.cookie);
    const operatorOneId = String(
      operatorOneLogin.user.id
    );

    const publicList = await request(
      `/api/products?search=${encodeURIComponent(suffix)}`
    );

    assert.equal(publicList.status, 200);
    assert.ok(Array.isArray(productList(publicList)));
    pass("product listing is public and supports search");

    assert.equal(
      (
        await request("/api/products", {
          method: "POST",
          body: productPayload(),
        })
      ).status,
      401
    );
    assert.equal(
      (
        await request("/api/products", {
          method: "POST",
          token: buyerToken,
          body: productPayload(),
        })
      ).status,
      403
    );
    pass("only operators can create products");

    const createdResponse = await request(
      "/api/products",
      {
        method: "POST",
        token: operatorOneToken,
        body: productPayload(),
      }
    );
    const createdProduct = createdResponse.body
      .data as Record<string, unknown>;
    const productAId = String(createdProduct.id);

    assert.equal(createdResponse.status, 201);
    assert.equal(
      createdProduct.name,
      `Fresh Tomato ${suffix}`
    );
    assert.equal(createdProduct.category, "vegetables");
    assert.equal(createdProduct.pricePerUnit, 80);
    assert.equal(createdProduct.unit, "kg");
    assert.equal(createdProduct.quantityAvailable, 50);
    assert.equal(createdProduct.district, "Rajshahi");
    assert.equal(createdProduct.isAvailable, true);
    assert.deepEqual(createdProduct.images, [
      "https://example.com/tomato.jpg",
    ]);
    assert.equal(
      (createdProduct.operator as Record<string, unknown>)
        .id,
      operatorOneId
    );
    assert.equal(typeof createdProduct.harvestDate, "string");

    const persistedProduct = await Product.findById(
      productAId
    ).lean();

    assert.ok(persistedProduct);
    assert.equal(persistedProduct.operator.toString(), operatorOneId);
    assert.equal(persistedProduct.pricePerUnit, 80);
    pass("operator can publish a harvest product to MongoDB");

    const productBResponse = await request(
      "/api/products",
      {
        method: "POST",
        token: operatorTwoToken,
        body: productPayload({
          name: `Sweet Mango ${suffix}`,
          category: "fruits",
          district: "Dinajpur",
          unit: "dozen",
          pricePerUnit: 150,
          quantityAvailable: 20,
          images: [],
          description: "Ripe seasonal mangoes.",
        }),
      }
    );
    const productBId = String(
      (productBResponse.body.data as Record<string, unknown>)
        .id
    );

    assert.equal(productBResponse.status, 201);

    const injectedOperator = await request(
      "/api/products",
      {
        method: "POST",
        token: operatorOneToken,
        body: productPayload({
          name: `Injected Operator ${suffix}`,
          operator: String(operatorTwoLogin.user.id),
        }),
      }
    );

    assert.equal(injectedOperator.status, 400);
    assert.equal(
      await Product.countDocuments({
        name: `Injected Operator ${suffix}`,
      }),
      0
    );
    pass(
      "product creation rejects operator ownership injection"
    );

    const invalidCategory = await request(
      "/api/products",
      {
        method: "POST",
        token: operatorOneToken,
        body: productPayload({ category: "electronics" }),
      }
    );
    const negativePrice = await request(
      "/api/products",
      {
        method: "POST",
        token: operatorOneToken,
        body: productPayload({ pricePerUnit: -5 }),
      }
    );
    const zeroPrice = await request("/api/products", {
      method: "POST",
      token: operatorOneToken,
      body: productPayload({ pricePerUnit: 0 }),
    });
    const negativeQuantity = await request(
      "/api/products",
      {
        method: "POST",
        token: operatorOneToken,
        body: productPayload({ quantityAvailable: -1 }),
      }
    );
    const invalidUnit = await request("/api/products", {
      method: "POST",
      token: operatorOneToken,
      body: productPayload({ unit: "box" }),
    });
    const invalidDistrict = await request(
      "/api/products",
      {
        method: "POST",
        token: operatorOneToken,
        body: productPayload({ district: "Atlantis" }),
      }
    );
    const invalidImage = await request(
      "/api/products",
      {
        method: "POST",
        token: operatorOneToken,
        body: productPayload({
          images: ["javascript:alert(1)"],
        }),
      }
    );
    const invalidHarvestDate = await request(
      "/api/products",
      {
        method: "POST",
        token: operatorOneToken,
        body: productPayload({
          harvestDate: "not-a-date",
        }),
      }
    );

    assert.equal(invalidCategory.status, 400);
    assert.equal(negativePrice.status, 400);
    assert.equal(zeroPrice.status, 400);
    assert.equal(negativeQuantity.status, 400);
    assert.equal(invalidUnit.status, 400);
    assert.equal(invalidDistrict.status, 400);
    assert.equal(invalidImage.status, 400);
    assert.equal(invalidHarvestDate.status, 400);
    pass(
      "product validation rejects invalid marketplace data"
    );

    const filteredList = await request(
      `/api/products?district=Rajshahi&category=vegetables&available=true&search=${encodeURIComponent(suffix)}`
    );
    const filteredProducts = productList(filteredList);

    assert.equal(filteredList.status, 200);
    assert.ok(
      filteredProducts.some(
        (product) => product.id === productAId
      )
    );
    const publicMarketplaceList = await request(
      `/api/products?search=${encodeURIComponent(suffix)}&excludeAutomatedTests=true`
    );
    assert.equal(publicMarketplaceList.status, 200);
    assert.equal(productList(publicMarketplaceList).length, 0);
    const defaultMarketplaceList = await request(
      `/api/products?search=${encodeURIComponent(suffix)}`,
      { includeTestFixtures: false }
    );
    assert.equal(productList(defaultMarketplaceList).length, 0);
    pass("public marketplace excludes automated test operators by default");
    assert.equal(
      filteredProducts.some(
        (product) => product.id === productBId
      ),
      false
    );
    assert.equal(
      (
        await request("/api/products?category=invalid")
      ).status,
      400
    );
    assert.equal(
      (await request("/api/products?limit=100")).status,
      400
    );
    pass(
      "product listing filters by district, category and availability"
    );

    const detailResponse = await request(
      `/api/products/${productAId}`
    );
    const detailProduct = detailResponse.body
      .data as Record<string, unknown>;
    const detailOperator = detailProduct.operator as Record<
      string,
      unknown
    >;

    assert.equal(detailResponse.status, 200);
    assert.equal(detailProduct.id, productAId);
    assert.equal(
      (
        await request(
          `/api/products/${productAId}?excludeAutomatedTests=true`
        )
      ).status,
      404
    );
    assert.equal(detailOperator.id, operatorOneId);
    assert.equal(detailOperator.name, "Product Operator One");
    assert.equal(
      detailOperator.farmName,
      "Rajshahi Fresh Farm"
    );
    assert.equal(detailOperator.isVerified, false);
    pass("crop responses include live farm verification status");
    assert.equal(
      (await request("/api/products/not-an-id")).status,
      400
    );
    assert.equal(
      (
        await request(
          "/api/products/507f1f77bcf86cd799439011"
        )
      ).status,
      404
    );
    pass(
      "product details include operator farm information and validate ids"
    );

    const myProductsOne = await request(
      "/api/products/mine",
      { token: operatorOneToken }
    );
    const myProductsTwo = await request(
      "/api/products/mine",
      { token: operatorTwoToken }
    );
    const myProductsOneData = productList(myProductsOne);

    assert.equal(myProductsOne.status, 200);
    assert.ok(
      myProductsOneData.some(
        (product) => product.id === productAId
      )
    );
    assert.equal(
      myProductsOneData.some(
        (product) => product.id === productBId
      ),
      false
    );
    assert.equal(
      productList(myProductsTwo).some(
        (product) => product.id === productAId
      ),
      false
    );
    assert.equal(
      (
        await request("/api/products/mine", {
          token: buyerToken,
        })
      ).status,
      403
    );
    assert.equal(
      (await request("/api/products/mine")).status,
      401
    );
    pass(
      "operators can list only their own inventory"
    );

    const otherOperatorUpdate = await request(
      `/api/products/${productAId}`,
      {
        method: "PATCH",
        token: operatorTwoToken,
        body: { pricePerUnit: 10 },
      }
    );
    const otherOperatorDelete = await request(
      `/api/products/${productAId}`,
      {
        method: "DELETE",
        token: operatorTwoToken,
      }
    );
    const buyerUpdate = await request(
      `/api/products/${productAId}`,
      {
        method: "PATCH",
        token: buyerToken,
        body: { pricePerUnit: 10 },
      }
    );
    const buyerDelete = await request(
      `/api/products/${productAId}`,
      {
        method: "DELETE",
        token: buyerToken,
      }
    );

    assert.equal(otherOperatorUpdate.status, 403);
    assert.equal(otherOperatorDelete.status, 403);
    assert.equal(buyerUpdate.status, 403);
    assert.equal(buyerDelete.status, 403);
    assert.equal(
      (await Product.findById(productAId).lean())
        ?.pricePerUnit,
      80
    );
    pass(
      "product mutations are restricted to the owning operator"
    );

    const updateResponse = await request(
      `/api/products/${productAId}`,
      {
        method: "PATCH",
        token: operatorOneToken,
        body: {
          pricePerUnit: 95,
          quantityAvailable: 40,
          description: "Updated fresh tomatoes.",
        },
      }
    );
    const updatedProduct = updateResponse.body
      .data as Record<string, unknown>;
    const persistedUpdated = await Product.findById(
      productAId
    ).lean();

    assert.equal(updateResponse.status, 200);
    assert.equal(updatedProduct.pricePerUnit, 95);
    assert.equal(updatedProduct.quantityAvailable, 40);
    assert.equal(
      updatedProduct.description,
      "Updated fresh tomatoes."
    );
    assert.equal(persistedUpdated?.pricePerUnit, 95);
    assert.equal(persistedUpdated?.quantityAvailable, 40);

    const injectionUpdate = await request(
      `/api/products/${productAId}`,
      {
        method: "PATCH",
        token: operatorOneToken,
        body: { operator: operatorOneId },
      }
    );
    const invalidUpdate = await request(
      `/api/products/${productAId}`,
      {
        method: "PATCH",
        token: operatorOneToken,
        body: { pricePerUnit: -10 },
      }
    );
    const emptyUpdate = await request(
      `/api/products/${productAId}`,
      {
        method: "PATCH",
        token: operatorOneToken,
        body: {},
      }
    );

    assert.equal(injectionUpdate.status, 400);
    assert.equal(invalidUpdate.status, 400);
    assert.equal(emptyUpdate.status, 400);
    pass(
      "operator can update inventory and protected fields stay immutable"
    );

    const unavailableUpdate = await request(
      `/api/products/${productBId}`,
      {
        method: "PATCH",
        token: operatorTwoToken,
        body: { isAvailable: false },
      }
    );

    assert.equal(unavailableUpdate.status, 200);
    assert.equal(
      (
        unavailableUpdate.body.data as Record<string, unknown>
      ).isAvailable,
      false
    );

    const defaultList = await request(
      `/api/products?search=${encodeURIComponent(suffix)}`
    );
    const unavailableList = await request(
      `/api/products?available=false&search=${encodeURIComponent(suffix)}`
    );
    const allAvailabilityList = await request(
      `/api/products?available=all&search=${encodeURIComponent(suffix)}`
    );

    assert.equal(
      productList(defaultList).some(
        (product) => product.id === productBId
      ),
      false
    );
    assert.ok(
      productList(unavailableList).some(
        (product) => product.id === productBId
      )
    );
    assert.ok(
      productList(allAvailabilityList).some(
        (product) => product.id === productBId
      )
    );
    assert.ok(
      productList(allAvailabilityList).some(
        (product) => product.id === productAId
      )
    );
    pass(
      "availability filter separates available and unavailable harvests"
    );

    const productCResponse = await request(
      "/api/products",
      {
        method: "POST",
        token: operatorOneToken,
        body: productPayload({
          name: `Delete Candidate ${suffix}`,
        }),
      }
    );
    const productCId = String(
      (productCResponse.body.data as Record<string, unknown>)
        .id
    );

    assert.equal(productCResponse.status, 201);

    const deleteResponse = await request(
      `/api/products/${productCId}`,
      {
        method: "DELETE",
        token: operatorOneToken,
      }
    );

    assert.equal(deleteResponse.status, 200);
    assert.equal(
      await Product.findById(productCId),
      null
    );
    assert.equal(
      (await request(`/api/products/${productCId}`)).status,
      404
    );
    pass("owning operator can delete a product");

    console.log(`\nAll ${passed} product tests passed.`);
  } finally {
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
  console.error("Product test failed:");
  console.error(
    error instanceof Error ? error.message : error
  );
  process.exitCode = 1;

  try {
    await mongoose.disconnect();
    await closeAuthDatabase();
  } catch {
    // Ignore disconnect errors during failure cleanup.
  }
}
