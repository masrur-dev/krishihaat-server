import type { Request, Response } from "express";

import type { TUserRole } from "../user/user.interface";

function dashboardResponse(
  req: Request,
  res: Response,
  role: TUserRole,
  message: string
): void {
  res.status(200).json({
    success: true,
    message,
    data: {
      role,
      user: req.user,
    },
  });
}

export const getBuyerDashboard = (
  req: Request,
  res: Response
): void => {
  dashboardResponse(
    req,
    res,
    "user",
    "Buyer dashboard access granted"
  );
};

export const getOperatorDashboard = (
  req: Request,
  res: Response
): void => {
  dashboardResponse(
    req,
    res,
    "operator",
    "Operator dashboard access granted"
  );
};

export const getAdminDashboard = (
  req: Request,
  res: Response
): void => {
  dashboardResponse(
    req,
    res,
    "admin",
    "Admin dashboard access granted"
  );
};
