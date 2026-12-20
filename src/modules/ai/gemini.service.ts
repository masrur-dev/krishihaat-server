import config from "../../config";

export function isGeminiConfigured(): boolean {
  return Boolean(config.geminiEnabled && config.geminiApiKey);
}

export interface GeminiTextResult {
  ok: boolean;
  text?: string;
  error?: string;
}

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
}

export async function generateGeminiText(
  prompt: string,
  systemInstruction?: string
): Promise<GeminiTextResult> {
  if (!config.geminiApiKey) {
    return {
      ok: false,
      error: "Gemini AI is not configured",
    };
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    config.geminiModel
  )}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;

  const body: Record<string, unknown> = {
    contents: [
      {
        role: "user",
        parts: [{ text: prompt }],
      },
    ],
    generationConfig: {
      temperature: 0.4,
      maxOutputTokens: 512,
    },
  };

  if (systemInstruction) {
    body.systemInstruction = {
      parts: [{ text: systemInstruction }],
    };
  }

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });

    const data = (await response
      .json()
      .catch(() => null)) as GeminiResponse | null;

    if (!response.ok || !data) {
      return {
        ok: false,
        error: "Gemini request failed",
      };
    }

    const text = (data.candidates?.[0]?.content?.parts ?? [])
      .map((part) => part.text ?? "")
      .join("\n")
      .trim();

    if (!text) {
      return {
        ok: false,
        error: "Gemini returned no response",
      };
    }

    return { ok: true, text };
  } catch {
    return {
      ok: false,
      error: "Gemini request failed",
    };
  }
}
