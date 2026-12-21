export const AI_PROVIDER_NAMES = [
  "gemini",
  "huggingface",
  "ollama",
] as const;

export type TAiProvider = (typeof AI_PROVIDER_NAMES)[number];

function readEnv(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

function parseEnabled(value: string | undefined): boolean {
  if (!value) return false;
  return ["1", "true", "yes", "on"].includes(
    value.toLowerCase()
  );
}

function normalizeProviderUrl(
  value: string
): string | null {
  try {
    const parsed = new URL(value);

    if (
      (parsed.protocol !== "http:" &&
        parsed.protocol !== "https:") ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash
    ) {
      return null;
    }

    return `${parsed.origin}${parsed.pathname}`.replace(
      /\/+$/,
      ""
    ) || parsed.origin;
  } catch {
    return null;
  }
}

export function getRequestedAiProvider(): {
  provider: TAiProvider | null;
  error?: string;
} {
  const raw = readEnv("AI_PROVIDER")?.toLowerCase() ?? "gemini";

  if (
    !AI_PROVIDER_NAMES.includes(raw as TAiProvider)
  ) {
    return {
      provider: null,
      error: "AI provider configuration is invalid",
    };
  }

  return { provider: raw as TAiProvider };
}

export interface HuggingFaceConfig {
  enabled: boolean;
  apiKey?: string;
  model: string;
  endpoint: string;
  reason?: string;
}

export function readHuggingFaceConfig(): HuggingFaceConfig {
  const apiKey = readEnv("HUGGINGFACE_API_KEY");
  const model =
    readEnv("HUGGINGFACE_MODEL") ??
    "meta-llama/Llama-3.1-8B-Instruct";
  const rawEndpoint = readEnv("HUGGINGFACE_BASE_URL");
  const endpoint = rawEndpoint
    ? normalizeProviderUrl(rawEndpoint)
    : "https://router.huggingface.co/v1/chat/completions";
  const eligibilityConfirmed = parseEnabled(
    readEnv("HUGGINGFACE_ELIGIBILITY_CONFIRMED")
  );

  if (!eligibilityConfirmed) {
    return {
      enabled: false,
      model,
      endpoint: endpoint ?? "",
      reason:
        "Hugging Face AI is disabled until eligibility is confirmed",
    };
  }

  if (!apiKey || !endpoint) {
    return {
      enabled: false,
      model,
      endpoint: endpoint ?? "",
      reason: "Hugging Face AI is not configured",
    };
  }

  return {
    enabled: true,
    apiKey,
    model,
    endpoint,
  };
}

export interface OllamaConfig {
  enabled: boolean;
  model?: string;
  endpoint: string;
  timeoutMs: number;
  maxTokens: number;
  contextTokens: number;
  keepAlive: string;
  reason?: string;
}

export function readOllamaConfig(): OllamaConfig {
  const model = readEnv("OLLAMA_MODEL");
  const rawBaseUrl =
    readEnv("OLLAMA_BASE_URL") ?? "http://127.0.0.1:11434";
  const baseUrl = normalizeProviderUrl(rawBaseUrl);
  const rawTimeout = Number(
    readEnv("OLLAMA_TIMEOUT_MS") ?? "30000"
  );
  const timeoutMs =
    Number.isInteger(rawTimeout) &&
    rawTimeout >= 100 &&
    rawTimeout <= 120_000
      ? rawTimeout
      : 30_000;
  const rawMaxTokens = Number(
    readEnv("OLLAMA_MAX_TOKENS") ?? "256"
  );
  const maxTokens =
    Number.isInteger(rawMaxTokens) &&
    rawMaxTokens >= 32 &&
    rawMaxTokens <= 1024
      ? rawMaxTokens
      : 256;
  const rawContextTokens = Number(
    readEnv("OLLAMA_NUM_CTX") ?? "2048"
  );
  const contextTokens =
    Number.isInteger(rawContextTokens) &&
    rawContextTokens >= 512 &&
    rawContextTokens <= 8192
      ? rawContextTokens
      : 2048;
  const keepAlive =
    readEnv("OLLAMA_KEEP_ALIVE") ?? "30m";

  if (!baseUrl || !model) {
    return {
      enabled: false,
      model,
      endpoint: baseUrl ?? "",
      timeoutMs,
      maxTokens,
      contextTokens,
      keepAlive,
      reason: "Ollama AI is not configured",
    };
  }

  return {
    enabled: true,
    model,
    endpoint: `${baseUrl}/api/chat`,
    timeoutMs,
    maxTokens,
    contextTokens,
    keepAlive,
  };
}
