import "dotenv/config";

function parsePositiveInteger(
  name: string,
  fallback: number
): number {
  const rawValue = process.env[name]?.trim();

  if (!rawValue) {
    return fallback;
  }

  const value = Number(rawValue);

  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`Invalid ${name} configuration`);
  }

  return value;
}

function parseBoolean(
  name: string,
  fallback: boolean
): boolean {
  const rawValue = process.env[name]?.trim().toLowerCase();

  if (!rawValue) {
    return fallback;
  }

  if (["1", "true", "yes", "on"].includes(rawValue)) {
    return true;
  }

  if (["0", "false", "no", "off"].includes(rawValue)) {
    return false;
  }

  throw new Error(`Invalid ${name} configuration`);
}

function assertHttpUrl(name: string, value: string): void {
  try {
    const parsed = new URL(value);

    if (
      parsed.protocol !== "http:" &&
      parsed.protocol !== "https:"
    ) {
      throw new Error("Unsupported protocol");
    }
  } catch {
    throw new Error(`Invalid ${name} configuration`);
  }
}

const nodeEnv = process.env.NODE_ENV ?? "development";
const port = Number(process.env.PORT ?? 5000);
const mongodbUri = process.env.MONGODB_URI;
const betterAuthSecret = process.env.BETTER_AUTH_SECRET;
const betterAuthUrl = process.env.BETTER_AUTH_URL?.trim();
const clientUrlEnv = process.env.CLIENT_URL?.trim();

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("Invalid PORT configuration");
}

if (!mongodbUri) {
  throw new Error("MONGODB_URI is required");
}

if (!betterAuthSecret || betterAuthSecret.length < 32) {
  throw new Error("Invalid BETTER_AUTH_SECRET");
}

if (!betterAuthUrl) {
  throw new Error("BETTER_AUTH_URL is required");
}

assertHttpUrl("BETTER_AUTH_URL", betterAuthUrl);

if (nodeEnv === "production" && !clientUrlEnv) {
  throw new Error("CLIENT_URL is required in production");
}

const clientUrl = clientUrlEnv ?? "http://localhost:3000";

assertHttpUrl("CLIENT_URL", clientUrl);

const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim();
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
const authRateLimitMax = parsePositiveInteger(
  "AUTH_RATE_LIMIT_MAX",
  30
);
const authRateLimitWindowMs = parsePositiveInteger(
  "AUTH_RATE_LIMIT_WINDOW_MS",
  15 * 60 * 1000
);

const googleAuthEnabled = Boolean(
  googleClientId && googleClientSecret
);

const sslcommerzStoreId =
  process.env.SSLCOMMERZ_STORE_ID?.trim();
const sslcommerzStorePassword =
  process.env.SSLCOMMERZ_STORE_PASSWORD?.trim();
const sslcommerzSandbox = parseBoolean(
  "SSLCOMMERZ_SANDBOX",
  true
);
const sslcommerzEnabled = Boolean(
  sslcommerzStoreId && sslcommerzStorePassword
);

const geminiApiKey = process.env.GEMINI_API_KEY?.trim();
const geminiModel =
  process.env.GEMINI_MODEL?.trim() || "gemini-2.0-flash";
const geminiEnabled = Boolean(geminiApiKey);

const config = {
  nodeEnv,
  port,
  clientUrl,
  mongodbUri,
  betterAuthSecret,
  betterAuthUrl,
  jwtIssuer: betterAuthUrl,
  jwtAudience: clientUrl,
  googleClientId,
  googleClientSecret,
  googleAuthEnabled,
  sslcommerzStoreId,
  sslcommerzStorePassword,
  sslcommerzSandbox,
  sslcommerzEnabled,
  geminiApiKey,
  geminiModel,
  geminiEnabled,
  authRateLimitMax,
  authRateLimitWindowMs,
};

export default config;
