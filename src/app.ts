import express from "express";
import cors from "cors";
import { toNodeHandler } from "better-auth/node";

import config from "./config";
import { auth } from "./config/auth";
import {
  errorHandler,
  notFoundHandler,
} from "./middlewares/error-handler";
import router from "./routes";

const app = express();

// CORS middleware
app.use(
  cors({
    origin: config.clientUrl,
    credentials: true,
  })
);

// Authentication routes
app.all("/api/auth/*splat", toNodeHandler(auth));

// Body parsers
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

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