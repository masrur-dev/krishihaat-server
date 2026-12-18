import type { NextFunction, Request, Response } from "express";

interface RateLimitOptions {
  windowMs: number;
  max: number;
}

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

export function createRateLimiter({
  windowMs,
  max,
}: RateLimitOptions) {
  const entries = new Map<string, RateLimitEntry>();

  return (
    req: Request,
    res: Response,
    next: NextFunction
  ): void => {
    const now = Date.now();
    const key = `${req.ip ?? req.socket.remoteAddress ?? "unknown"}:${req.method}:${req.baseUrl}${req.path}`;
    const existing = entries.get(key);
    const entry =
      !existing || existing.resetAt <= now
        ? { count: 0, resetAt: now + windowMs }
        : existing;

    if (entry.count >= max) {
      res.setHeader(
        "Retry-After",
        String(Math.max(1, Math.ceil((entry.resetAt - now) / 1000)))
      );
      res.status(429).json({
        success: false,
        message: "Too many requests. Please try again later.",
      });
      return;
    }

    entry.count += 1;
    entries.set(key, entry);

    if (entries.size > 1000) {
      for (const [entryKey, value] of entries) {
        if (value.resetAt <= now) {
          entries.delete(entryKey);
        }
      }
    }

    next();
  };
}
