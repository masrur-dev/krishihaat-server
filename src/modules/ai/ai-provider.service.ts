import {
  getRequestedAiProvider,
  readHuggingFaceConfig,
  readOllamaConfig,
  type TAiProvider,
} from "./ai.config";
import {
  generateGeminiText,
  isGeminiConfigured,
} from "./gemini.service";
import { generateHuggingFaceText } from "./huggingface.service";
import { generateOllamaText } from "./ollama.service";

export interface AiTextResult {
  ok: boolean;
  text?: string;
  error?: string;
}

export interface AiProviderStatus {
  provider: TAiProvider | null;
  configured: boolean;
  message?: string;
}

export function getAiProviderStatus(): AiProviderStatus {
  const selection = getRequestedAiProvider();

  if (!selection.provider) {
    return {
      provider: null,
      configured: false,
      message:
        selection.error ??
        "AI provider configuration is invalid",
    };
  }

  if (selection.provider === "gemini") {
    const configured = isGeminiConfigured();
    return {
      provider: "gemini",
      configured,
      message: configured
        ? undefined
        : "Gemini AI is not configured",
    };
  }

  if (selection.provider === "huggingface") {
    const providerConfig = readHuggingFaceConfig();
    return {
      provider: "huggingface",
      configured: providerConfig.enabled,
      message: providerConfig.enabled
        ? undefined
        : providerConfig.reason,
    };
  }

  const providerConfig = readOllamaConfig();
  return {
    provider: "ollama",
    configured: providerConfig.enabled,
    message: providerConfig.enabled
      ? undefined
      : providerConfig.reason,
  };
}

export function isAiProviderConfigured(): boolean {
  return getAiProviderStatus().configured;
}

export function getAiUnavailableMessage(): string {
  const status = getAiProviderStatus();
  const message =
    status.message ?? "AI provider is not configured";

  if (
    status.provider !== "gemini" &&
    !isGeminiConfigured() &&
    !message.includes("Gemini AI is not configured")
  ) {
    return `${message}; Gemini AI is not configured`;
  }

  return message;
}

export async function generateAiText(
  prompt: string,
  systemInstruction?: string
): Promise<AiTextResult> {
  const status = getAiProviderStatus();

  if (!status.configured || !status.provider) {
    return {
      ok: false,
      error: status.message ?? "AI provider is not configured",
    };
  }

  if (status.provider === "gemini") {
    return generateGeminiText(prompt, systemInstruction);
  }

  if (status.provider === "huggingface") {
    return generateHuggingFaceText(
      prompt,
      systemInstruction
    );
  }

  return generateOllamaText(prompt, systemInstruction);
}
