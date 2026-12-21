import assert from "node:assert/strict";
import net from "node:net";
import { once } from "node:events";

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
process.env.AUTH_RATE_LIMIT_MAX = "3";
process.env.AUTH_RATE_LIMIT_WINDOW_MS = "60000";

const { default: app } = await import("../src/app");
const { default: connectDB } = await import("../src/config/db");
const { default: mongoose } = await import("mongoose");
const { closeAuthDatabase } = await import(
  "../src/config/auth"
);

const clientOrigin = "http://localhost:3000";
const suffix = `${Date.now()}.${Math.random()
  .toString(36)
  .slice(2, 8)}`;

let passed = 0;

function pass(name: string): void {
  passed += 1;
  console.log(`PASS: ${name}`);
}

await connectDB();

const server = app.listen(port);

try {
  const health = await fetch(`${baseUrl}/api/health`);

  assert.equal(health.status, 200);
  assert.equal(
    health.headers.get("x-content-type-options"),
    "nosniff"
  );
  assert.equal(health.headers.get("x-frame-options"), "DENY");
  assert.equal(
    health.headers.get("referrer-policy"),
    "strict-origin-when-cross-origin"
  );
  assert.equal(health.headers.get("x-powered-by"), null);
  pass("security headers are set and x-powered-by is disabled");

  const oversizedJson = await fetch(`${baseUrl}/api/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ note: "x".repeat(1024 * 1024) }),
  });
  assert.equal(oversizedJson.status, 413);
  assert.equal(
    (await oversizedJson.json() as { message: string }).message,
    "Request body is too large"
  );
  pass("oversized JSON requests return a route-neutral 413 message");

  let retryAfter: string | null = null;

  for (let attempt = 1; attempt <= 4; attempt += 1) {
    const response = await fetch(
      `${baseUrl}/api/auth/sign-in/email`,
      {
        method: "POST",
        headers: {
          Origin: clientOrigin,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: `ratelimit.${suffix}@example.com`,
          password: "WrongPassword1",
        }),
      }
    );

    if (attempt < 4) {
      assert.notEqual(response.status, 429);
    } else {
      assert.equal(response.status, 429);

      const body = (await response.json()) as {
        success?: boolean;
      };

      assert.equal(body.success, false);
      retryAfter = response.headers.get("retry-after");
      assert.ok(retryAfter);
      assert.ok(Number(retryAfter) >= 1);
    }
  }

  pass("authentication endpoints are rate limited with Retry-After");

  console.log(`\nAll ${passed} security tests passed.`);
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
