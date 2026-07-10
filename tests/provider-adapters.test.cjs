const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const test = require("node:test");

function loadAdapters() {
  const context = vm.createContext({});
  const source = fs.readFileSync(require.resolve("../provider-adapters.js"), "utf8");
  vm.runInContext(source, context, { filename: "provider-adapters.js" });
  return context.ShikiProviderAdapters;
}

const adapters = loadAdapters();

test("maps all supported production hosts", () => {
  const expected = {
    "chatgpt.com": "ChatGPT", "chat.openai.com": "ChatGPT", "claude.ai": "Claude",
    "gemini.google.com": "Gemini", "grok.com": "Grok", "chat.deepseek.com": "DeepSeek",
    "copilot.microsoft.com": "Copilot", "www.perplexity.ai": "Perplexity",
    "www.meta.ai": "Meta AI", "meta.ai": "Meta AI", "character.ai": "Character.AI",
    "poe.com": "Poe", "pi.ai": "Pi", "hey.pi.ai": "Pi", "chat.mistral.ai": "Vibe",
    "chat.qwen.ai": "Qwen", "www.kimi.com": "Kimi"
  };
  Object.entries(expected).forEach(([host, provider]) => assert.equal(adapters.providerForHost(host), provider));
});

test("recognizes model labels without matching descriptions", () => {
  assert.deepEqual(
    Array.from(adapters.recognizeModels("ChatGPT", ["GPT-5.5", "GPT‑5.4 Thinking", "GPT-5.6 Sol", "GPT 5.6 Terra", "GPT-5.6 Luna", "Medium"])),
    ["GPT-5.5", "GPT-5.4", "GPT-5.6 Sol", "GPT-5.6 Terra", "GPT-5.6 Luna"]
  );
  assert.deepEqual(
    Array.from(adapters.recognizeModels("Claude", ["Fable 5", "Claude Opus 4.8", "Sonnet 5", "Haiku 4.5"])),
    ["Fable 5", "Opus 4.8", "Sonnet 5", "Haiku 4.5"]
  );
  assert.deepEqual(
    Array.from(adapters.recognizeModels("Gemini", ["Gemini 3.1 Pro", "3.1 Flash-Lite", "3.5 Flash"])),
    ["Gemini 3.1 Pro", "Gemini 3.1 Flash-Lite", "Gemini 3.5 Flash"]
  );
  assert.deepEqual(
    Array.from(adapters.recognizeModels("DeepSeek", ["DeepSeek-V4-Pro", "DeepSeek V4 Flash"])),
    ["DeepSeek V4 Pro", "DeepSeek V4 Flash"]
  );
  assert.deepEqual(
    Array.from(adapters.recognizeModels("Perplexity", ["Sonar", "Claude Sonnet 4.6", "Gemini 3.1 Pro"])),
    ["Sonar", "Claude Sonnet 4.6", "Gemini 3.1 Pro"]
  );
  assert.deepEqual(
    Array.from(adapters.recognizeModels("Qwen", ["Qwen3.6 Max Preview", "Qwen3.6-35B-A3B", "Qwen3.6 Flash"])),
    ["Qwen3.6 Max Preview", "Qwen3.6-35B-A3B", "Qwen3.6 Flash"]
  );
  assert.deepEqual(
    Array.from(adapters.recognizeModels("Kimi", ["Kimi K2.6 Thinking"])),
    ["Kimi K2.6"]
  );
  assert.deepEqual(
    Array.from(adapters.recognizeModels("Character.AI", ["Dynamic", "Brainiac", "PipSqueak"])),
    ["Dynamic", "PipSqueak", "Braniac"]
  );
});

test("rejects retired or truncated Claude labels", () => {
  assert.deepEqual(
    Array.from(adapters.sanitizeModelLabels("Claude", ["Opus 4", "Opus 4.1", "Haiku 4", "Sonnet 4", "Opus 4.8", "Opus 3", "Fable 5"])),
    ["Opus 4.8", "Opus 3", "Fable 5"]
  );
  assert.deepEqual(Array.from(adapters.recognizeModels("Claude", ["Opus 4", "Opus 4.8"])), ["Opus 4.8"]);
  assert.equal(adapters.modelOptionScore("Opus 4", "Opus 4"), 0);
});

test("matches branded model labels to provider menu rows without crossing versions", () => {
  assert.ok(adapters.modelOptionScore("Gemini 3.1 Pro", "3.1 Pro Advanced math and code") > 0);
  assert.ok(adapters.modelOptionScore("Opus 4.8", "Opus 4.8 For complex tasks") > 0);
  assert.ok(adapters.modelOptionScore("Fable 5", "Selected Fable 5 Included until July 12") > 0);
  assert.equal(adapters.modelOptionScore("Opus 4", "Opus 4.8 For complex tasks"), 0);
  assert.equal(adapters.modelOptionScore("Gemini 3 Pro", "3.1 Pro Advanced math and code"), 0);
});

test("normalizes effort aliases", () => {
  assert.deepEqual(
    Array.from(adapters.recognizeEfforts("ChatGPT", ["Instant", "Extra high", "Max", "Ultra", "Pro Standard reasoning"])),
    ["Instant", "Extra High", "Max", "Ultra", "Pro Standard"]
  );
  assert.deepEqual(
    Array.from(adapters.recognizeEfforts("Claude", ["Low", "xhigh", "Max"])),
    ["Low", "Extra High", "Max"]
  );
  assert.deepEqual(
    Array.from(adapters.recognizeEfforts("DeepSeek", ["Instant Mode", "Expert Mode", "Max"])),
    ["Instant", "Expert"]
  );
  assert.deepEqual(
    Array.from(adapters.recognizeEfforts("Copilot", ["Quick response", "Think Deeper", "Search"])),
    ["Quick response", "Think Deeper", "Search"]
  );
  assert.deepEqual(
    Array.from(adapters.recognizeEfforts("Kimi", ["Instant", "Agent Swarm"])),
    ["Instant", "Agent Swarm"]
  );
});

test("recognizes effort labels appended to collapsed model controls", () => {
  assert.deepEqual(Array.from(adapters.recognizeEfforts("Claude", ["Model: Opus 4.8 Low"])), ["Low"]);
  assert.deepEqual(Array.from(adapters.recognizeEfforts("Gemini", ["Gemini 3.1 Pro Extended"])), ["Extended"]);
});

test("infers capability class conservatively", () => {
  const explicitFree = adapters.inferPlan("ChatGPT", {
    modelSelector: false,
    efforts: [],
    texts: ["Example User Free, open profile menu"]
  });
  assert.equal(explicitFree.label, "Free");
  assert.equal(explicitFree.confidence, "high");
  assert.equal(explicitFree.source, "page");
  assert.equal(adapters.inferPlan("ChatGPT", {
    modelSelector: true,
    efforts: ["Instant", "Medium", "High"],
    texts: []
  }).label, "Plus or workspace");
  assert.equal(adapters.inferPlan("ChatGPT", {
    modelSelector: true,
    efforts: ["Extra High"],
    texts: []
  }).label, "Pro");
  assert.equal(adapters.inferPlan("Claude", {
    modelSelector: false,
    efforts: [],
    texts: []
  }).label, "Free");
  assert.equal(adapters.inferPlan("Gemini", {
    modelSelector: true,
    efforts: ["Deep Think"],
    texts: []
  }).label, "AI Ultra");
  assert.equal(adapters.inferPlan("Gemini", {
    modelSelector: true,
    models: ["Gemini 3.1 Pro"],
    efforts: ["Extended"],
    texts: []
  }).label, "Plan not exposed");
  assert.equal(adapters.inferPlan("Grok", {
    modelSelector: true,
    efforts: ["Multi-agent"],
    texts: []
  }).label, "SuperGrok or higher");
  assert.equal(adapters.inferPlan("DeepSeek", {
    modelSelector: true,
    efforts: ["Instant", "Expert"],
    texts: []
  }).label, "Free");
  assert.equal(adapters.inferPlan("Perplexity", {
    modelSelector: false,
    efforts: [],
    texts: []
  }).label, "Free or paid");
  assert.equal(adapters.inferPlan("Copilot", {
    modelSelector: true,
    efforts: ["Think Deeper"],
    texts: ["Microsoft 365"]
  }).label, "Microsoft 365");
});

test("current fallback catalogs reflect documented gating", () => {
  const chatgpt = adapters.PROVIDERS.ChatGPT.models[0];
  const extraHigh = chatgpt.efforts.find((effort) => effort.label === "Extra High");
  assert.equal(extraHigh.minTier, "Pro");
  assert.deepEqual(Array.from(adapters.PROVIDERS.ChatGPT.models.map((model) => model.label)), ["GPT-5.5"]);
  assert.equal(adapters.PROVIDERS.ChatGPT.models.some((model) => /5\.6/.test(model.label)), false);

  const geminiPro = adapters.PROVIDERS.Gemini.models.find((model) => model.label === "Gemini 3.1 Pro");
  assert.equal(geminiPro.minTier, "Free");
  assert.deepEqual(
    Array.from(adapters.PROVIDERS.Gemini.models.map((model) => model.label)),
    ["Gemini 3.1 Flash-Lite", "Gemini 3.5 Flash", "Gemini 3.1 Pro"]
  );

  assert.deepEqual(Array.from(adapters.PROVIDERS.Gemini.tiers), ["Free", "AI Plus", "AI Pro", "AI Ultra"]);

  assert.deepEqual(Array.from(adapters.PROVIDERS.Claude.models).slice(0, 2).map((model) => model.label), ["Fable 5", "Sonnet 5"]);
  assert.equal(adapters.PROVIDERS.Claude.models[0].minTier, "Pro");

  assert.deepEqual(
    Array.from(adapters.PROVIDERS.DeepSeek.models.map((model) => model.label)),
    ["DeepSeek V4 Flash", "DeepSeek V4 Pro"]
  );

  assert.equal(Object.keys(adapters.PROVIDERS).filter((name) => name !== "AI").length, 14);
  assert.deepEqual(Array.from(adapters.PROVIDERS.Qwen.models.map((model) => model.label)).slice(0, 2), ["Qwen3.6", "Qwen3.6 Max Preview"]);
  assert.ok(adapters.PROVIDERS.Qwen.models.some((model) => model.label === "Qwen3.6-35B-A3B"));
  assert.deepEqual(Array.from(adapters.PROVIDERS.Kimi.tiers), ["Adagio", "Moderato", "Allegretto", "Allegro", "Vivace"]);
  assert.deepEqual(Array.from(adapters.PROVIDERS.Grok.tiers), ["Free", "SuperGrok Lite", "SuperGrok", "SuperGrok Heavy"]);
});

test("capability cache is release-scoped and sanitized", () => {
  const snapshot = {
    schemaVersion: adapters.CAPABILITY_SCHEMA_VERSION,
    extensionVersion: "1.5.0",
    provider: "Claude",
    scanned: true,
    modelSelector: true,
    effortSelector: true,
    models: ["Opus 4", "Opus 4.8", "Sonnet 5"],
    efforts: ["High", "Invented"],
    toggles: ["Thinking", "Invented"],
    voiceAvailable: true
  };
  assert.equal(adapters.sanitizeCapabilitySnapshot("Claude", { ...snapshot, schemaVersion: 1 }, "1.5.0"), null);
  assert.equal(adapters.sanitizeCapabilitySnapshot("Claude", { ...snapshot, schemaVersion: 2 }, "1.5.0"), null);
  assert.equal(adapters.sanitizeCapabilitySnapshot("Claude", snapshot, "1.4.2"), null);
  const accepted = adapters.sanitizeCapabilitySnapshot("Claude", snapshot, "1.5.0");
  assert.deepEqual(Array.from(accepted.models), ["Opus 4.8", "Sonnet 5"]);
  assert.deepEqual(Array.from(accepted.efforts), ["High"]);
  assert.deepEqual(Array.from(accepted.toggles), ["Thinking"]);
  assert.equal(accepted.selectorKind, "model");
});

test("provider controls identify models, modes, bots, styles, and assistants", () => {
  assert.equal(adapters.PROVIDERS.ChatGPT.selectorKind, "model");
  assert.equal(adapters.PROVIDERS.Copilot.selectorKind, "mode");
  assert.equal(adapters.PROVIDERS.Poe.selectorKind, "bot");
  assert.equal(adapters.PROVIDERS["Character.AI"].selectorKind, "style");
  assert.equal(adapters.PROVIDERS.Pi.selectorKind, "assistant");
});
