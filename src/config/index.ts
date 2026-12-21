import "dotenv/config";
import { isIP } from "node:net";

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

function normalizeHttpUrl(
  name: string,
  value: string,
  originOnly = false
): string {
  let parsed: URL;

  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`Invalid ${name} configuration`);
  }

  if (
    parsed.protocol !== "http:" &&
    parsed.protocol !== "https:"
  ) {
    throw new Error(`Invalid ${name} configuration`);
  }

  if (
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error(`Invalid ${name} configuration`);
  }

  if (originOnly) {
    return parsed.origin;
  }

  return `${parsed.origin}${parsed.pathname}`.replace(
    /\/+$/,
    ""
  ) || parsed.origin;
}

function isLocalhostUrl(value: string): boolean {
  const { hostname } = new URL(value);

  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname === "[::1]"
  );
}

function assertProductionHttps(
  name: string,
  value: string
): void {
  if (
    value.startsWith("http://") &&
    !isLocalhostUrl(value)
  ) {
    throw new Error(
      `${name} must use HTTPS in production`
    );
  }
}

function parseTrustedOrigins(
  rawValue: string | undefined
): string[] {
  if (!rawValue) {
    return [];
  }

  return rawValue
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean)
    .map((origin) =>
      normalizeHttpUrl("TRUSTED_ORIGINS", origin, true)
    );
}

function parseTrustedProxyIps(
  rawValue: string | undefined
): string[] {
  if (!rawValue) return [];

  return [...new Set(rawValue.split(",").map((value) => value.trim()).filter(Boolean))].map((entry) => {
    const separator = entry.lastIndexOf("/");
    const address = separator < 0 ? entry : entry.slice(0, separator);
    const prefix = separator < 0 ? undefined : Number(entry.slice(separator + 1));
    const addressType = isIP(address);
    const maxPrefix = addressType === 4 ? 32 : 128;

    if (
      addressType === 0 ||
      (prefix !== undefined &&
        (!Number.isInteger(prefix) || prefix < 0 || prefix > maxPrefix))
    ) {
      throw new Error("Invalid TRUSTED_PROXY_IPS configuration");
    }

    return entry;
  });
}

const nodeEnv = process.env.NODE_ENV ?? "development";
const port = Number(process.env.PORT ?? 5001);
const mongodbUri = process.env.MONGODB_URI;
const betterAuthSecret = process.env.BETTER_AUTH_SECRET;
const betterAuthUrlEnv =
  process.env.BETTER_AUTH_URL?.trim();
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

if (!betterAuthUrlEnv) {
  throw new Error("BETTER_AUTH_URL is required");
}

const betterAuthUrl = normalizeHttpUrl(
  "BETTER_AUTH_URL",
  betterAuthUrlEnv
);

if (nodeEnv === "production" && !clientUrlEnv) {
  throw new Error("CLIENT_URL is required in production");
}

const clientUrl = normalizeHttpUrl(
  "CLIENT_URL",
  clientUrlEnv ?? "http://localhost:3000"
);

const extraTrustedOrigins = parseTrustedOrigins(
  process.env.TRUSTED_ORIGINS
);
const trustedProxyIps = parseTrustedProxyIps(
  process.env.TRUSTED_PROXY_IPS
);

if (nodeEnv === "production") {
  assertProductionHttps(
    "BETTER_AUTH_URL",
    betterAuthUrl
  );
  assertProductionHttps("CLIENT_URL", clientUrl);

  for (const origin of extraTrustedOrigins) {
    assertProductionHttps("TRUSTED_ORIGINS", origin);
  }
}

const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim();
const googleClientSecret =
  process.env.GOOGLE_CLIENT_SECRET?.trim();

if (
  Boolean(googleClientId) !== Boolean(googleClientSecret)
) {
  throw new Error(
    "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be configured together"
  );
}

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

if (
  Boolean(sslcommerzStoreId) !==
  Boolean(sslcommerzStorePassword)
) {
  throw new Error(
    "SSLCOMMERZ_STORE_ID and SSLCOMMERZ_STORE_PASSWORD must be configured together"
  );
}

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

const cloudinaryCloudName =
  process.env.CLOUDINARY_CLOUD_NAME?.trim();
const cloudinaryUploadPreset =
  process.env.CLOUDINARY_UPLOAD_PRESET?.trim();

if (
  Boolean(cloudinaryCloudName) !==
  Boolean(cloudinaryUploadPreset)
) {
  throw new Error(
    "CLOUDINARY_CLOUD_NAME and CLOUDINARY_UPLOAD_PRESET must be configured together"
  );
}

const profilePhotoUploadEnabled = Boolean(
  cloudinaryCloudName && cloudinaryUploadPreset
);

const clientOrigin = new URL(clientUrl).origin;
const betterAuthOrigin = new URL(betterAuthUrl).origin;
const trustedOrigins = Array.from(
  new Set([
    clientOrigin,
    betterAuthOrigin,
    ...extraTrustedOrigins,
  ])
);
const sslcommerzCallbackBaseUrl = `${betterAuthUrl}/api/payments/sslcommerz`;
const paymentRedirectUrl = `${clientUrl}/dashboard/buyer`;

const config = {
  nodeEnv,
  port,
  clientUrl,
  clientOrigin,
  mongodbUri,
  betterAuthSecret,
  betterAuthUrl,
  betterAuthOrigin,
  trustedOrigins,
  trustedProxyIps,
  jwtIssuer: betterAuthUrl,
  jwtAudience: clientUrl,
  googleClientId,
  googleClientSecret,
  googleAuthEnabled,
  googleCallbackUrl: `${betterAuthUrl}/api/auth/callback/google`,
  sslcommerzStoreId,
  sslcommerzStorePassword,
  sslcommerzSandbox,
  sslcommerzEnabled,
  sslcommerzCallbackBaseUrl,
  sslcommerzSuccessUrl: `${sslcommerzCallbackBaseUrl}/success`,
  sslcommerzFailUrl: `${sslcommerzCallbackBaseUrl}/fail`,
  sslcommerzCancelUrl: `${sslcommerzCallbackBaseUrl}/cancel`,
  sslcommerzIpnUrl: `${sslcommerzCallbackBaseUrl}/ipn`,
  paymentRedirectUrl,
  geminiApiKey,
  geminiModel,
  geminiEnabled,
  cloudinaryCloudName,
  cloudinaryUploadPreset,
  profilePhotoUploadEnabled,
  authRateLimitMax,
  authRateLimitWindowMs,
};

export default config;
