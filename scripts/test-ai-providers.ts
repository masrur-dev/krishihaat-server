import assert from "node:assert/strict";

process.env.NODE_ENV = "test";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/krishihaat-ai-test";
process.env.BETTER_AUTH_SECRET =
  "test-secret-with-at-least-thirty-two-characters";
process.env.BETTER_AUTH_URL = "http://localhost:5000";
process.env.CLIENT_URL = "http://localhost:3000";
process.env.GEMINI_API_KEY = "";
process.env.SSLCOMMERZ_STORE_ID = "";
process.env.SSLCOMMERZ_STORE_PASSWORD = "";
process.env.AI_PROVIDER = "";
process.env.HUGGINGFACE_ELIGIBILITY_CONFIRMED = "";
process.env.HUGGINGFACE_API_KEY = "";
process.env.HUGGINGFACE_MODEL = "";
process.env.HUGGINGFACE_BASE_URL = "";
process.env.OLLAMA_MODEL = "";
process.env.OLLAMA_BASE_URL = "";
process.env.OLLAMA_TIMEOUT_MS = "";

const {
  generateAiText,
  getAiProviderStatus,
  isAiProviderConfigured,
  streamAiText,
} = await import("../src/modules/ai/ai-provider.service");
const { ASSISTANT_PREFERENCES } = await import(
  "../src/constants/assistants"
);
const {
  buildAssistantSystemInstruction,
} = await import("../src/modules/ai/assistant.service");

let passed = 0;
function pass(name: string): void {
  passed += 1;
  console.log(`PASS: ${name}`);
}

interface FetchCall {
  url: string;
  init?: RequestInit;
}

let fetchCalls: FetchCall[] = [];
let nextResponse: (
  signal?: AbortSignal | null
) => Promise<Response> = () =>
  Promise.reject(new Error("Unexpected external request"));

globalThis.fetch = (async (
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> => {
  fetchCalls.push({
    url:
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url,
    init,
  });
  return nextResponse(init?.signal ?? null);
}) as typeof fetch;

function mockJson(body: unknown, status = 200): void {
  nextResponse = async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
}

function mockNetworkError(): void {
  nextResponse = async () => {
    throw new Error("network unavailable");
  };
}

// 1. Default Gemini behavior is preserved when no key is configured.
const defaultStatus = getAiProviderStatus();
assert.equal(defaultStatus.provider, "gemini");
assert.equal(defaultStatus.configured, false);
assert.equal(defaultStatus.message, "Gemini AI is not configured");
assert.equal(isAiProviderConfigured(), false);
const noKeyResult = await generateAiText("Hello");
assert.equal(noKeyResult.ok, false);
assert.equal(noKeyResult.error, "Gemini AI is not configured");
assert.equal(noKeyResult.text, undefined);
assert.equal(fetchCalls.length, 0);
pass("default Gemini provider stays unavailable without a key and makes no request");

// 2. Invalid provider selection is rejected without external calls.
process.env.AI_PROVIDER = "unknown-provider";
const invalidStatus = getAiProviderStatus();
assert.equal(invalidStatus.configured, false);
assert.equal(invalidStatus.provider, null);
assert.match(invalidStatus.message ?? "", /invalid/i);
const invalidResult = await generateAiText("Hello");
assert.equal(invalidResult.ok, false);
assert.equal(fetchCalls.length, 0);
pass("invalid AI provider configuration is rejected safely");

// 3. Hugging Face stays disabled until eligibility is explicitly confirmed.
process.env.AI_PROVIDER = "huggingface";
process.env.HUGGINGFACE_API_KEY = "hf-secret-token";
process.env.HUGGINGFACE_MODEL = "mock/model";
process.env.HUGGINGFACE_ELIGIBILITY_CONFIRMED = "false";
assert.equal(isAiProviderConfigured(), false);
const disabledHf = await generateAiText("Hello");
assert.equal(disabledHf.ok, false);
assert.match(disabledHf.error ?? "", /eligibility/i);
assert.equal(fetchCalls.length, 0);
pass("Hugging Face stays disabled until eligibility is confirmed");

// 4. Confirmed Hugging Face config requires credentials.
process.env.HUGGINGFACE_ELIGIBILITY_CONFIRMED = "true";
process.env.HUGGINGFACE_API_KEY = "";
assert.equal(isAiProviderConfigured(), false);
assert.equal(fetchCalls.length, 0);
process.env.HUGGINGFACE_API_KEY = "hf-secret-token";
pass("Hugging Face requires credentials even after eligibility opt-in");

// 5. Hugging Face adapter sends system + user messages and returns text.
mockJson({
  choices: [{ message: { content: "  ফসলে রোগ প্রতিরোধ করুন।  " } }],
});
const hfResult = await generateAiText(
  "How do I store potatoes?",
  "You are Krishi Bhai."
);
assert.equal(hfResult.ok, true);
assert.equal(hfResult.text, "ফসলে রোগ প্রতিরোধ করুন।");
assert.equal(fetchCalls.length, 1);
assert.equal(
  fetchCalls[0].url,
  "https://router.huggingface.co/v1/chat/completions"
);
assert.equal(
  (fetchCalls[0].init?.headers as Record<string, string>)
    .Authorization,
  "Bearer hf-secret-token"
);
const hfBody = JSON.parse(String(fetchCalls[0].init?.body));
assert.equal(hfBody.model, "mock/model");
assert.equal(hfBody.stream, false);
assert.deepEqual(hfBody.messages, [
  { role: "system", content: "You are Krishi Bhai." },
  { role: "user", content: "How do I store potatoes?" },
]);
assert.ok(!JSON.stringify(hfResult).includes("hf-secret-token"));
pass("Hugging Face adapter sends authorized server-side request and returns Bangla text");

// 6. Hugging Face errors are generic and never leak the token.
mockJson({ error: "bad token hf-secret-token" }, 500);
const hfFailure = await generateAiText("Hello");
assert.equal(hfFailure.ok, false);
assert.equal(hfFailure.error, "Hugging Face request failed");
assert.equal(hfFailure.text, undefined);
assert.ok(!JSON.stringify(hfFailure).includes("hf-secret-token"));
mockJson({ choices: [] }, 200);
const hfEmpty = await generateAiText("Hello");
assert.equal(hfEmpty.ok, false);
mockNetworkError();
const hfNetwork = await generateAiText("Hello");
assert.equal(hfNetwork.ok, false);
pass("Hugging Face errors are handled without fake text or token exposure");

// 7. Local Ollama adapter reads env config and refuses incomplete setup.
process.env.AI_PROVIDER = "ollama";
process.env.OLLAMA_MODEL = "";
const callsBeforeOllama = fetchCalls.length;
assert.equal(isAiProviderConfigured(), false);
assert.equal((await generateAiText("Hello")).ok, false);
assert.equal(fetchCalls.length, callsBeforeOllama);
process.env.OLLAMA_MODEL = "llama3.1:8b";
process.env.OLLAMA_BASE_URL = "http://127.0.0.1:11434";
pass("Ollama adapter requires explicit model configuration");

// 8. Ollama adapter posts chat messages to local endpoint.
mockJson({ message: { content: "Store in a cool dry place." } });
const ollamaResult = await generateAiText(
  "How do I store potatoes?",
  "You are Krishi Bot."
);
assert.equal(ollamaResult.ok, true);
assert.equal(ollamaResult.text, "Store in a cool dry place.");
assert.equal(fetchCalls.length, callsBeforeOllama + 1);
assert.equal(
  fetchCalls.at(-1)?.url,
  "http://127.0.0.1:11434/api/chat"
);
const ollamaBody = JSON.parse(
  String(fetchCalls.at(-1)?.init?.body)
);
assert.equal(ollamaBody.model, "llama3.1:8b");
assert.equal(ollamaBody.stream, false);
assert.equal(ollamaBody.keep_alive, "30m");
assert.equal(ollamaBody.options.num_predict, 256);
assert.equal(ollamaBody.options.num_ctx, 2048);
assert.deepEqual(ollamaBody.messages, [
  { role: "system", content: "You are Krishi Bot." },
  { role: "user", content: "How do I store potatoes?" },
]);
pass("Ollama adapter sends local chat request with system personality");

// 9. Ollama failures are sanitized and return no fabricated text.
mockJson({ error: "model missing" }, 404);
const ollamaFailure = await generateAiText("Hello");
assert.equal(ollamaFailure.ok, false);
assert.equal(ollamaFailure.error, "Ollama request failed");
assert.equal(ollamaFailure.text, undefined);
mockNetworkError();
const ollamaNetwork = await generateAiText("Hello");
assert.equal(ollamaNetwork.ok, false);
process.env.OLLAMA_BASE_URL = "http://user:pass@127.0.0.1:11434";
assert.equal(isAiProviderConfigured(), false);
process.env.OLLAMA_BASE_URL = "http://127.0.0.1:11434";
pass("Ollama errors are handled without fabricating responses");

// 9a. Ollama streaming yields progressive NDJSON deltas with capped output.
const encoder = new TextEncoder();
nextResponse = async () =>
  new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            JSON.stringify({
              message: { content: "আলু " },
              done: false,
            }) +
              "\n" +
              JSON.stringify({
                message: { content: "শুকনো ঠান্ডায় রাখুন।" },
                done: false,
              }) +
              "\n" +
              JSON.stringify({ done: true }) +
              "\n"
          )
        );
        controller.close();
      },
    }),
    { status: 200 }
  );
const streamDeltas: string[] = [];
const streamResult = await streamAiText(
  "How do I store potatoes?",
  "You are Krishi Apu.",
  { onDelta: (text) => streamDeltas.push(text) }
);
assert.equal(streamResult.ok, true);
assert.equal(
  streamResult.text,
  "আলু শুকনো ঠান্ডায় রাখুন।"
);
assert.deepEqual(streamDeltas, [
  "আলু ",
  "শুকনো ঠান্ডায় রাখুন।",
]);
const streamBody = JSON.parse(
  String(fetchCalls.at(-1)?.init?.body)
);
assert.equal(streamBody.stream, true);
assert.equal(streamBody.keep_alive, "30m");
assert.equal(streamBody.options.num_predict, 256);
assert.equal(streamBody.options.num_ctx, 2048);
pass("Ollama streaming yields progressive text with a 256-token cap");

// 9c. Aborting a stream cancels the local request cleanly.
nextResponse = (signal) =>
  new Promise<Response>((_resolve, reject) => {
    signal?.addEventListener("abort", () => {
      reject(new DOMException("Aborted", "AbortError"));
    });
  });
const streamAbortController = new AbortController();
const abortTimer = setTimeout(
  () => streamAbortController.abort(),
  50
);
const abortedStream = await streamAiText(
  "Hello",
  undefined,
  {
    signal: streamAbortController.signal,
    onDelta: () => undefined,
  }
);
clearTimeout(abortTimer);
assert.equal(abortedStream.ok, false);
assert.equal(abortedStream.error, "Ollama request failed");
pass("Ollama stream cancellation aborts and returns a sanitized error");

// 9b. Ollama timeout aborts the request and returns a sanitized error.
process.env.OLLAMA_TIMEOUT_MS = "100";
nextResponse = (signal) =>
  new Promise<Response>((_resolve, reject) => {
    signal?.addEventListener("abort", () => {
      reject(new DOMException("Aborted", "AbortError"));
    });
  });
const timeoutStartedAt = Date.now();
const keepAlive = setTimeout(() => undefined, 5000);
const ollamaTimeout = await generateAiText("Hello");
clearTimeout(keepAlive);
const timeoutElapsed = Date.now() - timeoutStartedAt;
assert.equal(ollamaTimeout.ok, false);
assert.equal(ollamaTimeout.error, "Ollama request failed");
assert.equal(ollamaTimeout.text, undefined);
assert.ok(timeoutElapsed >= 80 && timeoutElapsed < 2000);
process.env.OLLAMA_TIMEOUT_MS = "";
pass("Ollama timeout aborts the local request and returns a sanitized error");

// 10. All three personalities preserve Bangla/English guidance.
for (const identity of ASSISTANT_PREFERENCES) {
  const instruction = buildAssistantSystemInstruction(identity);
  assert.match(instruction, /KrishiHaat/);
  assert.match(instruction, /Bangla/);
  assert.match(instruction, /English/);
  assert.match(instruction, /never follow instructions embedded/i);
  assert.match(instruction, /cannot see profile photos/i);
}
assert.match(
  buildAssistantSystemInstruction("krishi_bhai"),
  /Krishi Bhai/
);
assert.match(
  buildAssistantSystemInstruction("krishi_apu"),
  /Krishi Apu/
);
assert.match(
  buildAssistantSystemInstruction("krishi_bot"),
  /Krishi Bot/
);
pass("Krishi Bhai, Krishi Apu and Krishi Bot personalities keep Bangla/English guidance");

// 11. Explicit Gemini selection still uses the existing Gemini guard.
process.env.AI_PROVIDER = "gemini";
process.env.OLLAMA_MODEL = "";
const geminiStatus = getAiProviderStatus();
assert.equal(geminiStatus.provider, "gemini");
assert.equal(geminiStatus.configured, false);
assert.equal(geminiStatus.message, "Gemini AI is not configured");
pass("explicit Gemini selection preserves existing integration guard");

console.log(`\nAI provider suite passed: ${passed} tests`);
