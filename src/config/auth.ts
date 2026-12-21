import { betterAuth } from "better-auth";
import { jwt } from "better-auth/plugins";
import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { MongoClient } from "mongodb";

import config from "./index";
import {
  ASSISTANT_PREFERENCES,
  DEFAULT_ASSISTANT_PREFERENCE,
  type TAssistantPreference,
} from "../constants/assistants";
import { validateRegistration } from "../modules/user/user.hooks";

const client = new MongoClient(config.mongodbUri);

export const closeAuthDatabase = async (): Promise<void> => {
  await client.close();
};

export const auth = betterAuth({
  database: mongodbAdapter(client.db("krishihaatDB"), {
    client,
  }),

  secret: config.betterAuthSecret,
  baseURL: config.betterAuthUrl,
  basePath: "/api/auth",

  trustedOrigins: config.trustedOrigins,

  advanced: {
    defaultCookieAttributes: {
      sameSite:
        config.nodeEnv === "production" ? "none" : "lax",
      secure: config.nodeEnv === "production",
    },
    ipAddress: {
      ipAddressHeaders: ["x-krishihaat-client-ip"],
    },
  },

  account: {
    accountLinking: {
      enabled: true,
      trustedProviders: ["google"],
      allowDifferentEmails: false,
      requireLocalEmailVerified: true,
      disableImplicitLinking: true,
    },
  },

  emailAndPassword: {
    enabled: true,
    minPasswordLength: 6,
    maxPasswordLength: 128,
  },

  socialProviders: config.googleAuthEnabled
    ? {
        google: {
          clientId: config.googleClientId as string,
          clientSecret: config.googleClientSecret as string,
        },
      }
    : {},

  plugins: [
    jwt({
      jwt: {
        issuer: config.jwtIssuer,
        audience: config.jwtAudience,
        expirationTime: "1h",
        definePayload: ({ user }) => ({
          role: user.role,
          email: user.email,
          name: user.name,
          isVerified: user.isVerified,
        }),
      },
    }),
  ],

  user: {
    modelName: "users",

    additionalFields: {
      assistantPreference: {
        type: "string",
        required: false,
        defaultValue: DEFAULT_ASSISTANT_PREFERENCE,
        input: false,
      },

      role: {
        type: "string",
        required: false,
        defaultValue: "user",
        input: false,
      },

      phone: {
        type: "string",
        required: false,
      },

      district: {
        type: "string",
        required: false,
      },

      address: {
        type: "string",
        required: false,
      },

      farmName: {
        type: "string",
        required: false,
      },

      isVerified: {
        type: "boolean",
        required: false,
        defaultValue: false,
        input: false,
      },
    },
  },

  hooks: {
    before: validateRegistration,
  },

  databaseHooks: {
    user: {
      create: {
        before: async (user, ctx) => {
          const isOperator =
            ctx?.path === "/sign-up/email" &&
            ctx.body?.requestedRole === "operator";
          const requestedAssistant =
            ctx?.body?.assistantPreference;
          const assistantPreference = (
            ASSISTANT_PREFERENCES as readonly string[]
          ).includes(String(requestedAssistant))
            ? (requestedAssistant as TAssistantPreference)
            : DEFAULT_ASSISTANT_PREFERENCE;

          return {
            data: {
              ...user,
              role: isOperator ? "operator" : "user",
              isVerified: false,
              assistantPreference,
            },
          };
        },
      },
    },
  },
});
