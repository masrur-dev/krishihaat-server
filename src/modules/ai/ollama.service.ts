import { readOllamaConfig } from "./ai.config";

export interface OllamaTextResult {
  ok: boolean;
  text?: string;
  error?: string;
}

interface OllamaChunk {
  message?: {
    content?: unknown;
  };
  done?: unknown;
  error?: unknown;
}

interface OllamaRequestOptions {
  signal?: AbortSignal;
}

function buildMessages(
  prompt: string,
  systemInstruction?: string
) {
  return [
    ...(systemInstruction
      ? [{ role: "system", content: systemInstruction }]
      : []),
    { role: "user", content: prompt },
  ];
}

function createRequestSignal(
  timeoutMs: number,
  externalSignal?: AbortSignal
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(
      new DOMException("Request timed out", "TimeoutError")
    );
  }, timeoutMs);

  const handleExternalAbort = () => controller.abort();
  if (externalSignal?.aborted) {
    controller.abort();
  } else {
    externalSignal?.addEventListener(
      "abort",
      handleExternalAbort,
      { once: true }
    );
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener(
        "abort",
        handleExternalAbort
      );
    },
  };
}

export function isOllamaConfigured(): boolean {
  return readOllamaConfig().enabled;
}

export async function generateOllamaText(
  prompt: string,
  systemInstruction?: string,
  options: OllamaRequestOptions = {}
): Promise<OllamaTextResult> {
  const providerConfig = readOllamaConfig();

  if (!providerConfig.enabled || !providerConfig.model) {
    return {
      ok: false,
      error:
        providerConfig.reason ?? "Ollama AI is not configured",
    };
  }

  const { signal, cleanup } = createRequestSignal(
    providerConfig.timeoutMs,
    options.signal
  );

  try {
    const response = await fetch(providerConfig.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: providerConfig.model,
        messages: buildMessages(prompt, systemInstruction),
        stream: false,
        keep_alive: providerConfig.keepAlive,
        options: {
          temperature: 0.4,
          num_predict: providerConfig.maxTokens,
          num_ctx: providerConfig.contextTokens,
        },
      }),
      signal,
    });

    const data = (await response
      .json()
      .catch(() => null)) as OllamaChunk | null;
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
  } finally {
    cleanup();
  }
}

export async function streamOllamaText(
  prompt: string,
  systemInstruction: string | undefined,
  onDelta: (text: string) => void,
  options: OllamaRequestOptions = {}
): Promise<OllamaTextResult> {
  const providerConfig = readOllamaConfig();

  if (!providerConfig.enabled || !providerConfig.model) {
    return {
      ok: false,
      error:
        providerConfig.reason ?? "Ollama AI is not configured",
    };
  }

  const { signal, cleanup } = createRequestSignal(
    providerConfig.timeoutMs,
    options.signal
  );
  let reader: ReadableStreamDefaultReader<Uint8Array> | null =
    null;

  try {
    const response = await fetch(providerConfig.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: providerConfig.model,
        messages: buildMessages(prompt, systemInstruction),
        stream: true,
        keep_alive: providerConfig.keepAlive,
        options: {
          temperature: 0.4,
          num_predict: providerConfig.maxTokens,
          num_ctx: providerConfig.contextTokens,
        },
      }),
      signal,
    });

    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => undefined);
      return {
        ok: false,
        error: "Ollama request failed",
      };
    }

    reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let text = "";
    let completed = false;
    let failed = false;

    const consumeLine = (rawLine: string): void => {
      const line = rawLine.trim();
      if (!line || failed || completed) {
        return;
      }

      let chunk: OllamaChunk;
      try {
        chunk = JSON.parse(line) as OllamaChunk;
      } catch {
        return;
      }

      if (chunk.error) {
        failed = true;
        return;
      }

      const delta =
        typeof chunk.message?.content === "string"
          ? chunk.message.content
          : "";
      if (delta) {
        text += delta;
        onDelta(delta);
      }

      if (chunk.done === true) {
        completed = true;
      }
    };

    while (!completed && !failed) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      let newlineIndex = buffer.indexOf("\n");
      while (newlineIndex >= 0) {
        consumeLine(buffer.slice(0, newlineIndex));
        buffer = buffer.slice(newlineIndex + 1);
        if (completed || failed) {
          break;
        }
        newlineIndex = buffer.indexOf("\n");
      }
    }

    if (!completed && !failed) {
      buffer += decoder.decode();
      consumeLine(buffer);
    }

    if (failed || !text.trim()) {
      return {
        ok: false,
        error: "Ollama request failed",
      };
    }

    return { ok: true, text: text.trim() };
  } catch {
    return {
      ok: false,
      error: "Ollama request failed",
    };
  } finally {
    await reader?.cancel().catch(() => undefined);
    cleanup();
  }
}
