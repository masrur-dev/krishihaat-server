import express from "express";
import cors from "cors";
import { toNodeHandler } from "better-auth/node";

import config from "./config";
import { auth } from "./config/auth";
import {
  errorHandler,
  notFoundHandler,
} from "./middlewares/error-handler";
import { createRateLimiter } from "./middlewares/rate-limit";
import { securityHeaders } from "./middlewares/security";
import router from "./routes";

const app = express();

app.disable("x-powered-by");
app.set("trust proxy", config.trustedProxyIps);
app.use(securityHeaders);

// CORS middleware
app.use(
  cors({
    origin: config.trustedOrigins,
    credentials: true,
  })
);

// Rate limit sensitive authentication endpoints
const authRateLimiter = createRateLimiter({
  windowMs: config.authRateLimitWindowMs,
  max: config.authRateLimitMax,
});

app.use("/api/auth/sign-in", authRateLimiter);
app.use("/api/auth/sign-up", authRateLimiter);

// Authentication routes
app.use("/api/auth", (req, _res, next) => {
  req.headers["x-krishihaat-client-ip"] =
    req.ip ?? req.socket.remoteAddress ?? "unknown";
  next();
});
app.all("/api/auth/*splat", toNodeHandler(auth));

// Body parsers
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

// Application routes
app.use("/api", router);

// Root route
app.get("/", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "Welcome to KrishiHaat API",
  });
});

// Error handling
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
