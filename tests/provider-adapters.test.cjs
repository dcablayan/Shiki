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

test("recognizes model labels and resolves provider renames to current names", () => {
  assert.deepEqual(
    Array.from(adapters.recognizeModels("ChatGPT", ["GPT-5.6 Sol", "Instant 5.5", "GPT‑5.4 Thinking", "GPT 5.6 Terra", "Medium"])),
    ["GPT-5.6 Sol", "GPT-5.4", "GPT-5.6 Terra"]
  );
  // "Instant 5.5" is the badged Instant reasoning row, never a model: it must
  // be purged from menus and stale caches alike.
  assert.deepEqual(Array.from(adapters.sanitizeModelLabels("ChatGPT", ["Instant 5.5", "GPT-5.5"])), ["GPT-5.5"]);
  // "GPT-5.5" is still a distinct pickable model in the live submenu
  // (verified 2026-07-18), so it stays recognizable as itself.
  assert.deepEqual(Array.from(adapters.recognizeModels("ChatGPT", ["GPT-5.5"])), ["GPT-5.5"]);
  assert.deepEqual(
    Array.from(adapters.recognizeModels("Claude", ["Fable 5", "Claude Opus 4.8", "Sonnet 5", "Haiku 4.5"])),
    ["Fable 5", "Opus 4.8", "Sonnet 5", "Haiku 4.5"]
  );
  assert.deepEqual(
    Array.from(adapters.recognizeModels("Gemini", ["Gemini 3.1 Pro", "3.1 Flash-Lite", "3.5 Flash"])),
    ["Gemini 3.1 Pro", "Gemini 3.1 Flash-Lite", "Gemini 3.5 Flash"]
  );
  assert.deepEqual(
    Array.from(adapters.recognizeModels("Character.AI", ["Dynamic", "Brainiac", "PipSqueak"])),
    ["Dynamic", "PipSqueak", "Braniac"]
  );
});

test("perplexity models match the current catalog and alias stale labels", () => {
  assert.deepEqual(
    Array.from(adapters.recognizeModels("Perplexity", ["Sonar", "Claude Sonnet 4.6", "Gemini 3.1 Pro", "Grok 4"])),
    ["Sonar 2", "Gemini 3.1 Pro", "Claude Sonnet 5", "Grok 4.5"]
  );
  assert.deepEqual(
    Array.from(adapters.recognizeModels("Perplexity", ["Nemotron 3 Ultra", "GLM 5.2", "Kimi K2.6"])),
    ["GLM 5.2", "Kimi K2.6", "Nemotron 3 Ultra"]
  );
});

test("plan badges are metadata, never part of the model identifier", () => {
  const details = adapters.recognizeModelDetails("Perplexity", [
    "Claude Opus 4.8 Max",
    "GPT-5.6 Terra New",
    "Sonar 2"
  ]);
  const opus = details.find((entry) => entry.label === "Claude Opus 4.8");
  assert.ok(opus, "badged row still matches the bare model label");
  assert.deepEqual(Array.from(opus.badges), ["Max"]);
  const terra = details.find((entry) => entry.label === "GPT-5.6 Terra");
  assert.deepEqual(Array.from(terra.badges), ["New"]);
  const sonar = details.find((entry) => entry.label === "Sonar 2");
  assert.deepEqual(Array.from(sonar.badges), []);
  // "Max" inside a real model name (Qwen3.7-Max) is not stripped as a badge.
  const qwen = adapters.recognizeModelDetails("Qwen", ["Qwen3.7-Max"]);
  assert.equal(qwen[0].label, "Qwen3.7-Max");
  assert.deepEqual(Array.from(qwen[0].badges), []);
});

test("qwen catalog matches current models and aliases stale generic labels", () => {
  assert.deepEqual(
    Array.from(adapters.recognizeModels("Qwen", ["Qwen3.6 Max Preview", "Qwen3.6-35B-A3B", "Qwen3-Max Thinking"])),
    ["Qwen3.6-Max-Preview", "Qwen3.6-35B-A3B", "Qwen3-Max"]
  );
  assert.deepEqual(Array.from(adapters.recognizeModels("Kimi", ["Kimi K2.6 Thinking", "K3 Swarm"])), ["K3 Swarm", "K2.6"]);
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
    Array.from(adapters.recognizeEfforts("ChatGPT", ["Instant", "Extra high", "Pro", "Pro Standard reasoning"])),
    ["Instant", "Extra High", "Pro"]
  );
  assert.deepEqual(
    Array.from(adapters.recognizeEfforts("Claude", ["Low", "xhigh", "Max"])),
    ["Low", "Extra High", "Max"]
  );
  assert.deepEqual(
    Array.from(adapters.recognizeEfforts("Kimi", ["Thinking effortStandard", "High"])),
    ["Standard", "High"]
  );
  assert.deepEqual(
    Array.from(adapters.recognizeEfforts("Qwen", ["Auto", "Thinking", "Fast"])),
    ["Auto", "Thinking", "Fast"]
  );
});

test("recognizes effort labels appended to collapsed model controls", () => {
  assert.deepEqual(Array.from(adapters.recognizeEfforts("Claude", ["Model: Opus 4.8 Low"])), ["Low"]);
  assert.deepEqual(Array.from(adapters.recognizeEfforts("Gemini", ["Gemini 3.1 Pro Extended"])), ["Extended"]);
});

test("operating modes are recognized separately from reasoning levels", () => {
  assert.deepEqual(
    Array.from(adapters.recognizeModes("Grok", ["Fast", "Auto", "Expert", "Heavy", "Search", "Multi-agent"])),
    ["Fast", "Auto", "Expert", "Heavy"]
  );
  assert.deepEqual(Array.from(adapters.recognizeEfforts("Grok", ["Fast", "Expert"])), []);
  assert.deepEqual(
    Array.from(adapters.recognizeModes("DeepSeek", ["Instant Mode", "Expert Mode", "Vision"])),
    ["Instant", "Expert", "Vision"]
  );
  assert.deepEqual(Array.from(adapters.recognizeToggles("DeepSeek", ["DeepThink", "Search the web"])), ["DeepThink", "Search"]);
  assert.deepEqual(
    Array.from(adapters.recognizeModes("Vibe", ["Fast", "Think", "Research"])),
    ["Fast", "Think", "Research"]
  );
  assert.deepEqual(
    Array.from(adapters.recognizeModes("Copilot", ["Quick response", "Think Deeper", "Search"])),
    ["Quick response", "Think Deeper", "Search"]
  );
});

test("tools and surfaces stay separate from models and modes", () => {
  assert.ok(adapters.PROVIDERS.Qwen.tools.includes("Deep Research"));
  assert.deepEqual(Array.from(adapters.recognizeModes("Qwen", ["Deep Research", "Create Image"])), []);
  assert.deepEqual(Array.from(adapters.recognizeEfforts("Qwen", ["Deep Research"])), []);
  assert.deepEqual(Array.from(adapters.PROVIDERS.Vibe.surfaces), ["Chat", "Work", "Code"]);
  assert.deepEqual(Array.from(adapters.PROVIDERS.ChatGPT.surfaces), ["Chat", "Work"]);
  assert.deepEqual(Array.from(adapters.PROVIDERS.Claude.surfaces), ["Chat", "Cowork"]);
  assert.ok(adapters.PROVIDERS.Kimi.tools.includes("Swarm"));
  // "Vibe Chat" is not presented as a model name.
  assert.deepEqual(Array.from(adapters.PROVIDERS.Vibe.models.map((model) => model.label)), ["Vibe"]);
});

test("product surfaces are detected from segmented radio state", () => {
  // ChatGPT's top-bar Chat/Work pair (aria-checked radios, verified live).
  const chatgpt = adapters.recognizeSurfaces("ChatGPT", [
    { text: "Chat", checked: true },
    { text: "Work", checked: false }
  ]);
  assert.deepEqual(Array.from(chatgpt.surfaces), ["Chat", "Work"]);
  assert.equal(chatgpt.active, "Chat");
  // Claude's Chat/Cowork radios share the popup with the Extended switch,
  // which must not be mistaken for a surface.
  const claude = adapters.recognizeSurfaces("Claude", [
    { text: "Cowork", checked: true },
    { text: "Chat", checked: false },
    { text: "ExtendedAlways uses deep reasoning", checked: true }
  ]);
  assert.deepEqual(Array.from(claude.surfaces), ["Chat", "Cowork"]);
  assert.equal(claude.active, "Cowork");
  // Providers without a surface switcher report nothing.
  assert.deepEqual(adapters.recognizeSurfaces("Gemini", [{ text: "Chat", checked: true }]).surfaces.length, 0);
});

test("toggle states are read from switch semantics, not visible text", () => {
  assert.deepEqual(
    { ...adapters.recognizeToggleStates("Claude", [{ text: "Extended thinking", checked: true }]) },
    { Extended: true }
  );
  assert.deepEqual(
    { ...adapters.recognizeToggleStates("DeepSeek", [
      { text: "DeepThink", checked: false },
      { text: "Search", checked: true }
    ]) },
    { DeepThink: false, Search: true }
  );
  assert.deepEqual({ ...adapters.recognizeToggleStates("Claude", [{ text: "Extended thinking" }]) }, {});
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
    scanned: true,
    nativeControl: false,
    modelSelector: false,
    efforts: [],
    texts: []
  }).label, "Free");
  assert.equal(adapters.inferPlan("Gemini", {
    modelSelector: true,
    efforts: ["Deep Think"],
    texts: []
  }).label, "AI Ultra");
  // An unexposed plan is reported plainly instead of with ambiguous copy.
  assert.equal(adapters.inferPlan("Gemini", {
    modelSelector: true,
    models: ["Gemini 3.1 Pro"],
    efforts: ["Extended"],
    texts: []
  }).label, "Not shown on page");
  assert.equal(adapters.inferPlan("Grok", {
    modelSelector: true,
    modes: ["Expert"],
    texts: []
  }).label, "SuperGrok or higher");
  assert.equal(adapters.inferPlan("Perplexity", {
    modelSelector: false,
    efforts: [],
    texts: []
  }).label, "Not shown on page");
  assert.equal(adapters.inferPlan("Copilot", {
    modelSelector: true,
    modes: ["Think Deeper"],
    texts: ["Microsoft 365"]
  }).label, "Microsoft 365");
});

test("an unknown plan never disables a detected native selector", () => {
  const snapshot = adapters.sanitizeCapabilitySnapshot("Gemini", {
    schemaVersion: adapters.CAPABILITY_SCHEMA_VERSION,
    extensionVersion: "1.6.0",
    provider: "Gemini",
    scanned: true,
    nativeControl: true,
    optionsVerified: false,
    modelSelector: true,
    models: [],
    efforts: [],
    toggles: [],
    plan: { label: "Not shown on page", confidence: "low", source: "capabilities" }
  }, "1.6.0");
  assert.equal(snapshot.modelSelector, true, "native control keeps the selector enabled");
  assert.equal(adapters.availabilityFor(snapshot), "uncertain");
});

test("availability distinguishes confirmed, uncertain, unavailable, unknown", () => {
  assert.equal(adapters.availabilityFor(null), "unknown");
  assert.equal(adapters.availabilityFor({ scanned: false }), "unknown");
  assert.equal(adapters.availabilityFor({ scanned: true, nativeControl: false }), "unavailable");
  assert.equal(adapters.availabilityFor({ scanned: true, nativeControl: true, optionsVerified: false }), "uncertain");
  assert.equal(adapters.availabilityFor({ scanned: true, nativeControl: true, optionsVerified: true }), "confirmed");
});

test("current fallback catalogs reflect the signed-in audit", () => {
  assert.deepEqual(
    Array.from(adapters.PROVIDERS.ChatGPT.models.map((model) => model.label)),
    ["GPT-5.6 Sol", "GPT-5.5"]
  );
  const chatgpt = adapters.PROVIDERS.ChatGPT.models[0];
  const extraHigh = chatgpt.efforts.find((effort) => effort.label === "Extra High");
  assert.equal(extraHigh.minTier, "Pro");

  assert.deepEqual(
    Array.from(adapters.PROVIDERS.Claude.models.map((model) => model.label)),
    ["Fable 5", "Opus 4.8", "Sonnet 5", "Haiku 4.5"]
  );
  assert.equal(adapters.PROVIDERS.Claude.models[0].toggle, "Extended");

  const geminiPro = adapters.PROVIDERS.Gemini.models.find((model) => model.label === "Gemini 3.1 Pro");
  assert.equal(geminiPro.minTier, "Free");
  assert.deepEqual(
    Array.from(adapters.PROVIDERS.Gemini.models.map((model) => model.label)),
    ["Gemini 3.1 Flash-Lite", "Gemini 3.5 Flash", "Gemini 3.1 Pro"]
  );
  assert.deepEqual(Array.from(adapters.PROVIDERS.Gemini.tiers), ["Free", "AI Plus", "AI Pro", "AI Ultra"]);

  // Grok: mode picker, no exposed model version.
  assert.equal(adapters.PROVIDERS.Grok.selectorKind, "mode");
  assert.deepEqual(
    Array.from(adapters.PROVIDERS.Grok.modes.map((mode) => typeof mode === "string" ? mode : mode.label)),
    ["Fast", "Auto", "Expert", "Heavy"]
  );
  assert.equal(adapters.PROVIDERS.Grok.defaultModel.label, "Grok");

  // DeepSeek: no invented V4 model names.
  assert.deepEqual(Array.from(adapters.PROVIDERS.DeepSeek.models.map((model) => model.label)), ["DeepSeek"]);
  assert.deepEqual(Array.from(adapters.PROVIDERS.DeepSeek.modes), ["Instant", "Expert", "Vision"]);
  assert.deepEqual(Array.from(adapters.PROVIDERS.DeepSeek.toggles), ["DeepThink", "Search"]);

  assert.deepEqual(
    Array.from(adapters.PROVIDERS.Perplexity.models.map((model) => model.label)),
    ["Best", "Sonar 2", "GPT-5.6 Terra", "GPT-5.6 Sol", "Gemini 3.1 Pro", "Claude Sonnet 5",
      "Claude Opus 4.8", "GLM 5.2", "Kimi K2.6", "Grok 4.5", "Nemotron 3 Ultra"]
  );

  assert.equal(adapters.PROVIDERS.Qwen.models.length, 16);
  assert.deepEqual(Array.from(adapters.PROVIDERS.Qwen.models.map((model) => model.label)).slice(0, 2), ["Qwen3.7-Plus", "Qwen3.7-Max"]);
  assert.ok(adapters.PROVIDERS.Qwen.models.some((model) => model.label === "Qwen3-VL-235B-A22B"));
  assert.deepEqual(Array.from(adapters.PROVIDERS.Qwen.effortLabels), ["Auto", "Thinking", "Fast"]);

  assert.deepEqual(Array.from(adapters.PROVIDERS.Kimi.models.map((model) => model.label)), ["K3", "K3 Swarm", "K2.6"]);
  assert.ok(adapters.PROVIDERS.Kimi.effortLabels.includes("Standard"));
  assert.deepEqual(Array.from(adapters.PROVIDERS.Kimi.tiers), ["Adagio", "Moderato", "Allegretto", "Allegro", "Vivace"]);
  assert.deepEqual(Array.from(adapters.PROVIDERS.Grok.tiers), ["Free", "SuperGrok Lite", "SuperGrok", "SuperGrok Heavy"]);
  assert.equal(Object.keys(adapters.PROVIDERS).filter((name) => name !== "AI").length, 14);
});

test("capability cache is release-scoped and sanitized", () => {
  const snapshot = {
    schemaVersion: adapters.CAPABILITY_SCHEMA_VERSION,
    extensionVersion: "1.6.0",
    provider: "Claude",
    scanned: true,
    nativeControl: true,
    optionsVerified: true,
    modelSelector: true,
    effortSelector: true,
    models: ["Opus 4", "Opus 4.8", "Sonnet 5"],
    efforts: ["High", "Invented"],
    toggles: ["Extended", "Invented"],
    toggleStates: { Extended: true, Invented: true },
    modelBadges: { "Opus 4.8": ["Max", "Bogus"] },
    voiceAvailable: true
  };
  assert.equal(adapters.sanitizeCapabilitySnapshot("Claude", { ...snapshot, schemaVersion: 3 }, "1.6.0"), null);
  assert.equal(adapters.sanitizeCapabilitySnapshot("Claude", snapshot, "1.5.0"), null);
  assert.equal(adapters.sanitizeCapabilitySnapshot("Gemini", snapshot, "1.6.0"), null, "provider mismatch invalidates");
  const accepted = adapters.sanitizeCapabilitySnapshot("Claude", snapshot, "1.6.0");
  assert.deepEqual(Array.from(accepted.models), ["Opus 4.8", "Sonnet 5"]);
  assert.deepEqual(Array.from(accepted.efforts), ["High"]);
  assert.deepEqual(Array.from(accepted.toggles), ["Extended"]);
  assert.deepEqual({ ...accepted.toggleStates }, { Extended: true });
  assert.deepEqual(JSON.parse(JSON.stringify(accepted.modelBadges)), { "Opus 4.8": ["Max"] });
  assert.equal(accepted.selectorKind, "model");
});

test("conversations dedupe by stable id and canonical url", () => {
  // Query strings and hashes never fork a conversation identity.
  assert.equal(
    adapters.canonicalConversationId("ChatGPT", "https://chatgpt.com/c/abc-123?model=gpt"),
    "/c/abc-123"
  );
  // Perplexity: retitled slugs share the trailing thread id.
  const first = adapters.canonicalConversationId("Perplexity", "https://www.perplexity.ai/search/my-question-vYNfsyjRQaySJOWCSyLcOQ");
  const retitled = adapters.canonicalConversationId("Perplexity", "https://www.perplexity.ai/search/renamed-title-here-vYNfsyjRQaySJOWCSyLcOQ?login-source=visitorGate");
  assert.equal(first, retitled);
  assert.equal(first, "/search/vYNfsyjRQaySJOWCSyLcOQ");
  // Short human-word tails are not mistaken for thread ids.
  assert.equal(
    adapters.canonicalConversationId("Perplexity", "https://www.perplexity.ai/search/understanding-transformers"),
    "/search/understanding-transformers"
  );
});

test("snapshot freshness classes drive the popup's status chip", () => {
  const now = 1_000_000;
  assert.equal(adapters.freshnessFor(null, 1000, now), "none");
  assert.equal(adapters.freshnessFor({ scanned: false }, 1000, now), "detecting");
  assert.equal(adapters.freshnessFor({ scanned: true, updatedAt: now - 500 }, 1000, now), "live");
  assert.equal(adapters.freshnessFor({ scanned: true, updatedAt: now - 5000 }, 1000, now), "stale");
});

test("provider controls identify models, modes, bots, styles, and assistants", () => {
  assert.equal(adapters.PROVIDERS.ChatGPT.selectorKind, "model");
  assert.equal(adapters.PROVIDERS.Copilot.selectorKind, "mode");
  assert.equal(adapters.PROVIDERS.Grok.selectorKind, "mode");
  assert.equal(adapters.PROVIDERS.DeepSeek.selectorKind, "mode");
  assert.equal(adapters.PROVIDERS.Vibe.selectorKind, "mode");
  assert.equal(adapters.PROVIDERS.Poe.selectorKind, "bot");
  assert.equal(adapters.PROVIDERS["Character.AI"].selectorKind, "style");
  assert.equal(adapters.PROVIDERS.Pi.selectorKind, "assistant");
});
