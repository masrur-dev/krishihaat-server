import { betterAuth } from "better-auth";
import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { MongoClient } from "mongodb";

import config from "./index";
import { validateRegistration } from "../modules/user/user.hooks";

const client = new MongoClient(config.mongodbUri);

export const auth = betterAuth({
  database: mongodbAdapter(client.db("krishihaatDB"), {
    client,
  }),

  secret: config.betterAuthSecret,
  baseURL: config.betterAuthUrl,
  basePath: "/api/auth",

  trustedOrigins: [config.clientUrl],

  emailAndPassword: {
    enabled: true,
    minPasswordLength: 6,
    maxPasswordLength: 128,
  },

  user: {
    modelName: "users",

    additionalFields: {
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

          return {
            data: {
              ...user,
              role: isOperator ? "operator" : "user",
              isVerified: false,
            },
          };
        },
      },
    },
  },
});