import "dotenv/config";

const port = Number(process.env.PORT ?? 5000);
const mongodbUri = process.env.MONGODB_URI;
const betterAuthSecret = process.env.BETTER_AUTH_SECRET;
const betterAuthUrl = process.env.BETTER_AUTH_URL;
const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim();
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();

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

const clientUrl = process.env.CLIENT_URL ?? "http://localhost:3000";

const googleAuthEnabled = Boolean(
  googleClientId && googleClientSecret
);

const config = {
  nodeEnv: process.env.NODE_ENV ?? "development",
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
};

export default config;