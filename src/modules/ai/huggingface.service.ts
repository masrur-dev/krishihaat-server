import {
  readHuggingFaceConfig,
} from "./ai.config";

export interface HuggingFaceTextResult {
  ok: boolean;
  text?: string;
  error?: string;
}

interface HuggingFaceResponse {
  choices?: Array<{
    message?: {
      content?:
        | string
        | Array<{ type?: string; text?: string }>;
    };
  }>;
}

function extractContent(
  content:
    | string
    | Array<{ type?: string; text?: string }>
    | undefined
): string {
  if (typeof content === "string") {
    return content.trim();
  }

  if (Array.isArray(content)) {
    return content
      .map((item) => item.text ?? "")
      .join("\n")
      .trim();
  }

  return "";
}

export function isHuggingFaceConfigured(): boolean {
  return readHuggingFaceConfig().enabled;
}

export async function generateHuggingFaceText(
  prompt: string,
  systemInstruction?: string
): Promise<HuggingFaceTextResult> {
  const providerConfig = readHuggingFaceConfig();

  if (
    !providerConfig.enabled ||
    !providerConfig.apiKey
  ) {
    return {
      ok: false,
      error:
        providerConfig.reason ??
        "Hugging Face AI is not configured",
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
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${providerConfig.apiKey}`,
      },
      body: JSON.stringify({
        model: providerConfig.model,
        messages,
        temperature: 0.4,
        max_tokens: 512,
        stream: false,
      }),
      signal: AbortSignal.timeout(30_000),
    });

    const data = (await response
      .json()
      .catch(() => null)) as
      | HuggingFaceResponse
      | null;

    const text = extractContent(
      data?.choices?.[0]?.message?.content
    );

    if (!response.ok || !data || !text) {
      return {
        ok: false,
        error: "Hugging Face request failed",
      };
    }

    return { ok: true, text };
  } catch {
    return {
      ok: false,
      error: "Hugging Face request failed",
    };
  }
}
