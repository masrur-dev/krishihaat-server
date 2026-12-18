import type { Request, Response } from "express";

import { User } from "./user.model";

export const getCurrentUser = async (
  req: Request,
  res: Response
): Promise<void> => {
  const user = await User.findById(req.user?.id)
    .select(
      "name email emailVerified image role phone district address farmName isVerified createdAt updatedAt"
    )
    .lean();

  if (!user) {
    res.status(404).json({
      success: false,
      message: "User not found",
    });
    return;
  }

  res.status(200).json({
    success: true,
    data: {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      image: user.image ?? null,
      role: user.role,
      phone: user.phone,
      district: user.district,
      address: user.address,
      farmName: user.farmName,
      isVerified: user.isVerified,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    },
  });
};
