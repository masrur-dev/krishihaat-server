import "dotenv/config";

const port = Number(process.env.PORT ?? 5000);
const mongodbUri = process.env.MONGODB_URI;
const betterAuthSecret = process.env.BETTER_AUTH_SECRET;
const betterAuthUrl = process.env.BETTER_AUTH_URL;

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

const config = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  port,
  clientUrl: process.env.CLIENT_URL ?? "http://localhost:3000",
  mongodbUri,
  betterAuthSecret,
  betterAuthUrl,
};

export default config;