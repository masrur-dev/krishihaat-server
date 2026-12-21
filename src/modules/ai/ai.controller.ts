import type { Request, Response } from "express";
import { isValidObjectId } from "mongoose";
import { z } from "zod";

import { BANGLADESH_DISTRICTS } from "../../constants/districts";
import {
  PRODUCT_CATEGORIES,
  PRODUCT_UNITS,
} from "../../constants/products";
import { Product } from "../product/product.model";
import {
  ASSISTANT_PREFERENCES,
  type TAssistantPreference,
} from "../../constants/assistants";
import {
  buildAssistantSystemInstruction,
  buildHarvestContext,
} from "./assistant.service";
import {
  generateAiText,
  getAiUnavailableMessage,
  isAiProviderConfigured,
} from "./ai-provider.service";

const advisorySchema = z
  .object({
    question: z
      .string()
      .trim()
      .min(5, "Question is too short")
      .max(500, "Question is too long"),
    productId: z
      .string()
      .trim()
      .refine(
        (value) => isValidObjectId(value),
        "Invalid product id"
      )
      .optional(),
  })
  .strict();

const descriptionSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Product name is too short")
      .max(100, "Product name is too long"),
    category: z.enum(PRODUCT_CATEGORIES),
    unit: z.enum(PRODUCT_UNITS),
    district: z.enum(BANGLADESH_DISTRICTS),
    pricePerUnit: z
      .number({
        error: "Price must be a number",
      })
      .finite("Price must be a valid number")
      .positive("Price must be greater than 0")
      .max(1_000_000, "Price is too high"),
    notes: z
      .string()
      .trim()
      .max(300, "Notes are too long")
      .optional(),
  })
  .strict();

const assistantSchema = z
  .object({
    message: z
      .string()
      .trim()
      .min(2, "Message is too short")
      .max(600, "Message is too long"),
    identity: z.enum(ASSISTANT_PREFERENCES),
    history: z
      .array(
        z
          .object({
            role: z.enum(["user", "assistant"]),
            content: z
              .string()
              .trim()
              .min(1)
              .max(1000, "Conversation history is too long"),
          })
          .strict()
      )
      .max(8, "Conversation history is too long")
      .optional(),
  })
  .strict();

function validationMessage(
  issues: Array<{ message: string }>
): string {
  return issues[0]?.message ?? "Invalid request data";
}

export const getHarvestAdvisory = async (
  req: Request,
  res: Response
): Promise<void> => {
  const parsed = advisorySchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: validationMessage(parsed.error.issues),
    });
    return;
  }

  if (!req.user) {
    res.status(401).json({
      success: false,
      message: "Authentication is required",
    });
    return;
  }

  if (!isAiProviderConfigured()) {
    res.status(503).json({
      success: false,
      message: getAiUnavailableMessage(),
    });
    return;
  }

  let context = "";

  if (parsed.data.productId) {
    const product = await Product.findById(
      parsed.data.productId
    ).lean();

    if (!product) {
      res.status(404).json({
        success: false,
        message: "Product not found",
      });
      return;
    }

    if (product.operator.toString() !== req.user.id) {
      res.status(403).json({
        success: false,
        message:
          "You can only request advisory for your own products",
      });
      return;
    }

    context = `\nProduct context: name=${product.name}, category=${product.category}, unit=${product.unit}, pricePerUnit=${product.pricePerUnit}, stockAvailable=${product.quantityAvailable}, district=${product.district}${
      product.harvestDate
        ? `, harvestDate=${new Date(
            product.harvestDate
          ).toISOString()}`
        : ""
    }`;
  }

  const result = await generateAiText(
    `Question: ${parsed.data.question}${context}`,
    "You are an agricultural advisor for KrishiHaat, a Bangladesh farm marketplace. Give practical, concise advice (maximum 180 words) about harvesting, storage, pricing, pest control or selling. Reply in the language of the question."
  );

  if (!result.ok) {
    res.status(502).json({
      success: false,
      message:
        result.error ?? "Unable to get AI advisory",
    });
    return;
  }

  res.status(200).json({
    success: true,
    data: { advisory: result.text },
  });
};

export const generateProductDescription = async (
  req: Request,
  res: Response
): Promise<void> => {
  const parsed = descriptionSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: validationMessage(parsed.error.issues),
    });
    return;
  }

  if (!isAiProviderConfigured()) {
    res.status(503).json({
      success: false,
      message: getAiUnavailableMessage(),
    });
    return;
  }

  const { name, category, unit, district, pricePerUnit, notes } =
    parsed.data;

  const result = await generateAiText(
    `Write a product listing description for: name=${name}, category=${category}, unit=${unit}, district=${district}, pricePerUnit=${pricePerUnit} BDT${
      notes ? `, sellerNotes=${notes}` : ""
    }`,
    "You write honest, short product descriptions for KrishiHaat, a Bangladesh farm marketplace. Return only the description text, 2-3 sentences, maximum 80 words, in the same language as the seller notes when provided, otherwise in English. Do not invent certifications or facts."
  );

  if (!result.ok) {
    res.status(502).json({
      success: false,
      message:
        result.error ??
        "Unable to generate product description",
    });
    return;
  }

  res.status(200).json({
    success: true,
    data: { description: result.text },
  });
};

export const getAssistantReply = async (
  req: Request,
  res: Response
): Promise<void> => {
  const parsed = assistantSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: validationMessage(parsed.error.issues),
    });
    return;
  }

  if (!isAiProviderConfigured()) {
    res.status(503).json({
      success: false,
      message: getAiUnavailableMessage(),
    });
    return;
  }

  const { message, identity, history = [] } = parsed.data;
  const harvestContext = await buildHarvestContext();
  const historyText =
    history.length > 0
      ? history
          .map(
            (item) =>
              `${item.role === "user" ? "User" : "Assistant"}: ${item.content}`
          )
          .join("\n")
      : "(new conversation)";
  const prompt = `Live KrishiHaat harvest data:\n${harvestContext}\n\nRecent conversation:\n${historyText}\n\nUser: ${message}`;

  const result = await generateAiText(
    prompt,
    buildAssistantSystemInstruction(
      identity as TAssistantPreference
    )
  );

  if (!result.ok) {
    res.status(502).json({
      success: false,
      message:
        result.error ?? "Unable to get assistant response",
    });
    return;
  }

  res.status(200).json({
    success: true,
    data: {
      assistant: identity,
      reply: result.text,
    },
  });
};
