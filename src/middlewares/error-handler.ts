import type { NextFunction, Request, Response } from "express";

export const notFoundHandler = (
  req: Request,
  res: Response
): void => {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
};

export const errorHandler = (
  error: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void => {
  const typedError = error as {
    message?: unknown;
    status?: unknown;
    type?: unknown;
  };

  if (
    typedError?.type === "entity.too.large" ||
    typedError?.status === 413
  ) {
    res.status(413).json({
      success: false,
      message: "Profile photo must be 3 MB or smaller",
    });
    return;
  }

  console.error(
    "Unhandled server error:",
    error instanceof Error ? error.message : "Unknown error"
  );

  res.status(500).json({
    success: false,
    message: "Internal server error",
  });
};
