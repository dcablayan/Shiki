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

function modelGroups(provider, labels, selectedLabel, confirmedLabels) {
  const groups = adapters.groupModelChoices(provider, labels, selectedLabel, confirmedLabels);
  return { current: Array.from(groups.current), older: Array.from(groups.older) };
}

test("compact Claude choices retain the latest release of every family", () => {
  const labels = ["Opus 5.5", "Fable 5.1", "Sonnet 5.5", "Haiku 5.5", "Fable 5", "Opus 5", "Opus 4.8", "Opus 4.7", "Opus 4.6", "Opus 3", "Sonnet 5", "Haiku 4.5", "Sonnet 4.6"];
  assert.deepEqual(modelGroups("Claude", labels, "Opus 5.5"), {
    current: labels.slice(0, 4), older: labels.slice(4)
  });
});

test("a newly discovered release tucks older versions away while the active model stays prominent", () => {
  const labels = ["Opus 5.5", "Opus 6.1", "Sonnet 5.5", "Opus 5", "Haiku 5.5"];
  assert.deepEqual(modelGroups("Claude", labels, "Claude Opus 5"), {
    current: ["Opus 6.1", "Sonnet 5.5", "Opus 5", "Haiku 5.5"], older: ["Opus 5.5"]
  });
  // Changing the selected value affects presentation only; the helper must
  // neither drop the former choice nor retain it as a false latest release.
  assert.deepEqual(modelGroups("Claude", labels, "Opus 6.1"), {
    current: ["Opus 6.1", "Sonnet 5.5", "Haiku 5.5"], older: ["Opus 5.5", "Opus 5"]
  });
});

test("release comparison uses numeric components rather than decimal or lexical order", () => {
  assert.deepEqual(modelGroups("Claude", ["Opus 5.9", "Opus 5.10", "Opus 5.10.1", "Opus 5.10.0", "Sonnet 5", "Sonnet 5.0", "Haiku 999999999999999999999"]), {
    current: ["Opus 5.10.1", "Sonnet 5", "Sonnet 5.0", "Haiku 999999999999999999999"],
    older: ["Opus 5.9", "Opus 5.10", "Opus 5.10.0"]
  });
});

test("unknown families, unversioned names and specialized releases remain visible", () => {
  const labels = ["Auto", "Opus", "Lyric 6", "Lyric 7", "Opus 5.5", "Opus 6 Preview", "Opus 6 Max", "Opus 5.5 Extended", "Opus 5.5-20261016"];
  assert.deepEqual(modelGroups("Claude", labels), { current: labels, older: [] });
  assert.deepEqual(modelGroups("ChatGPT", ["GPT-6", "GPT-5.5", "GPT-5.6 Sol", "GPT-6 Sol", "GPT-5.6 Pro", "o3", "o4-mini"]), {
    current: ["GPT-6", "GPT-5.6 Sol", "GPT-6 Sol", "GPT-5.6 Pro", "o3", "o4-mini"], older: ["GPT-5.5"]
  });
});

test("shared grouping compares only the same known variant and respects provider selector categories", () => {
  assert.deepEqual(modelGroups("Gemini", ["Gemini 3.1 Pro", "Gemini 4 Pro", "Gemini 3.5 Flash", "Gemini 3.1 Flash-Lite", "Gemini 4 Argon"]), {
    current: ["Gemini 4 Pro", "Gemini 3.5 Flash", "Gemini 3.1 Flash-Lite", "Gemini 4 Argon"], older: ["Gemini 3.1 Pro"]
  });
  assert.deepEqual(modelGroups("Qwen", ["Qwen3.6-Plus", "Qwen3.7-Plus", "Qwen3.6-Max-Preview", "Qwen3.7-Max", "Qwen3.5-Omni-Plus", "Qwen3.6-27B"]), {
    current: ["Qwen3.7-Plus", "Qwen3.6-Max-Preview", "Qwen3.7-Max", "Qwen3.5-Omni-Plus", "Qwen3.6-27B"], older: ["Qwen3.6-Plus"]
  });
  assert.deepEqual(modelGroups("Kimi", ["K2.6", "K3", "K3 Swarm"]), { current: ["K3", "K3 Swarm"], older: ["K2.6"] });
  assert.deepEqual(modelGroups("Perplexity", ["Best", "Claude Opus 5", "Claude Opus 5.5", "Gemini 3.1 Pro", "Gemini 4 Pro"]), {
    current: ["Best", "Claude Opus 5.5", "Gemini 4 Pro"], older: ["Claude Opus 5", "Gemini 3.1 Pro"]
  });
  for (const provider of ["Poe", "Grok", "DeepSeek", "Character.AI", "Unknown provider"]) {
    const labels = ["Opus 5", "Opus 6", "GPT-5", "GPT-6", "Auto", "Fast"];
    assert.deepEqual(modelGroups(provider, labels), { current: labels, older: [] });
  }
});

test("grouping preserves exact labels, duplicates and source arrays without adding choices", () => {
  const labels = Object.freeze(["Claude Opus 5", "Claude Opus 6", "Opus 5", "Opus 5", "Custom option"]);
  const groups = modelGroups("Claude", labels);
  assert.deepEqual(groups, { current: ["Claude Opus 6", "Custom option"], older: ["Claude Opus 5", "Opus 5", "Opus 5"] });
  assert.equal(groups.current.length + groups.older.length, labels.length);
  assert.deepEqual(modelGroups("Claude", null), { current: [], older: [] });
});

test("an unseen newer fallback cannot bury the latest usable model from a partial scan", () => {
  const labels = ["Qwen3.7-Max", "Qwen3.6-Plus", "Qwen3.5-Plus", "Qwen3.7-Plus", "Qwen3.5-Omni-Plus"];
  const confirmed = ["Qwen3.7-Max", "Qwen3.6-Plus", "Qwen3.5-Plus"];
  assert.deepEqual(modelGroups("Qwen", labels, "Qwen3.7-Max", confirmed), {
    current: ["Qwen3.7-Max", "Qwen3.6-Plus", "Qwen3.7-Plus", "Qwen3.5-Omni-Plus"], older: ["Qwen3.5-Plus"]
  });
  const complete = modelGroups("Qwen", labels, "Qwen3.7-Max", [...confirmed, "Qwen3.7-Plus"]);
  assert.deepEqual(complete, {
    current: ["Qwen3.7-Max", "Qwen3.7-Plus", "Qwen3.5-Omni-Plus"], older: ["Qwen3.6-Plus", "Qwen3.5-Plus"]
  });
  assert.deepEqual(modelGroups("Qwen", labels, "Qwen3.7-Max"), complete, "Catalog-only grouping is unchanged when there is no live evidence");
  assert.deepEqual(modelGroups("Claude", ["Opus 6", "Opus 5", "Sonnet 5.5"], "Sonnet 5.5", ["Claude Opus 5"]), {
    current: ["Opus 6", "Opus 5", "Sonnet 5.5"], older: []
  }, "Native brand prefixes do not lose the confirmation for the same exact model");
});

test("every provider catalog keeps all choices reachable and every active choice in the main group", () => {
  const expectedOlder = {
    ChatGPT: ["GPT-6.2"],
    Claude: ["Sonnet 5.5", "Opus 5.5", "Fable 5.1", "Opus 5", "Fable 5", "Opus 4.8", "Sonnet 5", "Opus 4.7", "Opus 4.6", "Opus 3"],
    Gemini: [], Grok: [], DeepSeek: [], Copilot: [], Perplexity: ["Claude Sonnet 5.5", "Claude Opus 5.5"], "Meta AI": [],
    "Character.AI": [], Poe: [], Pi: [], Vibe: [],
    Qwen: ["Qwen3.7-Max", "Qwen3.6-Plus", "Qwen3.5-Plus", "Qwen3-Max"],
    Kimi: ["K3", "K2.8 Preview"], AI: []
  };
  assert.deepEqual(Object.keys(expectedOlder).sort(), Object.keys(adapters.PROVIDERS).sort(), "new providers must receive an explicit grouping expectation");
  for (const [provider, config] of Object.entries(adapters.PROVIDERS)) {
    const labels = Array.from(config.models, (model) => model.label);
    const groups = modelGroups(provider, labels);
    assert.deepEqual(groups.older, expectedOlder[provider], provider);
    assert.deepEqual(groups.current, labels.filter((label) => !expectedOlder[provider].includes(label)), `${provider}: preserve main-menu order`);
    for (const active of labels) {
      const selected = modelGroups(provider, labels, active);
      assert.ok(selected.current.includes(active), `${provider}: active ${active} stays visible`);
      assert.ok(!selected.older.includes(active), `${provider}: active ${active} is not duplicated in older models`);
      assert.deepEqual([...selected.current, ...selected.older].sort(), [...labels].sort(), `${provider}: selection does not remove or create choices`);
    }
  }
});

test("new native versions on each grouped provider preserve the older selection's exact identity", () => {
  const cases = [
    { provider: "ChatGPT", labels: ["GPT-6", "GPT-5.5", "GPT-6 Pro"], active: "GPT-5.5", current: ["GPT-6", "GPT-6 Pro"], older: ["GPT-5.5"] },
    { provider: "Gemini", labels: ["Gemini 4 Pro", "Gemini 3.1 Pro", "Gemini 4 Flash", "Gemini 3.5 Flash", "Gemini 3.1 Flash-Lite"], active: "Gemini 3.1 Pro", current: ["Gemini 4 Pro", "Gemini 4 Flash", "Gemini 3.1 Flash-Lite"], older: ["Gemini 3.1 Pro", "Gemini 3.5 Flash"] },
    { provider: "Perplexity", labels: ["Best", "GPT-6", "GPT-5.5", "Claude Opus 6", "Claude Opus 5.5", "Gemini 4 Pro", "Gemini 3.1 Pro", "Qwen4-Plus", "Qwen3.7-Plus", "Kimi K4", "Kimi K3"], active: "Claude Opus 5.5", current: ["Best", "GPT-6", "Claude Opus 6", "Gemini 4 Pro", "Qwen4-Plus", "Kimi K4"], older: ["GPT-5.5", "Claude Opus 5.5", "Gemini 3.1 Pro", "Qwen3.7-Plus", "Kimi K3"] },
    { provider: "Qwen", labels: ["Qwen4-Plus", "Qwen3.7-Plus", "Qwen4-Max", "Qwen3.7-Max", "Qwen4-Flash", "Qwen3.5-Flash", "Qwen3.5-Omni-Flash"], active: "Qwen3.7-Max", current: ["Qwen4-Plus", "Qwen4-Max", "Qwen4-Flash", "Qwen3.5-Omni-Flash"], older: ["Qwen3.7-Plus", "Qwen3.7-Max", "Qwen3.5-Flash"] },
    { provider: "Kimi", labels: ["K4", "K3", "K2.6", "K3 Swarm"], active: "K2.6", current: ["K4", "K3 Swarm"], older: ["K3", "K2.6"] }
  ];
  for (const { provider, labels, active, current, older } of cases) {
    assert.deepEqual(modelGroups(provider, labels), { current, older }, provider);
    const selected = modelGroups(provider, labels, active);
    assert.deepEqual(selected.current, labels.filter((label) => current.includes(label) || label === active), `${provider}: active older model is promoted in native order`);
    assert.deepEqual(selected.older, older.filter((label) => label !== active), `${provider}: other older models stay tucked away`);
    assert.equal(adapters.nativeModelLabel(provider, active), active, `${provider}: discovery keeps the exact older identity`);
    assert.ok(adapters.modelOptionScore(active, active) > 0, `${provider}: switching still targets the exact older choice`);
  }
});

test("provider modes, bots, styles and unversioned assistants are not mistaken for release progressions", () => {
  const fixtures = {
    Grok: ["Fast", "Auto", "Expert", "Heavy"],
    DeepSeek: ["Instant", "Expert", "Vision"],
    Copilot: ["Quick response", "Smart", "Think Deeper", "Study and learn", "Search"],
    Vibe: ["Fast", "Think", "Research"],
    Poe: ["Assistant", "Claude-Opus-5", "Claude-Opus-5.5", "Custom-Bot-1", "Custom-Bot-2"],
    "Character.AI": ["PipSqueak 3", "PipSqueak 2", "ShortSqueak", "DeepSqueak", "LongSqueak", "Rawr"],
    Pi: ["Pi"], "Meta AI": ["Muse Spark"]
  };
  for (const [provider, labels] of Object.entries(fixtures)) {
    assert.deepEqual(modelGroups(provider, labels), { current: labels, older: [] }, provider);
  }
});

test("Claude legacy thinking switch states never become model choices or survive in cached models", () => {
  for (const label of ["Off", "On", "off", " ON "]) {
    assert.equal(adapters.nativeModelLabel("Claude", label), "");
  }
  const labels = ["Haiku 4.5", "Off", "On", "Lyric 6.2", "Offbeat 7", "Off 2"];
  const expected = ["Haiku 4.5", "Lyric 6.2", "Offbeat 7", "Off 2"];
  assert.deepEqual(Array.from(adapters.sanitizeModelLabels("Claude", labels)), expected);
  for (const label of expected) assert.equal(adapters.nativeModelLabel("Claude", label), label);
  const snapshot = adapters.sanitizeCapabilitySnapshot("Claude", {
    schemaVersion: adapters.CAPABILITY_SCHEMA_VERSION,
    provider: "Claude", models: labels, toggles: ["Extended"], toggleStates: { Extended: false }
  });
  assert.deepEqual(Array.from(snapshot.models), expected);
  assert.equal(snapshot.toggleStates.Extended, false, "the actual disabled reasoning state is preserved");
  // The correction is scoped to Claude's observed toggle, not a global name
  // ban that could remove a bot/style or mode on another provider.
  assert.equal(adapters.nativeModelLabel("Poe", "Off"), "Off");
  assert.deepEqual(Array.from(adapters.sanitizeModelLabels("Grok", ["Off", "Grok"])), ["Off", "Grok"]);
});

test("Gemini reasoning headings are excluded from live and cached model choices", () => {
  const headings = ["Thinking level", "Thinking effort", "Reasoning level", "Reasoning effort", "Effort"];
  for (const heading of headings) assert.equal(adapters.nativeModelLabel("Gemini", heading), "", heading);
  const models = ["Gemini 3.8 Flash", "Gemini 3.5 Flash-Lite", "Gemini 3.1 Pro", "Gemini 4 Argon", "Thinking level 2"];
  assert.equal(adapters.nativeModelLabel("Gemini", "4 Argon"), "Gemini 4 Argon");
  for (const label of models) assert.equal(adapters.nativeModelLabel("Gemini", label), label, label);
  const snapshot = adapters.sanitizeCapabilitySnapshot("Gemini", {
    schemaVersion: adapters.CAPABILITY_SCHEMA_VERSION, provider: "Gemini",
    models: [...models, ...headings], efforts: ["Standard", "Extended", "Deep Think"]
  });
  assert.deepEqual(Array.from(snapshot.models), models);
  assert.deepEqual(Array.from(snapshot.efforts), ["Standard", "Extended", "Deep Think"]);
  // Heading filtering is for model menus; it must not become a global ban on
  // native mode names or user-created bot identities on different selectors.
  assert.deepEqual(Array.from(adapters.sanitizeModelLabels("Grok", ["Thinking level"])), ["Thinking level"]);
  assert.equal(adapters.nativeModelLabel("Poe", "Thinking level"), "Thinking level");
});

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
  // A legacy name must not silently select its successor.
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
    ["Dynamic", "Braniac", "PipSqueak"]
  );
});

test("perplexity preserves older model generations as distinct native choices", () => {
  assert.deepEqual(
    Array.from(adapters.recognizeModels("Perplexity", ["Sonar", "Claude Sonnet 4.6", "Gemini 3.1 Pro", "Grok 4"])),
    ["Sonar", "Claude Sonnet 4.6", "Gemini 3.1 Pro", "Grok 4"]
  );
  assert.deepEqual(
    Array.from(adapters.recognizeModels("Perplexity", ["Nemotron 3 Ultra", "GLM 5.2", "Kimi K2.6"])),
    ["Nemotron 3 Ultra", "GLM 5.2", "Kimi K2.6"]
  );
  assert.deepEqual(
    Array.from(adapters.sanitizeModelLabels("Perplexity", ["Sonar", "Sonar 2", "Claude Sonnet 4.6", "Claude Sonnet 5", "Grok 4", "Grok 4.6"])),
    ["Sonar", "Sonar 2", "Claude Sonnet 4.6", "Claude Sonnet 5", "Grok 4", "Grok 4.6"]
  );
});

test("catalog recognition never truncates a new model to a catalog version prefix", () => {
  assert.deepEqual(
    Array.from(adapters.recognizeModels("Perplexity", ["Claude Opus 5.5 Max", "Claude Sonnet 5.5", "Sonar 20 Preview", "GLM 5.30"])),
    ["Claude Sonnet 5.5", "Claude Opus 5.5", "Sonar 20", "GLM 5.30"]
  );
  assert.deepEqual(
    Array.from(adapters.recognizeModels("Kimi", ["Kimi K3.1 Swarm Preview"])),
    ["K3.1 Swarm"]
  );
  assert.equal(adapters.modelOptionScore("Claude Opus 5", "Claude Opus 5.5 Max"), 0);
  assert.equal(adapters.modelOptionScore("Sonar 2", "Sonar 20 Preview"), 0);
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
  assert.deepEqual(Array.from(adapters.recognizeModels("Kimi", ["Kimi K2.6 Thinking", "K3 Swarm"])), ["K2.6", "K3 Swarm"]);
});

test("catalog-backed providers retain new live rollout models", () => {
  assert.deepEqual(
    Array.from(adapters.recognizeModels("Qwen", ["Qwen3.8-Coder New architecture"])),
    ["Qwen3.8-Coder"]
  );
  assert.deepEqual(
    Array.from(adapters.recognizeModels("Kimi", ["Kimi K4 Swarm Preview"])),
    ["K4 Swarm"]
  );
  assert.deepEqual(
    Array.from(adapters.recognizeModels("Perplexity", ["Claude Fable 6 Early access"])),
    ["Claude Fable 6"]
  );
});

test("isolated native labels preserve future families and complete sibling identities", () => {
  for (const [provider, label] of [["ChatGPT", "GPT-7 Nebula"], ["Claude", "Lyric 6.2"], ["Gemini", "Gemini 4 Argon"], ["Poe", "Mistral-Large-4"], ["Qwen", "Qwen4-Nova"], ["Character.AI", "BrightSqueak 4"]]) {
    assert.equal(adapters.nativeModelLabel(provider, label), label);
  }
  for (const label of ["More models", "Upgrade to Pro", "Select model", "Thinking effort", "High", "Chat", "person@example.com", "(opens in new tab)", "Opens in a new window"]) {
    assert.equal(adapters.nativeModelLabel("ChatGPT", label), "", label);
  }
  assert.equal(adapters.nativeModelLabel("Grok", "New model 9"), "", "mode-only providers cannot invent model controls");
  for (const label of ["Extra", "xhigh", "Effort"]) assert.equal(adapters.nativeModelLabel("Claude", label), "", `${label} is a native effort label`);
  assert.equal(adapters.modelIdentityMatches("GPT-6", "GPT-6 Pro"), false);
  assert.equal(adapters.modelIdentityMatches("GPT-7 Nebula", "GPT-7 Nebula Mini"), false);
  assert.equal(adapters.modelIdentityMatches("Opus 5", "Opus 5.5"), false);
  assert.equal(adapters.modelIdentityMatches("Gemini 4 Argon", "4 Argon"), true);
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
    ["Instant", "XHigh", "Pro", "Pro Standard"]
  );
  assert.deepEqual(
    Array.from(adapters.recognizeEfforts("Claude", ["Low", "xhigh", "Max"])),
    ["Low", "Extra High", "Max"]
  );
  assert.deepEqual(
    Array.from(adapters.recognizeEfforts("Kimi", ["Thinking effortStandard", "High", "Max Consumes more credits"])),
    ["Standard", "High", "Max"]
  );
  assert.deepEqual(
    Array.from(adapters.recognizeEfforts("Qwen", ["Auto", "Thinking", "Fast"])),
    ["Auto", "Thinking", "Fast"]
  );
});

test("ChatGPT keeps Chat Pro and Work Astra identities and distinct Pro effort settings", () => {
  assert.deepEqual(
    Array.from(adapters.recognizeModels("ChatGPT", ["GPT-6 Pro", "GPT-6 Astra", "GPT-6.1 Sol", "GPT-6 Luna"])),
    ["GPT-6 Pro", "GPT-6 Astra", "GPT-6.1 Sol", "GPT-6 Luna"]
  );
  assert.deepEqual(
    Array.from(adapters.recognizeEfforts("ChatGPT", ["Pro Extended reasoning", "Pro Standard reasoning", "Pro", "Ultra", "Max"])),
    ["Max", "Ultra", "Pro", "Pro Standard", "Pro Extended"]
  );
  assert.deepEqual(
    Array.from(adapters.recognizeEfforts("ChatGPT", ["Instant", "GPT-5.5", "GPT-6 Pro"])),
    ["Instant"],
    "Pro inside a model identity is not an effort selection"
  );
  assert.deepEqual(
    Array.from(adapters.recognizeEfforts("ChatGPT", ["Model: GPT-6 Pro"])),
    [],
    "an aria-label prefix does not turn the Pro model suffix into effort"
  );
  assert.deepEqual(
    Array.from(adapters.recognizeEfforts("ChatGPT", ["GPT-6 Pro Pro Extended"])),
    ["Pro Extended"],
    "closed controls may contain both model identity and a distinct effort"
  );
  const chatPro = adapters.PROVIDERS.ChatGPT.models.find((model) => model.label === "GPT-6.3 Pro");
  assert.equal(chatPro.minTier, "Pro");
  assert.deepEqual(Array.from(chatPro.efforts, (level) => level.label || level), ["Light", "Medium", "High", "XHigh", "Ultra", "Pro"]);
  for (const label of ["GPT-6 Pro", "GPT-6", "GPT-5.6 Sol", "GPT-5.5", "GPT-5.4"]) {
    assert.equal(adapters.PROVIDERS.ChatGPT.models.some((model) => model.label === label), false);
    assert.equal(adapters.nativeModelLabel("ChatGPT", label), label);
  }
});

test("Poe preserves complete hyphenated native bot identities", () => {
  const labels = ["Assistant", "Claude-Sonnet-5.5", "Claude-Opus-5.5", "GPT-6-Astra", "GPT-6.1-Sol", "Gemini-3.7-Flash",
    "Kimi-K3", "GLM-5.3", "Grok-4.6", "GPT-6.3-Astra", "Claude-Opus-5.6", "Claude-Fable-5.2", "Gemini-4-Neon",
    "Gemini-Helium", "Gemini-4-Carbon", "Gemini-4-Argon", "Grok-4.7", "Kimi-K3.1-Pro", "Qwen4-Max", "Mistral-Large-4"];
  assert.deepEqual(Array.from(adapters.recognizeModels("Poe", labels)), labels);
  for (const label of labels) assert.equal(adapters.nativeModelLabel("Poe", label), label);
  assert.ok(adapters.modelOptionScore("Claude-Sonnet-5.5", "Claude-Sonnet-5.5 Subscriber") > 0);
  assert.equal(adapters.modelOptionScore("Claude-Sonnet-5", "Claude-Sonnet-5.5 Subscriber"), 0);
  assert.deepEqual(Array.from(adapters.PROVIDERS.Poe.models, (model) => model.label), ["Assistant"], "bot inventory is discovered from the native page");
});

test("current plan gates distinguish selectable models, routing, and reasoning", () => {
  const { Gemini, Perplexity, Claude, Kimi } = adapters.PROVIDERS;
  assert.deepEqual(Array.from(Gemini.models, (m) => m.minTier), Array.from(Gemini.tiers));
  assert.deepEqual(Array.from(Gemini.models[0].efforts), []);
  for (const model of Gemini.models.slice(1)) {
    assert.deepEqual(Array.from(model.efforts), ["Low", "Medium", "High"]);
    assert.equal(model.default, "Low");
  }
  assert.deepEqual(Array.from(Perplexity.models.filter((m) => m.minTier === "Max"), (m) => m.label),
    ["GPT-6.3 Astra", "Claude Opus 5.6", "Claude Opus 5.5", "Claude Fable 5.2"]);
  assert.equal(Claude.models.find((m) => m.label === "Sonnet 5.6").minTier, "Free");
  assert.equal(adapters.inferPlan("Claude", { texts: ["Ultra plan"] }).label, "Ultra");
  assert.equal(adapters.inferPlan("Kimi", { texts: ["K3.1 Pro", "High", "Max"] }).confidence, "low");
  assert.equal(adapters.inferPlan("Kimi", { texts: ["Kimi Plus"] }).label, "Plus");
  assert.equal(Kimi.models.some((m) => m.label.includes("Swarm")), false);
  assert.deepEqual(Array.from(adapters.recognizeEfforts("Kimi", ["High-Speed", "Extra Long"])), []);
  assert.deepEqual(Array.from(adapters.recognizeEfforts("ChatGPT", ["Ultrafast", "Light"])), ["Light"]);
  assert.deepEqual(Array.from(adapters.recognizeModes("Copilot", ["Auto", "Smart", "Guided Learning"])), ["Auto", "Smart", "Guided Learning"]);
});

test("new versions stay distinct across providers, with no truncated model or speed rows", () => {
  for (const [provider, labels] of [
    ["ChatGPT", ["GPT-6.2 Sol", "GPT-6.2 Sol Work", "GPT-6.3 Astra", "GPT-6.2 Astra", "GPT-6.1 Terra"]],
    ["Perplexity", ["Gemini Helium", "Gemini 4 Neon", "Nemotron 3.5 Super VL", "Amazon Ergo 1.0"]],
    ["DeepSeek", ["DeepSeek V4.1-Flash", "DeepSeek V4-Pro"]],
    ["Meta AI", ["Muse Spark 1.1", "Muse Wonder Full"]],
    ["Qwen", ["Qwen3.8-Max-0902", "Qwen4-Max-Preview", "Qwen4-35B-A3B"]],
    ["Kimi", ["K3.1 Pro", "K3.2 Flash", "Instant", "K3", "K2.8 Preview"]]
  ]) {
    assert.deepEqual(Array.from(adapters.recognizeModels(provider, labels)), labels, provider);
  }
  for (const speed of ["Standard", "Fast", "Ultrafast"]) assert.equal(adapters.nativeModelLabel("ChatGPT", speed), "");
  assert.equal(adapters.sanitizeCapabilitySnapshot("Gemini", { schemaVersion: 11, models: ["Gemini 3.5 Flash"] }), null);
  assert.deepEqual(modelGroups("Kimi", ["Instant", "K3", "K3.2 Flash"], "Instant", ["Instant", "K3"]).older, []);
});

test("Character.AI keeps style versions and the lite availability tier", () => {
  const styles = ["PipSqueak 3", "ShortSqueak", "DeepSqueak", "LongSqueak", "PipSqueak 2", "Rawr"];
  assert.deepEqual(Array.from(adapters.PROVIDERS["Character.AI"].models, (model) => model.label), styles);
  assert.deepEqual(Array.from(adapters.recognizeModels("Character.AI", styles.map((label) => `${label} New`))), styles);
  assert.equal(adapters.PROVIDERS["Character.AI"].defaultModel.label, "PipSqueak 3");
  assert.deepEqual(Array.from(adapters.PROVIDERS["Character.AI"].tiers), ["Free", "c.ai lite", "c.ai+"]);
  for (const label of ["DeepSqueak", "LongSqueak"]) {
    assert.equal(adapters.PROVIDERS["Character.AI"].models.find((model) => model.label === label).minTier, "c.ai lite");
  }
  assert.equal(adapters.inferPlan("Character.AI", { texts: ["c.ai lite"] }).label, "c.ai lite");
  assert.equal(adapters.inferPlan("Character.AI", { texts: ["c.ai+"] }).label, "c.ai+");
  assert.deepEqual(Array.from(adapters.recognizeModels("Character.AI", ["Dynamic", "PipSqueak", "Brainiac"])), ["Dynamic", "PipSqueak", "Braniac"], "observed legacy styles remain distinct");
});

test("Claude effort catalogs preserve always-thinking and legacy model differences", () => {
  for (const label of ["Sonnet 5.6", "Opus 5.6", "Fable 5.2", "Sonnet 5.5", "Opus 5.5", "Fable 5.1", "Opus 5"]) {
    const model = adapters.PROVIDERS.Claude.models.find((entry) => entry.label === label);
    assert.equal(model.thinkingRequired, true, `${label} always reasons`);
    assert.equal(model.toggle, undefined, `${label} has no thinking-off fallback`);
    assert.deepEqual(Array.from(model.efforts), ["Low", "Medium", "High", "Extra High", "Max"]);
  }
  const opus46 = adapters.PROVIDERS.Claude.models.find((entry) => entry.label === "Opus 4.6");
  assert.deepEqual(Array.from(opus46.efforts), ["Low", "Medium", "High", "Max"]);
  assert.equal(opus46.toggle, "Extended");
  for (const label of ["Haiku 4.5", "Sonnet 4.6"]) {
    assert.equal(adapters.PROVIDERS.Claude.models.some((model) => model.label === label), false);
    assert.equal(adapters.nativeModelLabel("Claude", label), label, "retained workspace choice");
  }
  assert.deepEqual(Array.from(adapters.PROVIDERS.Claude.models.find((model) => model.label === "Opus 3").efforts), []);
});

test("Kimi limits Max effort to K3 family fallbacks", () => {
  for (const label of ["K3", "K3.1 Pro", "K3.2 Flash"]) {
    const model = adapters.PROVIDERS.Kimi.models.find((entry) => entry.label === label);
    assert.deepEqual(Array.from(model.efforts), ["Standard", "High", "Max"]);
  }
  const { models, defaultModel } = adapters.PROVIDERS.Kimi;
  assert.equal(defaultModel.label, "Instant");
  assert.deepEqual(Array.from(models.find((m) => m.label === "Instant").efforts), ["Standard", "High"]);
  assert.equal(models.find((m) => m.label === "K3.1 Pro").default, "High");
  assert.deepEqual(Array.from(models.find((m) => m.label === "K2.8 Preview").efforts), []);
});

test("Vibe legacy modes and surfaces require native observation", () => {
  assert.deepEqual(Array.from(adapters.PROVIDERS.Vibe.modes), ["Fast", "Think"]);
  assert.deepEqual(Array.from(adapters.PROVIDERS.Vibe.detectedModes), ["Research"]);
  assert.deepEqual(Array.from(adapters.PROVIDERS.Vibe.surfaces), ["Work", "Code"]);
  assert.deepEqual(Array.from(adapters.PROVIDERS.Vibe.detectedSurfaces), ["Chat"]);
  assert.deepEqual(Array.from(adapters.recognizeModes("Vibe", ["Fast", "Think"])), ["Fast", "Think"]);
  assert.deepEqual(Array.from(adapters.recognizeModes("Vibe", ["Research"])), ["Research"]);
  const current = adapters.recognizeSurfaces("Vibe", [{ text: "Work", checked: true }, { text: "Code", checked: false }]);
  assert.deepEqual(Array.from(current.surfaces), ["Work", "Code"]);
  assert.equal(current.active, "Work");
  const legacy = adapters.recognizeSurfaces("Vibe", [{ text: "Chat", checked: true }, { text: "Work", checked: false }, { text: "Code", checked: false }]);
  assert.deepEqual(Array.from(legacy.surfaces), ["Work", "Code", "Chat"]);
  assert.equal(legacy.active, "Chat");
  const cached = adapters.sanitizeCapabilitySnapshot("Vibe", {
    schemaVersion: adapters.CAPABILITY_SCHEMA_VERSION,
    provider: "Vibe",
    modes: ["Fast", "Think", "Research", "Invented"],
    surfaces: ["Work", "Code", "Chat", "Invented"],
    activeSurface: "Chat"
  });
  assert.deepEqual(Array.from(cached.modes), ["Fast", "Think", "Research"]);
  assert.deepEqual(Array.from(cached.surfaces), ["Work", "Code", "Chat"]);
  assert.equal(cached.activeSurface, "Chat");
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
  assert.deepEqual(
    Array.from(adapters.recognizeModes("Perplexity", ["Search", "Deep research", "Model council Max", "Learn step by step"])),
    ["Search", "Deep Research", "Model council", "Learn step by step"]
  );
});

test("tools and surfaces stay separate from models and modes", () => {
  assert.ok(adapters.PROVIDERS.Qwen.tools.includes("Deep Research"));
  assert.deepEqual(Array.from(adapters.recognizeModes("Qwen", ["Deep Research", "Create Image"])), []);
  assert.deepEqual(Array.from(adapters.recognizeEfforts("Qwen", ["Deep Research"])), []);
  assert.deepEqual(Array.from(adapters.PROVIDERS.Vibe.surfaces), ["Work", "Code"]);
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
  }).label, "Plus or workspace");
  assert.equal(adapters.inferPlan("ChatGPT", {
    modelSelector: true, models: ["GPT-6 Pro"], efforts: ["Pro"], texts: ["Pro", "GPT-6 Pro"]
  }).label, "Pro or workspace");
  assert.equal(adapters.inferPlan("ChatGPT", { texts: ["ChatGPT Pro"] }).label, "Pro");
  assert.equal(adapters.inferPlan("ChatGPT", { texts: ["Pro plan"] }).label, "Pro");
  assert.equal(adapters.inferPlan("ChatGPT", { scanned: true, nativeControl: false }).confidence, "low");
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
    extensionVersion: "1.7.1",
    provider: "Gemini",
    scanned: true,
    nativeControl: true,
    optionsVerified: false,
    modelSelector: true,
    models: [],
    efforts: [],
    toggles: [],
    plan: { label: "Not shown on page", confidence: "low", source: "capabilities" }
  }, "1.7.1");
  assert.equal(snapshot.modelSelector, true, "native control keeps the selector enabled");
  assert.equal(adapters.availabilityFor(snapshot), "uncertain");
});

test("availability distinguishes confirmed, uncertain, unavailable, unknown", () => {
  assert.equal(adapters.availabilityFor(null), "unknown");
  assert.equal(adapters.availabilityFor({ scanned: false }), "unknown");
  assert.equal(adapters.availabilityFor({ scanned: true, nativeControl: false }), "unavailable");
  assert.equal(adapters.availabilityFor({ scanned: true, nativeControl: true, optionsVerified: false }), "uncertain");
  assert.equal(adapters.availabilityFor({ scanned: true, nativeControl: true, optionsVerified: true }), "confirmed");
  assert.equal(adapters.availabilityFor({ scanned: true, nativeControl: true, primaryOptionsVerified: true }), "confirmed");
});

test("partial category scans merge fallbacks without weakening verified categories", () => {
  assert.deepEqual(
    Array.from(adapters.mergeCapabilityOptions(
      ["Sonnet 5"],
      ["Sonnet 5"],
      ["Fable 5", "Opus 4.8", "Sonnet 5", "Haiku 4.5"],
      false
    )),
    ["Sonnet 5", "Fable 5", "Opus 4.8", "Haiku 4.5"]
  );
  assert.deepEqual(
    Array.from(adapters.mergeCapabilityOptions([], ["High"], ["Low", "Medium", "High", "Extra High", "Max"], false)),
    ["High", "Low", "Medium", "Extra High", "Max"]
  );
  assert.deepEqual(
    Array.from(adapters.mergeCapabilityOptions([], ["High"], ["Low", "Medium"], true)),
    ["High"]
  );
});

test("catalog fallbacks remain visible without pretending to be live-confirmed choices", () => {
  const kimi = {
    modelsVerified: false,
    models: ["K2.6"],
    effortsVerified: false,
    efforts: []
  };
  assert.equal(adapters.liveOptionStatus(kimi, "models", "K2.6", "K2.6"), "confirmed");
  assert.equal(adapters.liveOptionStatus(kimi, "models", "K3", "K2.6"), "unverified");
  assert.equal(adapters.liveOptionStatus(kimi, "efforts", "High"), "unverified");

  const qwen = {
    modelsVerified: true,
    models: ["Qwen3.7-Plus"],
    effortsVerified: true,
    efforts: ["Auto", "Thinking", "Fast"]
  };
  assert.equal(adapters.liveOptionStatus(qwen, "models", "Qwen3.8-Coder"), "unverified");
  assert.equal(adapters.liveOptionStatus(qwen, "efforts", "Fast"), "confirmed");
});

test("submenu and verification fixtures cover the Fable under-report regression", () => {
  assert.equal(adapters.isCapabilitySubmenu("models", "More models", false), true);
  assert.equal(adapters.isCapabilitySubmenu("models", "Selected Fable 5", false), false);
  assert.equal(adapters.isCapabilitySubmenu("models", "GPT-5.6 Sol", true), true);
  assert.equal(adapters.isCapabilitySubmenu("models", "Default", true), true);
  assert.equal(adapters.isCapabilitySubmenu("models", "Default", false), false);
  assert.equal(adapters.isCapabilitySubmenu("effort", "Thinking level", true), true);

  const partialClaude = adapters.verificationForScan(adapters.PROVIDERS.Claude, {
    nativeControl: true,
    rootMenuOpened: true,
    rootMenuComplete: true,
    modelSubmenuRequired: true,
    modelSubmenuOpened: false,
    effortsObserved: false,
    togglesObserved: true,
    surfaces: ["Chat", "Cowork"]
  });
  assert.equal(partialClaude.modelsVerified, false, "an unopened More models submenu keeps models unverified");
  assert.equal(partialClaude.effortsVerified, false, "a toggle cannot certify the effort ladder");
  assert.equal(partialClaude.togglesVerified, true);
  assert.equal(partialClaude.primaryOptionsVerified, false);

  const completeClaude = adapters.verificationForScan(adapters.PROVIDERS.Claude, {
    nativeControl: true,
    rootMenuOpened: true,
    rootMenuComplete: true,
    modelSubmenuRequired: true,
    modelSubmenuOpened: true,
    modelSubmenuComplete: true,
    effortSubmenuRequired: true,
    effortSubmenuOpened: true,
    effortSubmenuComplete: true,
    effortsObserved: true,
    togglesObserved: true,
    surfaces: ["Chat", "Cowork"]
  });
  assert.equal(completeClaude.modelsVerified, true);
  assert.equal(completeClaude.effortsVerified, true);
  assert.equal(completeClaude.primaryOptionsVerified, true);
});

test("persistent dialogs are not mistaken for provider capability menus", () => {
  assert.equal(
    adapters.capabilityEvidenceForText("Perplexity", "Cookie Policy We and our partners use cookies to improve our services"),
    false
  );
  assert.equal(
    adapters.capabilityEvidenceForText("Perplexity", "Access the top AI models Sonar 2 GPT-5.6 Terra Claude Sonnet 5"),
    true
  );
  assert.equal(adapters.capabilityEvidenceForText("Claude", "More models Opus 4.7 Sonnet 4.6"), true);
  assert.equal(adapters.capabilityEvidenceForText("Character.AI", "Chat styles Dynamic Prime Pawly"), true);
});

test("separate secondary controls verify Qwen efforts and Perplexity modes independently", () => {
  const qwen = adapters.verificationForScan(adapters.PROVIDERS.Qwen, {
    nativeControl: true,
    rootMenuOpened: true,
    rootMenuComplete: true,
    secondaryControlSeparate: true,
    secondaryNativeControl: true,
    secondaryMenuOpened: true,
    secondaryMenuComplete: true,
    effortsObserved: true,
    modesObserved: false,
    surfaces: []
  });
  assert.equal(qwen.modelsVerified, true);
  assert.equal(qwen.effortsVerified, true, "the Thinking combobox certifies the effort ladder");
  assert.equal(qwen.modesVerified, false, "Qwen's tools menu is not a reasoning mode menu");

  const perplexity = adapters.verificationForScan(adapters.PROVIDERS.Perplexity, {
    nativeControl: true,
    rootMenuOpened: true,
    rootMenuComplete: true,
    secondaryControlSeparate: true,
    secondaryNativeControl: true,
    secondaryMenuOpened: true,
    secondaryMenuComplete: true,
    effortsObserved: false,
    modesObserved: true,
    surfaces: []
  });
  assert.equal(perplexity.modelsVerified, true);
  assert.equal(perplexity.modesVerified, true, "the Search workflow menu certifies its own axis");
  assert.equal(perplexity.effortsVerified, false);

  const partialQwen = adapters.verificationForScan(adapters.PROVIDERS.Qwen, {
    nativeControl: true,
    rootMenuOpened: true,
    rootMenuComplete: true,
    secondaryControlSeparate: true,
    secondaryNativeControl: true,
    secondaryMenuOpened: false,
    effortsObserved: true,
    surfaces: []
  });
  assert.equal(partialQwen.modelsVerified, true);
  assert.equal(partialQwen.effortsVerified, false, "a failed secondary scan must retain effort fallbacks");

  const deepSeek = adapters.verificationForScan(adapters.PROVIDERS.DeepSeek, {
    nativeControl: true,
    inlineModesObserved: true,
    modesObserved: true,
    togglesObserved: true,
    surfaces: []
  });
  assert.equal(deepSeek.modesVerified, true);
  assert.equal(deepSeek.primaryOptionsVerified, true);
});

test("ChatGPT restricted models are current-tab only and excluded from stored capabilities", () => {
  const snapshot = { schemaVersion: adapters.CAPABILITY_SCHEMA_VERSION, provider: "ChatGPT", scanned: true,
    models: ["GPT Ada", "GPT-Ada", "GPT-6.3 Pro"], modelBadges: { "GPT Ada": ["New"] }, effortModel: "GPT Ada" };
  const live = adapters.sanitizeCapabilitySnapshot("ChatGPT", snapshot, "", true);
  assert.deepEqual(Array.from(live.models), ["GPT Ada", "GPT-6.3 Pro"]);
  const cached = adapters.sanitizeCapabilitySnapshot("ChatGPT", live);
  assert.doesNotMatch(JSON.stringify(cached), /Ada/i);
  assert.equal(adapters.sanitizeCapabilitySnapshot("ChatGPT", { ...snapshot, schemaVersion: 12 }), null);
  assert.equal(adapters.PROVIDERS.ChatGPT.models.some((m) => /Ada/i.test(m.label)), false);
});

test("a historical conversation label alone cannot disclose a limited ChatGPT model", () => {
  const ada = { id: "gpt-ada", label: "GPT Ada" };
  const snapshot = { schemaVersion: adapters.CAPABILITY_SCHEMA_VERSION, provider: "ChatGPT", models: [ada.label], effortModel: ada.label };
  for (const old of [null, snapshot, { ...snapshot, scanned: true, models: [] }]) {
    assert.equal(adapters.modelForDisplay("ChatGPT", ada, old).label, "ChatGPT");
    if (old) assert.doesNotMatch(JSON.stringify(adapters.sanitizeCapabilitySnapshot("ChatGPT", old, "", true)), /Ada/i);
  }
  assert.equal(adapters.modelForDisplay("ChatGPT", ada, { ...snapshot, scanned: true }), ada);
  assert.equal(adapters.modelForDisplay("ChatGPT", { label: "GPT-6.3 Pro" }, null).label, "GPT-6.3 Pro");
});

test("ChatGPT distinguishes six current levels, alternate spellings and tool controls", () => {
  const expected = ["Light", "Medium", "High", "XHigh", "Ultra", "Pro"];
  assert.deepEqual(Array.from(adapters.recognizeEfforts("ChatGPT", ["Light", "Medium", "High", "Ultra", "xhigh", "Extra High", "Pro"])), expected);
  for (const level of ["Extra High", "X-High", "xhigh", "Reasoning level: XHigh"]) {
    assert.equal(adapters.chatGPTEffort(level), "XHigh");
  }
  for (const label of ["Persistent", "Persistent mode", "Turn on Persistent mode", "XHigh", "Web search", "Skydive", "Think harder"]) {
    assert.equal(adapters.nativeModelLabel("ChatGPT", label), "", label);
  }
  assert.deepEqual(Array.from(adapters.recognizeEfforts("ChatGPT", ["Think harder", "Ultrafast", "GPT-6.3 Pro", "6.3 Pro", "Persistent mode", "Pro plan"])), []);
  const snapshot = { scanned: true, effortModel: "GPT-6.3 Astra", efforts: expected, models: ["GPT-6.3 Astra"] };
  assert.equal(adapters.chatProPreset(snapshot), true);
  assert.equal(adapters.chatProPreset({ ...snapshot, models: ["GPT-6.3 Astra", "GPT-6.3 Pro"] }), false);
  assert.equal(adapters.chatProPreset({ ...snapshot, effortModel: "GPT-6" }), false);
});

test("current fallback catalogs reflect the December 28 consumer-site audit", () => {
  assert.equal(adapters.CATALOG_AUDITED_AT, "2026-12-28");
  assert.deepEqual(
    Array.from(adapters.PROVIDERS.ChatGPT.models.map((model) => model.label)),
    ["Default", "GPT-6.3 Pro", "GPT-6.3", "GPT-6.3 Astra", "GPT-6.2 Sol", "GPT-6.1 Terra", "GPT-6.2"]
  );
  const chatgpt = adapters.PROVIDERS.ChatGPT.models.find((m) => m.label === "GPT-6.2");
  const extraHigh = chatgpt.efforts.find((effort) => effort.label === "XHigh");
  assert.equal(extraHigh.minTier, "Pro");

  assert.deepEqual(
    Array.from(adapters.PROVIDERS.Claude.models.map((model) => model.label)),
    ["Sonnet 5.6", "Haiku 5.5", "Opus 5.6", "Fable 5.2", "Sonnet 5.5", "Opus 5.5", "Fable 5.1", "Opus 5", "Fable 5", "Opus 4.8", "Sonnet 5", "Opus 4.7", "Opus 4.6", "Opus 3"]
  );
  assert.equal(adapters.PROVIDERS.Claude.defaultModel.label, "Sonnet 5.6");
  assert.equal(adapters.PROVIDERS.Claude.models[0].thinkingRequired, true);
  assert.deepEqual(Array.from(adapters.PROVIDERS.Claude.models[0].efforts), ["Low", "Medium", "High", "Extra High", "Max"]);

  assert.deepEqual(
    Array.from(adapters.PROVIDERS.Gemini.models.map((model) => model.label)),
    ["Auto", "Helium", "Neon", "Carbon"]
  );
  assert.deepEqual(Array.from(adapters.PROVIDERS.Gemini.tiers), ["Free", "AI Plus", "AI Pro", "AI Ultra"]);

  // Grok: mode picker, no exposed model version.
  assert.equal(adapters.PROVIDERS.Grok.selectorKind, "mode");
  assert.deepEqual(
    Array.from(adapters.PROVIDERS.Grok.modes.map((mode) => typeof mode === "string" ? mode : mode.label)),
    ["Fast", "Auto", "Expert", "Heavy"]
  );
  assert.equal(adapters.PROVIDERS.Grok.defaultModel.label, "Grok");
  assert.deepEqual(Array.from(adapters.PROVIDERS.Grok.toggles), []);

  // DeepSeek: no invented V4 model names.
  assert.deepEqual(Array.from(adapters.PROVIDERS.DeepSeek.models.map((model) => model.label)), ["DeepSeek"]);
  assert.deepEqual(Array.from(adapters.PROVIDERS.DeepSeek.modes), ["Instant", "Expert", "Vision"]);
  assert.deepEqual(Array.from(adapters.PROVIDERS.DeepSeek.toggles), ["DeepThink", "Search"]);

  assert.deepEqual(
    Array.from(adapters.PROVIDERS.Perplexity.models.map((model) => model.label)),
    ["Best", "GPT-6.2 Sol", "GPT-6.3 Astra", "Gemini Helium", "Gemini 4 Neon", "Claude Sonnet 5.6",
      "Claude Sonnet 5.5", "Claude Opus 5.6", "Claude Opus 5.5", "Claude Fable 5.2", "Kimi K3", "GLM 5.3",
      "Grok 4.7", "Nemotron 3.5 Super VL"]
  );
  assert.deepEqual(
    Array.from(adapters.PROVIDERS.Perplexity.modes, (mode) => typeof mode === "string" ? mode : mode.label),
    ["Search", "Deep Research", "Model council", "Learn Mode"]
  );

  assert.deepEqual(Array.from(adapters.PROVIDERS.Qwen.models, (m) => m.label).slice(0, 4),
    ["Qwen3.7-Plus", "Qwen3.8-Max", "Qwen3.8-Omni-Flash", "Qwen3.7-Max"]);
  assert.ok(adapters.PROVIDERS.Qwen.models.some((model) => model.label === "Qwen3-VL-235B-A22B"));
  assert.deepEqual(Array.from(adapters.PROVIDERS.Qwen.effortLabels), ["Auto", "Thinking", "Fast"]);

  assert.deepEqual(Array.from(adapters.PROVIDERS.Kimi.models, (m) => m.label), ["K3.1 Pro", "K3.2 Flash", "Instant", "K3", "K2.8 Preview"]);
  assert.deepEqual(Array.from(adapters.PROVIDERS.Kimi.effortLabels), ["Standard", "High", "Max"]);
  assert.deepEqual(Array.from(adapters.PROVIDERS.Kimi.toggles), []);
  assert.deepEqual(Array.from(adapters.PROVIDERS.Kimi.tiers), ["Free", "Go", "Plus", "Pro", "Max", "Ultra", "Adagio", "Andante", "Moderato", "Allegretto", "Allegro", "Vivace"]);
  assert.deepEqual(Array.from(adapters.PROVIDERS.Grok.tiers), ["Free", "SuperGrok Lite", "SuperGrok", "SuperGrok Heavy"]);
  assert.equal(Object.keys(adapters.PROVIDERS).filter((name) => name !== "AI").length, 14);
});

test("capability cache is release-scoped and sanitized", () => {
  const snapshot = {
    schemaVersion: adapters.CAPABILITY_SCHEMA_VERSION,
    extensionVersion: "1.7.1",
    provider: "Claude",
    scanned: true,
    nativeControl: true,
    modelsVerified: false,
    effortsVerified: true,
    togglesVerified: true,
    primaryOptionsVerified: false,
    optionsVerified: false,
    modelSelector: true,
    effortSelector: true,
    models: ["Opus 4", "Opus 4.8", "Sonnet 5"],
    efforts: ["High", "Invented"],
    toggles: ["Extended", "Invented"],
    toggleStates: { Extended: true, Invented: true },
    modelBadges: { "Opus 4.8": ["Max", "Bogus"] },
    voiceAvailable: true
  };
  assert.equal(adapters.sanitizeCapabilitySnapshot("Claude", { ...snapshot, schemaVersion: 3 }, "1.7.1"), null);
  assert.equal(adapters.sanitizeCapabilitySnapshot("Claude", snapshot, "1.5.0"), null);
  assert.equal(adapters.sanitizeCapabilitySnapshot("Gemini", snapshot, "1.7.1"), null, "provider mismatch invalidates");
  const accepted = adapters.sanitizeCapabilitySnapshot("Claude", snapshot, "1.7.1");
  assert.deepEqual(Array.from(accepted.models), ["Opus 4.8", "Sonnet 5"]);
  assert.deepEqual(Array.from(accepted.efforts), ["High"]);
  assert.deepEqual(Array.from(accepted.toggles), ["Extended"]);
  assert.deepEqual({ ...accepted.toggleStates }, { Extended: true });
  assert.deepEqual(JSON.parse(JSON.stringify(accepted.modelBadges)), { "Opus 4.8": ["Max"] });
  assert.equal(accepted.selectorKind, "model");
  assert.equal(accepted.modelsVerified, false);
  assert.equal(accepted.effortsVerified, true);
  assert.equal(accepted.optionsVerified, false, "effort verification cannot certify the model list");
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


test("Kimi translated Swarm labels still select the native Cluster row", () => {
  assert.ok(adapters.modelOptionScore("K3 Swarm", "Kimi K3 Cluster Parallel agents") > 0);
  assert.ok(adapters.modelOptionScore("K3 Cluster", "K3 Swarm") > 0);
  assert.equal(adapters.modelOptionScore("K3 Swarm", "K3.1 Cluster"), 0);
});
