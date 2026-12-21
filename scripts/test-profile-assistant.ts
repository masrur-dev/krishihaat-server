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
process.env.SSLCOMMERZ_SANDBOX = "true";
process.env.GEMINI_API_KEY = "";
process.env.AI_PROVIDER = "gemini";
process.env.CLOUDINARY_CLOUD_NAME = "test-cloud";
process.env.CLOUDINARY_UPLOAD_PRESET = "test-preset";

const { default: app } = await import("../src/app");
const { default: connectDB } = await import("../src/config/db");
const { default: mongoose } = await import("mongoose");
const { closeAuthDatabase } = await import("../src/config/auth");
const { User } = await import("../src/modules/user/user.model");
const {
  buildAssistantSystemInstruction,
  buildHarvestContext,
} = await import(
  "../src/modules/ai/assistant.service"
);
const { uploadProfilePhotoToHost } = await import(
  "../src/modules/user/profile-photo.service"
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
  rawBody?: Buffer;
  contentType?: string;
  token?: string;
}

interface ApiResponse {
  status: number;
  body: Record<string, unknown>;
}

async function request(
  path: string,
  options: RequestOptions = {}
): Promise<ApiResponse> {
  const headers: Record<string, string> = {
    Origin: clientOrigin,
  };

  let body: string | Buffer | undefined;

  if (options.rawBody !== undefined) {
    body = options.rawBody;
    if (options.contentType) {
      headers["Content-Type"] = options.contentType;
    }
  } else if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }

  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    body,
  });

  const text = await response.text();
  let parsedBody: Record<string, unknown> = {};

  try {
    const parsed: unknown = text ? JSON.parse(text) : {};
    parsedBody =
      parsed && typeof parsed === "object"
        ? (parsed as Record<string, unknown>)
        : {};
  } catch {
    parsedBody = {};
  }

  return { status: response.status, body: parsedBody };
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
        name: "Profile Assistant Test",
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
  const body = (await response.json()) as { token?: unknown };
  assert.equal(typeof body.token, "string");
  return body.token as string;
}

async function main(): Promise<void> {
  await connectDB();
  const server: Server = app.listen(port);
  await once(server, "listening");

  try {
    const buyerEmail = `profile.test.buyer.${suffix}@example.com`;
    const operatorEmail = `profile.test.operator.${suffix}@example.com`;
    const imageUrl =
      "https://res.cloudinary.com/test-cloud/image/upload/v1/avatar.jpg";

    await registerUser(buyerEmail, {
      name: "Profile Buyer",
      image: imageUrl,
    });
    const buyerToken = await getToken(
      await login(buyerEmail)
    );

    const meResponse = await request("/api/users/me", {
      token: buyerToken,
    });
    assert.equal(meResponse.status, 200);
    const me = meResponse.body.data as Record<string, unknown>;
    assert.equal(me.image, imageUrl);
    assert.equal(me.assistantPreference, "krishi_bhai");
    pass("registration stores optional profile photo and default assistant preference");

    const updatePreference = await request("/api/users/me", {
      method: "PATCH",
      token: buyerToken,
      body: { assistantPreference: "krishi_apu" },
    });
    assert.equal(updatePreference.status, 200);
    assert.equal(
      (updatePreference.body.data as Record<string, unknown>)
        .assistantPreference,
      "krishi_apu"
    );
    const persistedBuyer = await User.findOne({
      email: buyerEmail,
    }).lean();
    assert.equal(
      persistedBuyer?.assistantPreference,
      "krishi_apu"
    );
    pass("users can explicitly change assistant preference in users collection");

    const invalidPreference = await request("/api/users/me", {
      method: "PATCH",
      token: buyerToken,
      body: { assistantPreference: "unknown_assistant" },
    });
    assert.equal(invalidPreference.status, 400);
    pass("invalid assistant preference is rejected");

    const injectionAttempt = await request("/api/users/me", {
      method: "PATCH",
      token: buyerToken,
      body: { role: "admin", isVerified: true },
    });
    assert.equal(injectionAttempt.status, 400);
    pass("profile update still rejects privileged field injection");

    const presetUpdate = await request("/api/users/me", {
      method: "PATCH",
      token: buyerToken,
      body: { image: "/avatars/sun.svg" },
    });
    assert.equal(presetUpdate.status, 200);
    assert.equal(
      (presetUpdate.body.data as Record<string, unknown>).image,
      "/avatars/sun.svg"
    );
    pass("avatar picker preset is stored on the user");

    const insecureImage = await request("/api/users/me", {
      method: "PATCH",
      token: buyerToken,
      body: { image: "http://example.com/avatar.jpg" },
    });
    assert.equal(insecureImage.status, 400);
    pass("profile images must use HTTPS or an approved preset");

    const removedImage = await request("/api/users/me", {
      method: "PATCH",
      token: buyerToken,
      body: { image: null },
    });
    assert.equal(removedImage.status, 200);
    assert.equal(
      (removedImage.body.data as Record<string, unknown>).image,
      null
    );
    pass("profile photo can be removed");

    const invalidUpload = await request("/api/users/avatar", {
      method: "POST",
      rawBody: Buffer.from("not-a-real-image"),
      contentType: "image/jpeg",
    });
    assert.equal(invalidUpload.status, 400);
    assert.match(
      String(invalidUpload.body.message),
      /JPEG, PNG or WebP/
    );
    pass("profile photo upload validates image bytes and content type");

    const oversizedPhoto = await request("/api/users/avatar", {
      method: "POST",
      rawBody: Buffer.alloc(3 * 1024 * 1024 + 1),
      contentType: "image/png",
    });
    assert.equal(oversizedPhoto.status, 413);
    assert.equal(
      oversizedPhoto.body.message,
      "Uploaded image must be 3 MB or smaller"
    );
    pass("oversized profile images return a clear 413 response");

    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response(JSON.stringify({
      secure_url: "https://res.cloudinary.com/test-cloud/image/upload/avatar.webp",
    }), { status: 200, headers: { "Content-Type": "application/json" } });
    try {
      const samples = [
        Buffer.from([0xff, 0xd8, 0xff, 0x00]),
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        Buffer.from("RIFF0000WEBP"),
      ];
      for (const sample of samples) {
        assert.equal((await uploadProfilePhotoToHost(sample)).ok, true);
      }
      assert.equal((await uploadProfilePhotoToHost(Buffer.alloc(3 * 1024 * 1024 + 1))).invalid, true);
      globalThis.fetch = async () => new Response(JSON.stringify({
        secure_url: "http://example.com/avatar.jpg",
      }), { status: 200 });
      assert.equal((await uploadProfilePhotoToHost(samples[0])).ok, false);
      pass("Cloudinary upload validates JPEG, PNG, WebP, 3 MB limit and secure host URLs");
    } finally {
      globalThis.fetch = originalFetch;
    }

    const anonymousCropUpload = await request("/api/products/image", {
      method: "POST",
      rawBody: Buffer.from("not-an-image"),
      contentType: "image/jpeg",
    });
    assert.equal(anonymousCropUpload.status, 401);
    pass("crop image uploads require an authenticated operator");

    const explicitAssistantEmail = `profile.test.bot.${suffix}@example.com`;
    await registerUser(explicitAssistantEmail, {
      name: "Explicit Assistant Buyer",
      assistantPreference: "krishi_bot",
    });
    const explicitBuyer = await User.findOne({
      email: explicitAssistantEmail,
    }).lean();
    assert.equal(
      explicitBuyer?.assistantPreference,
      "krishi_bot"
    );
    pass("registration can explicitly choose an assistant identity");

    const unauthenticatedAssistant = await request(
      "/api/ai/assistant",
      {
        method: "POST",
        body: {
          message: "Which crops are available today?",
          identity: "krishi_bhai",
        },
      }
    );
    assert.equal(unauthenticatedAssistant.status, 401);
    pass("floating assistant requires authentication");

    const invalidIdentity = await request("/api/ai/assistant", {
      method: "POST",
      token: buyerToken,
      body: {
        message: "Which crops are available today?",
        identity: "wrong_identity",
      },
    });
    assert.equal(invalidIdentity.status, 400);
    pass("assistant endpoint validates selectable identity");

    const assistantGuard = await request("/api/ai/assistant", {
      method: "POST",
      token: buyerToken,
      body: {
        message: "Which crops are available today?",
        identity: "krishi_apu",
      },
    });
    assert.equal(assistantGuard.status, 503);
    assert.match(
      String(assistantGuard.body.message),
      /Gemini AI is not configured/
    );
    pass("assistant returns 503 when server Gemini key is absent");

    const unauthenticatedStream = await request(
      "/api/ai/assistant/stream",
      {
        method: "POST",
        body: {
          message: "Which crops are available today?",
          identity: "krishi_bhai",
        },
      }
    );
    assert.equal(unauthenticatedStream.status, 401);

    const invalidStreamIdentity = await request(
      "/api/ai/assistant/stream",
      {
        method: "POST",
        token: buyerToken,
        body: {
          message: "Which crops are available today?",
          identity: "wrong_identity",
        },
      }
    );
    assert.equal(invalidStreamIdentity.status, 400);

    const streamGuard = await request(
      "/api/ai/assistant/stream",
      {
        method: "POST",
        token: buyerToken,
        body: {
          message: "Which crops are available today?",
          identity: "krishi_apu",
        },
      }
    );
    assert.equal(streamGuard.status, 503);
    assert.match(
      String(streamGuard.body.message),
      /Gemini AI is not configured/
    );
    pass("streaming assistant endpoint preserves auth, validation and 503 guards");

    await registerUser(operatorEmail, {
      name: "Profile Operator",
      role: "operator",
      farmName: "Profile Harvest Farm",
    });
    const operatorToken = await getToken(
      await login(operatorEmail)
    );
    const cropName = `Assistant Context Crop ${suffix}`;
    const createCrop = await request("/api/products", {
      method: "POST",
      token: operatorToken,
      body: {
        name: cropName,
        category: "vegetables",
        description: "Fresh real harvest for assistant context.",
        pricePerUnit: 65,
        unit: "kg",
        quantityAvailable: 5000,
        district: "Rajshahi",
        images: [],
        isAvailable: true,
      },
    });
    assert.equal(createCrop.status, 201);

    const context = await buildHarvestContext();
    assert.match(context, new RegExp(cropName));
    assert.match(context, /BDT 65\.00\/kg/);
    assert.match(context, /available 5000 kg/);
    assert.match(context, /district Rajshahi/);
    pass("assistant context includes live harvest data from crops collection");

    for (const [identity, displayName] of [
      ["krishi_bhai", "Krishi Bhai"],
      ["krishi_apu", "Krishi Apu"],
      ["krishi_bot", "Krishi Bot"],
    ] as const) {
      const instruction = buildAssistantSystemInstruction(identity);
      assert.match(instruction, new RegExp(displayName));
      assert.match(instruction, /natural Bangla/);
      assert.match(instruction, /English/);
    }
    pass("all assistant identities support Bangla and English with live-data guidance");
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });
    await closeAuthDatabase();
    await mongoose.disconnect();
  }
}

await main();
console.log(
  `\nProfile and assistant suite passed: ${passed} tests`
);
