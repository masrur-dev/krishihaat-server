import type { Request, Response } from "express";
import {
  isValidObjectId,
  type QueryFilter,
} from "mongoose";

import type { IUser } from "./user.interface";
import { User } from "./user.model";
import {
  adminUserListQuerySchema,
  updateProfileSchema,
  verifyOperatorSchema,
} from "./user.validation";
import {
  DEFAULT_ASSISTANT_PREFERENCE,
} from "../../constants/assistants";
import {
  isProfilePhotoUploadConfigured,
  uploadProfilePhotoToHost,
} from "./profile-photo.service";

interface PublicUserSource extends IUser {
  _id: { toString(): string };
}

function toPublicUser(user: PublicUserSource) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    emailVerified: user.emailVerified,
    image: user.image ?? null,
    assistantPreference:
      user.assistantPreference ??
      DEFAULT_ASSISTANT_PREFERENCE,
    role: user.role,
    phone: user.phone,
    district: user.district,
    address: user.address,
    farmName: user.farmName,
    isVerified: user.isVerified,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function validationMessage(
  issues: Array<{ message: string }>
): string {
  return issues[0]?.message ?? "Invalid request data";
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export const getCurrentUser = async (
  req: Request,
  res: Response
): Promise<void> => {
  const user = await User.findById(req.user?.id)
    .select(
      "name email emailVerified image assistantPreference role phone district address farmName isVerified createdAt updatedAt"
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
    data: toPublicUser(user),
  });
};

export const updateCurrentUser = async (
  req: Request,
  res: Response
): Promise<void> => {
  const parsed = updateProfileSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: validationMessage(parsed.error.issues),
    });
    return;
  }

  const updates = parsed.data;

  if (Object.keys(updates).length === 0) {
    res.status(400).json({
      success: false,
      message: "At least one profile field is required",
    });
    return;
  }

  const user = await User.findById(req.user?.id);

  if (!user) {
    res.status(404).json({
      success: false,
      message: "User not found",
    });
    return;
  }

  if (user.role === "operator") {
    const nextFarmName =
      updates.farmName !== undefined
        ? updates.farmName
        : user.farmName;

    if (!nextFarmName?.trim()) {
      res.status(400).json({
        success: false,
        message: "Farm name is required for operators",
      });
      return;
    }
  }

  if (updates.name !== undefined) user.name = updates.name;
  if (updates.phone !== undefined) user.phone = updates.phone;
  if (updates.district !== undefined)
    user.district = updates.district;
  if (updates.address !== undefined)
    user.address = updates.address;
  if (updates.farmName !== undefined)
    user.farmName = updates.farmName;
  if (updates.image !== undefined)
    user.image = updates.image;
  if (updates.assistantPreference !== undefined)
    user.assistantPreference =
      updates.assistantPreference;

  await user.save();

  res.status(200).json({
    success: true,
    message: "Profile updated successfully",
    data: toPublicUser(user.toObject()),
  });
};

export const listUsers = async (
  req: Request,
  res: Response
): Promise<void> => {
  const parsed = adminUserListQuerySchema.safeParse(req.query);

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: validationMessage(parsed.error.issues),
    });
    return;
  }

  const { role, verified, search, page, limit } = parsed.data;
  const filter: QueryFilter<IUser> = {};

  if (role) filter.role = role;
  if (verified) filter.isVerified = verified === "true";

  if (search) {
    const regex = new RegExp(escapeRegExp(search), "i");
    filter.$or = [
      { name: regex },
      { email: regex },
      { farmName: regex },
    ];
  }

  const [users, total] = await Promise.all([
    User.find(filter)
      .select(
        "name email emailVerified image assistantPreference role phone district address farmName isVerified createdAt updatedAt"
      )
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    User.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    data: {
      users: users.map((user) => toPublicUser(user)),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    },
  });
};

export const updateOperatorVerification = async (
  req: Request,
  res: Response
): Promise<void> => {
  const parsed = verifyOperatorSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: validationMessage(parsed.error.issues),
    });
    return;
  }

  const userId = String(req.params.id ?? "");

  if (!isValidObjectId(userId)) {
    res.status(400).json({
      success: false,
      message: "Invalid user id",
    });
    return;
  }

  const user = await User.findById(userId);

  if (!user) {
    res.status(404).json({
      success: false,
      message: "User not found",
    });
    return;
  }

  if (user.role !== "operator") {
    res.status(400).json({
      success: false,
      message: "Only operator accounts can be verified",
    });
    return;
  }

  user.isVerified = parsed.data.isVerified;
  await user.save();

  res.status(200).json({
    success: true,
    message: user.isVerified
      ? "Operator verified successfully"
      : "Operator verification revoked",
    data: toPublicUser(user.toObject()),
  });
};

export const uploadProfilePhoto = async (
  req: Request,
  res: Response
): Promise<void> => {
  if (!isProfilePhotoUploadConfigured()) {
    res.status(503).json({
      success: false,
      message: "Profile photo hosting is not configured",
    });
    return;
  }

  if (!Buffer.isBuffer(req.body)) {
    res.status(400).json({
      success: false,
      message:
        "Upload a JPEG, PNG or WebP profile photo up to 3 MB",
    });
    return;
  }

  const result = await uploadProfilePhotoToHost(req.body);

  if (!result.ok || !result.url) {
    res.status(result.invalid ? 400 : 502).json({
      success: false,
      message:
        result.error ?? "Profile photo upload failed",
    });
    return;
  }

  res.status(201).json({
    success: true,
    message: "Profile photo uploaded",
    data: { url: result.url },
  });
};
