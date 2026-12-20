import { z } from "zod";
import { BANGLADESH_DISTRICTS } from "../../constants/districts";
import {
  ASSISTANT_PREFERENCES,
  DEFAULT_ASSISTANT_PREFERENCE,
} from "../../constants/assistants";

export { DEFAULT_ASSISTANT_PREFERENCE };

export const PROFILE_AVATAR_PRESETS = [
  "/avatars/sprout.svg",
  "/avatars/sun.svg",
  "/avatars/leaf.svg",
  "/avatars/water.svg",
] as const;

const secureImageUrlSchema = z
  .string()
  .trim()
  .max(500, "Profile image URL is too long")
  .url("Invalid profile image URL")
  .refine(
    (value) => {
      try {
        return new URL(value).protocol === "https:";
      } catch {
        return false;
      }
    },
    "Profile image must use HTTPS"
  );

const profileImageSchema = z.union([
  z.enum(PROFILE_AVATAR_PRESETS),
  secureImageUrlSchema,
]);

export const registerUserSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Name must be at least 2 characters")
      .max(100, "Name is too long"),

    email: z
      .string()
      .trim()
      .toLowerCase()
      .email("Invalid email address"),

    password: z
      .string()
      .min(6, "Password must be at least 6 characters")
      .max(128, "Password is too long")
      .regex(/[A-Z]/, "Password must contain an uppercase letter")
      .regex(/[a-z]/, "Password must contain a lowercase letter"),

    phone: z
      .string()
      .trim()
      .regex(/^01[3-9]\d{8}$/, "Invalid Bangladesh phone number"),

    district: z.enum(BANGLADESH_DISTRICTS),

    role: z
      .unknown()
      .transform((value) =>
        value === "operator" ? "operator" : "user"
      ),

    farmName: z
      .string()
      .trim()
      .max(150, "Farm name is too long")
      .optional(),

    image: secureImageUrlSchema.optional(),

    assistantPreference: z
      .enum(ASSISTANT_PREFERENCES)
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (data.role === "operator" && !data.farmName) {
      ctx.addIssue({
        code: "custom",
        path: ["farmName"],
        message: "Farm name is required for operators",
      });
    }
  });

export type TRegisterUser = z.infer<
  typeof registerUserSchema
>;

export const updateProfileSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Name must be at least 2 characters")
      .max(100, "Name is too long"),

    phone: z
      .string()
      .trim()
      .regex(
        /^01[3-9]\d{8}$/,
        "Invalid Bangladesh phone number"
      ),

    district: z.enum(BANGLADESH_DISTRICTS),

    address: z
      .string()
      .trim()
      .max(300, "Address is too long"),

    farmName: z
      .string()
      .trim()
      .min(1, "Farm name cannot be empty")
      .max(150, "Farm name is too long"),

    image: profileImageSchema.nullable(),

    assistantPreference: z.enum(ASSISTANT_PREFERENCES),
  })
  .partial()
  .strict();

export type TUpdateProfile = z.infer<
  typeof updateProfileSchema
>;

export const adminUserListQuerySchema = z.object({
  role: z.enum(["user", "operator", "admin"]).optional(),
  verified: z.enum(["true", "false"]).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(50)
    .default(9),
});

export type TAdminUserListQuery = z.infer<
  typeof adminUserListQuerySchema
>;

export const verifyOperatorSchema = z
  .object({
    isVerified: z.boolean({
      error: "isVerified must be a boolean",
    }),
  })
  .strict();

export type TVerifyOperator = z.infer<
  typeof verifyOperatorSchema
>;