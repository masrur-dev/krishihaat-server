import { readOllamaConfig } from "./ai.config";

export interface OllamaTextResult {
  ok: boolean;
  text?: string;
  error?: string;
}

interface OllamaResponse {
  message?: {
    content?: unknown;
  };
}

export function isOllamaConfigured(): boolean {
  return readOllamaConfig().enabled;
}

export async function generateOllamaText(
  prompt: string,
  systemInstruction?: string
): Promise<OllamaTextResult> {
  const providerConfig = readOllamaConfig();

  if (!providerConfig.enabled || !providerConfig.model) {
    return {
      ok: false,
      error:
        providerConfig.reason ?? "Ollama AI is not configured",
    };
  }

  const messages = [
    ...(systemInstruction
      ? [{ role: "system", content: systemInstruction }]
      : []),
    { role: "user", content: prompt },
  ];

  try {
    const response = await fetch(providerConfig.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: providerConfig.model,
        messages,
        stream: false,
        options: {
          temperature: 0.4,
          num_predict: 512,
        },
      }),
      signal: AbortSignal.timeout(
        providerConfig.timeoutMs
      ),
    });

    const data = (await response
      .json()
      .catch(() => null)) as OllamaResponse | null;
    const text =
      typeof data?.message?.content === "string"
        ? data.message.content.trim()
        : "";

    if (!response.ok || !data || !text) {
      return {
        ok: false,
        error: "Ollama request failed",
      };
    }

    return { ok: true, text };
  } catch {
    return {
      ok: false,
      error: "Ollama request failed",
    };
  }
}
