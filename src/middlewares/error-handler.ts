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
  req: Request,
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
    const isImageUpload =
      req.path === "/api/users/avatar" ||
      req.path === "/api/products/image";
    res.status(413).json({
      success: false,
      message: isImageUpload
        ? "Uploaded image must be 3 MB or smaller"
        : "Request body is too large",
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
