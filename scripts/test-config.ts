import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";

import dotenv from "dotenv";
dotenv.config();
const runtimeMongoUri = process.env.MONGODB_URI;

const baseEnv = {
  NODE_ENV: "production",
  PORT: "5000",
  MONGODB_URI: "mongodb://127.0.0.1:27017/krishihaat_config_test",
  BETTER_AUTH_SECRET: "config-test-secret-0123456789abcdef",
  BETTER_AUTH_URL: "https://api.krishihaat.test/",
  CLIENT_URL: "https://app.krishihaat.test/",
  TRUSTED_ORIGINS: "https://admin.krishihaat.test/",
  TRUSTED_PROXY_IPS: "10.0.0.0/8,192.0.2.10",
  GOOGLE_CLIENT_ID: "fake-google-client-id",
  GOOGLE_CLIENT_SECRET: "fake-google-client-secret",
  SSLCOMMERZ_STORE_ID: "fake-store-id",
  SSLCOMMERZ_STORE_PASSWORD: "fake-store-password",
  SSLCOMMERZ_SANDBOX: "true",
  GEMINI_API_KEY: "fake-gemini-key",
  GEMINI_MODEL: "gemini-2.5-flash",
  CLOUDINARY_CLOUD_NAME: "fake-cloud",
  CLOUDINARY_UPLOAD_PRESET: "fake-preset",
};

const passed: string[] = [];

function pass(name: string): void {
  passed.push(name);
  console.log(`PASS: ${name}`);
}

const tsxBin = path.resolve(
  process.cwd(),
  "node_modules/.bin/tsx"
);

const configLoader = `
import config from "./src/config/index.ts";
const {
  mongodbUri,
  betterAuthSecret,
  geminiApiKey,
  googleClientSecret,
  sslcommerzStorePassword,
  ...safe
} = config;
console.log(JSON.stringify(safe));
`;

function runConfig(
  overrides: Record<string, string>,
  expectFailure = false
): Record<string, unknown> | string {
  const result = spawnSync(tsxBin, ["-e", configLoader], {
    cwd: process.cwd(),
    env: { ...process.env, ...baseEnv, ...overrides },
    encoding: "utf8",
  });

  if (expectFailure) {
    assert.notEqual(
      result.status,
      0,
      "configuration was expected to fail"
    );
    return `${result.stdout}\n${result.stderr}`;
  }

  assert.equal(
    result.status,
    0,
    `configuration failed: ${result.stderr}`
  );

  return JSON.parse(result.stdout.trim().split("\n").pop() ?? "{}");
}

const productionConfig = runConfig({});

assert.equal(
  productionConfig.betterAuthUrl,
  "https://api.krishihaat.test"
);
assert.equal(
  productionConfig.clientUrl,
  "https://app.krishihaat.test"
);
assert.deepEqual(productionConfig.trustedOrigins, [
  "https://app.krishihaat.test",
  "https://api.krishihaat.test",
  "https://admin.krishihaat.test",
]);
assert.deepEqual(productionConfig.trustedProxyIps, [
  "10.0.0.0/8",
  "192.0.2.10",
]);
assert.equal(
  productionConfig.jwtIssuer,
  "https://api.krishihaat.test"
);
assert.equal(
  productionConfig.jwtAudience,
  "https://app.krishihaat.test"
);
assert.equal(
  productionConfig.googleCallbackUrl,
  "https://api.krishihaat.test/api/auth/callback/google"
);
assert.equal(
  productionConfig.sslcommerzCallbackBaseUrl,
  "https://api.krishihaat.test/api/payments/sslcommerz"
);
assert.equal(
  productionConfig.sslcommerzSuccessUrl,
  "https://api.krishihaat.test/api/payments/sslcommerz/success"
);
assert.equal(
  productionConfig.sslcommerzFailUrl,
  "https://api.krishihaat.test/api/payments/sslcommerz/fail"
);
assert.equal(
  productionConfig.sslcommerzCancelUrl,
  "https://api.krishihaat.test/api/payments/sslcommerz/cancel"
);
assert.equal(
  productionConfig.sslcommerzIpnUrl,
  "https://api.krishihaat.test/api/payments/sslcommerz/ipn"
);
assert.equal(
  productionConfig.paymentRedirectUrl,
  "https://app.krishihaat.test/dashboard/buyer"
);
assert.equal(productionConfig.googleAuthEnabled, true);
assert.equal(productionConfig.sslcommerzEnabled, true);
assert.equal(productionConfig.sslcommerzSandbox, true);
assert.equal(productionConfig.geminiEnabled, true);
assert.equal(productionConfig.geminiModel, "gemini-2.5-flash");
assert.equal(productionConfig.profilePhotoUploadEnabled, true);
pass("production config derives normalized JWT, CORS and callback settings");

const localProduction = runConfig({
  BETTER_AUTH_URL: "http://localhost:5000",
  CLIENT_URL: "http://localhost:3000",
  TRUSTED_ORIGINS: "",
  GEMINI_MODEL: "",
});
assert.equal(localProduction.betterAuthUrl, "http://localhost:5000");
assert.equal(localProduction.geminiModel, "gemini-2.0-flash");
pass("production config permits localhost HTTP and default Gemini model");

const disabledConfig = runConfig({
  GOOGLE_CLIENT_ID: "",
  GOOGLE_CLIENT_SECRET: "",
  SSLCOMMERZ_STORE_ID: "",
  SSLCOMMERZ_STORE_PASSWORD: "",
  GEMINI_API_KEY: "",
  CLOUDINARY_CLOUD_NAME: "",
  CLOUDINARY_UPLOAD_PRESET: "",
});
assert.equal(disabledConfig.googleAuthEnabled, false);
assert.equal(disabledConfig.sslcommerzEnabled, false);
assert.equal(disabledConfig.geminiEnabled, false);
assert.equal(disabledConfig.profilePhotoUploadEnabled, false);
pass("optional integrations stay disabled when credentials are absent");

const cases: Array<[string, Record<string, string>, RegExp]> = [
  [
    "production requires CLIENT_URL",
    { CLIENT_URL: "" },
    /CLIENT_URL is required in production/,
  ],
  [
    "production rejects non-local HTTP origins",
    { CLIENT_URL: "http://app.krishihaat.test" },
    /CLIENT_URL must use HTTPS in production/,
  ],
  [
    "production rejects non-local HTTP auth URL",
    { BETTER_AUTH_URL: "http://api.krishihaat.test" },
    /BETTER_AUTH_URL must use HTTPS in production/,
  ],
  [
    "production rejects non-HTTPS extra trusted origins",
    { TRUSTED_ORIGINS: "http://admin.krishihaat.test" },
    /TRUSTED_ORIGINS must use HTTPS in production/,
  ],
  [
    "invalid trusted origins are rejected",
    { TRUSTED_ORIGINS: "not-a-url" },
    /Invalid TRUSTED_ORIGINS configuration/,
  ],
  [
    "invalid trusted proxy addresses are rejected",
    { TRUSTED_PROXY_IPS: "proxy.example.test" },
    /Invalid TRUSTED_PROXY_IPS configuration/,
  ],
  [
    "Google credentials must be paired",
    { GOOGLE_CLIENT_SECRET: "" },
    /GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET/,
  ],
  [
    "SSLCommerz credentials must be paired",
    { SSLCOMMERZ_STORE_PASSWORD: "" },
    /SSLCOMMERZ_STORE_ID and SSLCOMMERZ_STORE_PASSWORD/,
  ],
  [
    "Cloudinary photo hosting credentials must be paired",
    { CLOUDINARY_UPLOAD_PRESET: "" },
    /CLOUDINARY_CLOUD_NAME and CLOUDINARY_UPLOAD_PRESET/,
  ],
  [
    "BETTER_AUTH_SECRET length is enforced",
    { BETTER_AUTH_SECRET: "too-short" },
    /Invalid BETTER_AUTH_SECRET/,
  ],
  [
    "invalid URLs are rejected",
    { BETTER_AUTH_URL: "ftp://api.krishihaat.test" },
    /Invalid BETTER_AUTH_URL configuration/,
  ],
  [
    "URL credentials and query strings are rejected",
    { CLIENT_URL: "https://user:pass@app.krishihaat.test" },
    /Invalid CLIENT_URL configuration/,
  ],
  [
    "invalid rate limit values are rejected",
    { AUTH_RATE_LIMIT_MAX: "0" },
    /Invalid AUTH_RATE_LIMIT_MAX configuration/,
  ],
];

for (const [name, overrides, pattern] of cases) {
  const output = runConfig(overrides, true) as string;
  assert.match(output, pattern);
  pass(name);
}

process.env.NODE_ENV = baseEnv.NODE_ENV;
process.env.PORT = baseEnv.PORT;
process.env.MONGODB_URI =
  runtimeMongoUri ?? baseEnv.MONGODB_URI;
process.env.BETTER_AUTH_SECRET = baseEnv.BETTER_AUTH_SECRET;
process.env.BETTER_AUTH_URL = baseEnv.BETTER_AUTH_URL;
process.env.CLIENT_URL = baseEnv.CLIENT_URL;
process.env.TRUSTED_ORIGINS = baseEnv.TRUSTED_ORIGINS;
process.env.TRUSTED_PROXY_IPS = baseEnv.TRUSTED_PROXY_IPS;
process.env.GOOGLE_CLIENT_ID = baseEnv.GOOGLE_CLIENT_ID;
process.env.GOOGLE_CLIENT_SECRET = baseEnv.GOOGLE_CLIENT_SECRET;
process.env.SSLCOMMERZ_STORE_ID = baseEnv.SSLCOMMERZ_STORE_ID;
process.env.SSLCOMMERZ_STORE_PASSWORD =
  baseEnv.SSLCOMMERZ_STORE_PASSWORD;
process.env.SSLCOMMERZ_SANDBOX = baseEnv.SSLCOMMERZ_SANDBOX;
process.env.GEMINI_API_KEY = baseEnv.GEMINI_API_KEY;
process.env.GEMINI_MODEL = baseEnv.GEMINI_MODEL;
process.env.CLOUDINARY_CLOUD_NAME = baseEnv.CLOUDINARY_CLOUD_NAME;
process.env.CLOUDINARY_UPLOAD_PRESET =
  baseEnv.CLOUDINARY_UPLOAD_PRESET;

const { default: config } = await import("../src/config/index");
const { default: app } = await import("../src/app");
const { closeAuthDatabase } = await import("../src/config/auth");
const { isGeminiConfigured } = await import(
  "../src/modules/ai/gemini.service"
);
const { isSslcommerzConfigured } = await import(
  "../src/modules/payment/sslcommerz.service"
);

assert.equal(isGeminiConfigured(), true);
assert.equal(isSslcommerzConfigured(), true);
assert.deepEqual(config.trustedOrigins, [
  "https://app.krishihaat.test",
  "https://api.krishihaat.test",
  "https://admin.krishihaat.test",
]);
pass("runtime services read normalized integration configuration");

const server = app.listen(0);
const address = server.address();
assert.ok(address && typeof address === "object");
const baseUrl = `http://127.0.0.1:${address.port}`;

try {
  const allowedPreflight = await fetch(`${baseUrl}/api/crops`, {
    method: "OPTIONS",
    headers: {
      Origin: "https://admin.krishihaat.test",
      "Access-Control-Request-Method": "GET",
    },
  });
  assert.equal(allowedPreflight.status, 204);
  assert.equal(
    allowedPreflight.headers.get("access-control-allow-origin"),
    "https://admin.krishihaat.test"
  );
  assert.equal(
    allowedPreflight.headers.get("access-control-allow-credentials"),
    "true"
  );
  pass("CORS allows only configured trusted origins with credentials");

  const deniedPreflight = await fetch(`${baseUrl}/api/crops`, {
    method: "OPTIONS",
    headers: {
      Origin: "https://evil.example",
      "Access-Control-Request-Method": "GET",
    },
  });
  assert.equal(
    deniedPreflight.headers.get("access-control-allow-origin"),
    null
  );
  pass("CORS omits headers for untrusted origins");

  const unauthenticatedLink = await fetch(
    `${baseUrl}/api/auth/link-social`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://app.krishihaat.test",
      },
      body: JSON.stringify({
        provider: "google",
        callbackURL: "https://app.krishihaat.test/dashboard/profile",
      }),
    }
  );
  assert.equal(unauthenticatedLink.status, 401);
  pass("Google account linking requires an authenticated session");

  const socialResponse = await fetch(
    `${baseUrl}/api/auth/sign-in/social`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://app.krishihaat.test",
      },
      body: JSON.stringify({
        provider: "google",
        callbackURL: "https://app.krishihaat.test/dashboard",
      }),
    }
  );
  assert.equal(socialResponse.status, 200);
  const socialBody = (await socialResponse.json()) as {
    url?: string;
  };
  assert.ok(socialBody.url);
  const googleUrl = new URL(socialBody.url);
  assert.equal(googleUrl.hostname, "accounts.google.com");
  assert.equal(
    googleUrl.searchParams.get("client_id"),
    baseEnv.GOOGLE_CLIENT_ID
  );
  assert.equal(
    googleUrl.searchParams.get("redirect_uri"),
    config.googleCallbackUrl
  );
  pass("Google OAuth uses BETTER_AUTH_URL callback in production");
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
}

console.log(
  `\nConfiguration tests passed: ${passed.length}`
);
