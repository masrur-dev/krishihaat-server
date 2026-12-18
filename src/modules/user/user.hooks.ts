import {
  APIError,
  createAuthMiddleware,
} from "better-auth/api";

import { registerUserSchema } from "./user.validation";

export const validateRegistration = createAuthMiddleware(
  async (ctx) => {
    if (ctx.path !== "/sign-up/email") {
      return;
    }

    const result = registerUserSchema.safeParse(ctx.body);

    if (!result.success) {
      throw new APIError("BAD_REQUEST", {
        message: result.error.issues[0].message,
      });
    }

    const { role, ...data } = result.data;

    return {
      context: {
        ...ctx,
        body: {
          ...data,
          requestedRole: role,
        },
      },
    };
  }
);