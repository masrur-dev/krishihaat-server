import type { NextFunction, Request, Response } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";

import config from "../../config";
import type { TUserRole } from "../user/user.interface";

const ALLOWED_ROLES: readonly TUserRole[] = [
  "user",
  "operator",
  "admin",
];

const jwks = createRemoteJWKSet(
  new URL(`${config.betterAuthUrl}/api/auth/jwks`)
);

export interface AuthenticatedUser {
  id: string;
  email?: string;
  name?: string;
  role: TUserRole;
  isVerified: boolean;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

function isUserRole(value: unknown): value is TUserRole {
  return (
    typeof value === "string" &&
    ALLOWED_ROLES.includes(value as TUserRole)
  );
}

export const authenticate = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authorization = req.headers.authorization;

  if (!authorization?.startsWith("Bearer ")) {
    res.status(401).json({
      success: false,
      message: "Authentication token is required",
    });
    return;
  }

  const token = authorization.slice("Bearer ".length).trim();

  if (!token) {
    res.status(401).json({
      success: false,
      message: "Authentication token is required",
    });
    return;
  }

  try {
    const { payload } = await jwtVerify(token, jwks, {
      issuer: config.jwtIssuer,
      audience: config.jwtAudience,
      algorithms: ["EdDSA"],
    });

    if (typeof payload.sub !== "string" || !isUserRole(payload.role)) {
      res.status(401).json({
        success: false,
        message: "Invalid authentication token",
      });
      return;
    }

    req.user = {
      id: payload.sub,
      email:
        typeof payload.email === "string"
          ? payload.email
          : undefined,
      name:
        typeof payload.name === "string"
          ? payload.name
          : undefined,
      role: payload.role,
      isVerified: payload.isVerified === true,
    };

    next();
  } catch {
    res.status(401).json({
      success: false,
      message: "Invalid or expired authentication token",
    });
  }
};

export const authorize =
  (...roles: TUserRole[]) =>
  (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({
        success: false,
        message: "Authentication is required",
      });
      return;
    }

    if (!roles.includes(req.user.role)) {
      res.status(403).json({
        success: false,
        message: "You do not have permission to access this resource",
      });
      return;
    }

    next();
  };
