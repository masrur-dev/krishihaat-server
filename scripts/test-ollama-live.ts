import "dotenv/config";
import assert from "node:assert/strict";

import {
  generateAiText,
  getAiProviderStatus,
  streamAiText,
} from "../src/modules/ai/ai-provider.service";
import { readOllamaConfig } from "../src/modules/ai/ai.config";
import { buildAssistantSystemInstruction } from "../src/modules/ai/assistant.service";
import { ASSISTANT_PREFERENCES } from "../src/constants/assistants";

let passed = 0;
function pass(name: string): void {
  passed += 1;
  console.log(`PASS: ${name}`);
}

const status = getAiProviderStatus();
assert.equal(status.provider, "ollama");
assert.equal(status.configured, true);
const ollamaConfig = readOllamaConfig();
assert.equal(ollamaConfig.endpoint, "http://localhost:11434/api/chat");
assert.equal(ollamaConfig.model, "qwen2.5:7b");
pass("environment selects local Ollama qwen2.5:7b");

const conversations: Array<{
  identity: (typeof ASSISTANT_PREFERENCES)[number];
  language: "bn" | "en";
  prompt: string;
}> = [];
for (const identity of ASSISTANT_PREFERENCES) {
  conversations.push({
    identity,
    language: "bn",
    prompt:
      "এক বাক্যে বলুন: আলু সংরক্ষণের সবচেয়ে গুরুত্বপূর্ণ নিয়ম কী?",
  });
  conversations.push({
    identity,
    language: "en",
    prompt:
      "In one short sentence, what is the most important rule for storing potatoes?",
  });
}

for (const testCase of conversations) {
  const deltas: string[] = [];
  const startedAt = performance.now();
  let firstDeltaMs: number | null = null;
  const result = await streamAiText(
    testCase.prompt,
    buildAssistantSystemInstruction(testCase.identity),
    {
      onDelta: (text) => {
        if (firstDeltaMs === null) {
          firstDeltaMs = Math.round(
            performance.now() - startedAt
          );
        }
        deltas.push(text);
      },
    }
  );
  const totalMs = Math.round(performance.now() - startedAt);
  assert.equal(
    result.ok,
    true,
    `${testCase.identity}/${testCase.language} failed: ${result.error}`
  );
  const text = result.text ?? "";
  assert.ok(text.length > 0);
  assert.ok(deltas.length > 0);
  assert.equal(deltas.join("").trim(), text);
  assert.notEqual(firstDeltaMs, null);
  assert.ok(totalMs >= (firstDeltaMs ?? 0));
  if (testCase.language === "bn") {
    assert.match(text, /[\u0980-\u09FF]/);
  } else {
    assert.match(text, /[A-Za-z]/);
  }
  pass(
    `${testCase.identity} streamed in ${testCase.language === "bn" ? "Bangla" : "English"} (TTFT ${firstDeltaMs}ms, total ${totalMs}ms, ${deltas.length} chunks)`
  );
}

// Live timeout behavior: force a very small timeout and expect sanitized failure.
const originalTimeout = process.env.OLLAMA_TIMEOUT_MS;
process.env.OLLAMA_TIMEOUT_MS = "100";
const timedOut = await generateAiText(
  "Write one paragraph about potato storage.",
  buildAssistantSystemInstruction("krishi_bot")
);
process.env.OLLAMA_TIMEOUT_MS = originalTimeout;
assert.equal(timedOut.ok, false);
assert.equal(timedOut.error, "Ollama request failed");
pass("live Ollama timeout returns a sanitized error");

// Live cancellation: aborting a stream stops the local generation.
const streamAbort = new AbortController();
const abortTimer = setTimeout(() => streamAbort.abort(), 200);
const cancelStartedAt = performance.now();
const cancelled = await streamAiText(
  "Write a long paragraph about rice farming.",
  buildAssistantSystemInstruction("krishi_bot"),
  {
    signal: streamAbort.signal,
    onDelta: () => undefined,
  }
);
clearTimeout(abortTimer);
const cancelElapsed = Math.round(
  performance.now() - cancelStartedAt
);
assert.equal(cancelled.ok, false);
assert.equal(cancelled.error, "Ollama request failed");
assert.ok(cancelElapsed < 5000);
pass(`live Ollama stream cancellation stopped in ${cancelElapsed}ms`);

// Live error handling: unknown model returns sanitized error, no fabricated text.
const originalModel = process.env.OLLAMA_MODEL;
process.env.OLLAMA_MODEL = "model-that-does-not-exist:latest";
const missingModel = await generateAiText(
  "Hello",
  buildAssistantSystemInstruction("krishi_bhai")
);
process.env.OLLAMA_MODEL = originalModel;
assert.equal(missingModel.ok, false);
assert.equal(missingModel.error, "Ollama request failed");
assert.equal(missingModel.text, undefined);
pass("live Ollama error handling does not fabricate responses");

console.log(`\nLive Ollama suite passed: ${passed} tests`);
