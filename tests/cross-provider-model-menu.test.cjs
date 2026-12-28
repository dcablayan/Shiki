const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const vm = require("node:vm");

const skinSource = fs.readFileSync(require.resolve("../skin.js"), "utf8");
const contentSource = fs.readFileSync(require.resolve("../content.js"), "utf8");
const adapterSource = fs.readFileSync(require.resolve("../provider-adapters.js"), "utf8");

function section(source, from, to) {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start);
  assert.ok(start >= 0 && end > start, `Production section exists: ${from}`);
  return source.slice(start, end);
}

function skin(provider, labels, active, modes = []) {
  const context = vm.createContext({});
  vm.runInContext(adapterSource, context);
  const adapters = context.ShikiProviderAdapters;
  const config = adapters.PROVIDERS[provider];
  const messages = [];
  let menu;
  const capabilities = {
    scanned: true, nativeControl: true, modelSelector: true, selectorKind: config.selectorKind,
    models: labels, modelsVerified: true, modes, modesVerified: true, activeMode: active
  };
  Object.assign(context, {
    ADAPTERS: adapters, PROVIDER_CONFIG: adapters.PROVIDERS, currentProvider: provider,
    modelButton: { disabled: false }, pendingModelSelection: "", currentEffortLabel: active,
    capabilitiesFor: () => capabilities, usingDetectedCapabilities: () => true,
    currentPlanMode: () => "Auto", currentModelLabel: () => active,
    modelsForProvider: () => config.models, modesForMenu: () => modes,
    normLabel: (value) => String(value).trim().toLowerCase(), rejectedSelections: new Set(),
    t: (key) => key, flash() {}, syncEffortControl() {},
    setModelSelectionPending: (label) => { context.pendingModelSelection = label; },
    notifyHost: (type, payload) => messages.push({ type, ...payload }),
    openMenu: (_align, sections, checked, select) => { menu = { sections, checked, select }; }
  });
  vm.runInContext(section(skinSource, "  function mergeOptions(", "  // Efforts are authored"), context);
  vm.runInContext(section(skinSource, "  function handleAction(", '  document.addEventListener("click"'), context);
  context.handleAction({ dataset: { action: "select-model" } }, { stopPropagation() {} });
  return { context, menu, messages, labels: (items) => Array.from(items, (item) => typeof item === "string" ? item : item.label) };
}

function nativeHost(provider, labels, initial, { reject = false, unobservable = false } = {}) {
  const context = vm.createContext({});
  vm.runInContext(adapterSource, context);
  const adapters = context.ShikiProviderAdapters;
  const config = adapters.PROVIDERS[provider];
  let opened = false;
  let current = initial;
  let now = 0;
  const clicks = [];
  const messages = [];
  const makeRow = (label, disabled = false) => ({
    textContent: label, innerText: label, children: [], disabled,
    getAttribute: (name) => name === "role" ? "option" : name === "aria-disabled" ? String(disabled) : null,
    querySelector: () => null, matches: () => false,
    click() { clicks.push(label); if (!reject) current = label; }
  });
  const rows = labels.map((label) => makeRow(label));
  // A disabled duplicate cannot win even when it precedes the usable leaf.
  const disabled = labels.map((label) => makeRow(label, true));
  const trigger = { click() { opened = true; }, getAttribute: (name) => name === "aria-expanded" ? String(opened) : null };
  Object.assign(context, {
    ADAPTERS: adapters, provider: () => ({ ...config, name: provider }),
    location: { hostname: config.hosts[0] }, Date: { now: () => now },
    document: { getElementById: () => null, querySelectorAll: () => opened ? [...disabled, ...rows] : [], hidden: false },
    surfaceOptionText: (value) => String(value || "").replace(/\s+/g, " ").trim(),
    cleanText: (value) => String(value || "").replace(/\s+/g, " ").trim(),
    normOption: (value) => String(value || "").toLowerCase().replace(/[^a-z0-9.]/g, ""),
    isElementVisible: () => true, isMenuSurfaceElement: () => true,
    window: { setTimeout(callback, delay) { now += delay; callback(); } },
    waitForDom: async (delay) => { now += delay; }, menuOptions: () => opened ? [...disabled, ...rows] : [],
    visibleModelTrigger: () => trigger, menuScrollContainers: () => [],
    extractModel: () => unobservable ? null : { label: current },
    modelSwitchInProgress: false, capabilityScanPromise: null, MODEL_SWITCH_TIMEOUT_MS: 10000,
    cacheStats: { invalidations: 0 }, lastCapabilityScan: 1,
    concealNativeControls() {}, revealNativeControls() {}, hoverOpen() {},
    closeCapabilitySurface: async () => { opened = false; },
    pressEl: (row) => row.click(), postState() {}, discoverCapabilities: async () => {},
    notifySkin: (type, payload) => messages.push({ type, ...payload })
  });
  vm.runInContext(section(contentSource, "  function isNativeModelRow(", "  function baseCapabilities()"), context);
  vm.runInContext(section(contentSource, "  function modelSubmenuTrigger()", "  function switchEffort("), context);
  return { context, clicks, messages, current: () => current };
}

// Synthetic native fixtures test the shared controller/selection contract;
// they do not establish that a signed-in provider exposes these exact choices.
const modelCases = [
  { provider: "ChatGPT", active: "GPT-6", target: "GPT-5.5", labels: ["GPT-6", "GPT-5.6 Sol", "GPT-5.5", "GPT-5.4"], older: ["GPT-5.5", "GPT-5.4"] },
  { provider: "Claude", active: "Opus 5.5", target: "Opus 4.8", labels: ["Opus 5.5", "Sonnet 5.5", "Opus 4.8"], older: ["Opus 4.8"] },
  { provider: "Gemini", active: "Gemini 4 Pro", target: "Gemini 3.1 Pro", labels: ["Gemini 4 Pro", "Gemini 3.1 Pro", "Gemini 3.5 Flash", "Gemini 4 Argon"], older: ["Gemini 3.1 Pro"] },
  { provider: "Perplexity", active: "Claude Opus 5.5", target: "Claude Opus 5", labels: ["Best", "Claude Opus 5.5", "Claude Opus 5", "Gemini 4 Pro", "Gemini 3.1 Pro"], older: ["Claude Opus 5", "Gemini 3.1 Pro"] },
  { provider: "Qwen", active: "Qwen3.7-Plus", target: "Qwen3.6-Plus", labels: ["Qwen3.7-Plus", "Qwen3.6-Plus", "Qwen3.7-Max", "Qwen3.6-Max-Preview"], older: ["Qwen3.6-Plus"] },
  { provider: "Kimi", active: "K3", target: "K2.6", labels: ["K3", "K3 Swarm", "K2.6"], older: ["K2.6"] }
];

for (const example of modelCases) {
  test(`${example.provider}: an older choice preserves its exact identity through the skin and native switch`, async () => {
    const ui = skin(example.provider, example.labels, example.active);
    assert.deepEqual(ui.labels(ui.menu.sections[1].items), example.older);
    assert.equal(ui.menu.sections[1].collapsed, true);
    assert.equal(ui.menu.checked(example.active), true);
    ui.menu.select(example.target);
    ui.menu.select(example.target);
    assert.equal(ui.messages.length, 1, "A repeated activation cannot dispatch duplicate model switches");
    assert.equal(ui.messages[0].type, "select-model");
    assert.equal(ui.messages[0].label, example.target);
    assert.equal(ui.context.currentModelLabel(), example.active, "The skin waits for the native result before changing its label");
    const host = nativeHost(example.provider, example.labels, example.active);
    await host.context.switchModel(ui.messages[0].label, 0);
    assert.deepEqual(host.clicks, [example.target]);
    assert.equal(host.current(), example.target);
    assert.deepEqual(host.messages.map(({ type, label, ok }) => ({ type, label, ok })), [
      { type: "selection-pending", label: example.target, ok: undefined },
      { type: "selection-result", label: example.target, ok: true }
    ]);
    const reopened = skin(example.provider, example.labels, example.target);
    assert.ok(reopened.labels(reopened.menu.sections[0].items).includes(example.target), "An active older choice moves into the visible main group");
    assert.equal(reopened.labels(reopened.menu.sections[1].items).includes(example.target), false);
    reopened.menu.select(example.target);
    assert.deepEqual(reopened.messages, [], "Selecting the already active historical model is a no-op");
    reopened.menu.select(example.active);
    await host.context.switchModel(reopened.messages[0].label, 0);
    assert.deepEqual(host.clicks, [example.target, example.active], "Switching back targets the current generation, not its historical sibling");
    assert.equal(host.current(), example.active);
    assert.equal(host.messages.at(-1).ok, true);
  });
}

test("model selection rejects an unapplied or unobservable native result across every model provider", async () => {
  for (const example of modelCases) {
    for (const options of [{ reject: true }, { unobservable: true }]) {
      const host = nativeHost(example.provider, example.labels, example.active, options);
      await host.context.switchModel(example.target, 0);
      assert.deepEqual(host.clicks, [example.target]);
      assert.equal(host.messages.at(-1).ok, false, `${example.provider} cannot trust a click without an observed selection`);
      assert.equal(host.messages.at(-1).reason, "selection-rejected");
    }
  }
});

test("mode providers never group operating modes as older models or send model selections", () => {
  const examples = [
    ["Grok", "Auto", "Fast", ["Fast", "Auto", "Expert", "Heavy"]],
    ["DeepSeek", "Instant", "Expert", ["Instant", "Expert", "Vision"]],
    ["Copilot", "Smart", "Quick response", ["Quick response", "Smart", "Think Deeper"]],
    ["Vibe", "Fast", "Think", ["Fast", "Think"]]
  ];
  for (const [provider, active, target, modes] of examples) {
    const ui = skin(provider, [], active, modes);
    assert.deepEqual(ui.labels(ui.menu.sections), modes);
    assert.equal(ui.menu.checked(active), true);
    ui.menu.select(active);
    assert.deepEqual(ui.messages, []);
    ui.menu.select(target);
    assert.deepEqual(ui.messages, [{ type: "select-effort", picked: target, label: target, effortLevel: target.toLowerCase(), toggle: null }]);
    let reopened;
    ui.context.openMenu = (_side, _items, checked) => { reopened = checked; };
    ui.context.handleAction({ dataset: { action: "select-model" } }, { stopPropagation() {} });
    assert.equal(reopened(target), true, "Before another full scan, the checked mode must match the toolbar");
    assert.equal(reopened(active), false);
  }
});

test("a ChatGPT plan never advertises a limited model without local picker evidence", () => {
  const { context } = skin("ChatGPT", ["GPT-6.3 Pro"], "GPT-6.3 Pro");
  const config = context.ADAPTERS.PROVIDERS.ChatGPT;
  context.currentTier = () => "Pro";
  context.modelsForTier = () => config.models;
  for (const plan of ["Auto", ...config.tiers]) {
    context.currentPlanMode = () => plan;
    context.usingDetectedCapabilities = () => plan === "Auto";
    const snapshot = context.capabilitiesFor();
    snapshot.modelsVerified = false;
    assert.equal(context.modelLabelsForMenu().some((label) => /Ada/i.test(label)), false, plan);
    context.currentModelLabel = () => "GPT Ada";
    assert.equal(context.modelLabelsForMenu().some((label) => /Ada/i.test(label)), false, "stale active label on " + plan);
    snapshot.models.push("GPT Ada");
    assert.equal(context.modelLabelsForMenu().filter((label) => label === "GPT Ada").length, 1, plan);
    snapshot.models.pop();
    context.currentModelLabel = () => "GPT-6.3 Pro";
  }
});

test("surface-specific fallbacks never replace a current native choice", () => {
  for (const [provider, surface, active, included, excluded] of [
    ["ChatGPT", "Chat", "GPT-6", "GPT-6.2", "GPT-6.3 Astra"],
    ["ChatGPT", "Work", "GPT-6.2 Sol", "GPT-6.3 Astra", "GPT-6.2"],
    ["Kimi", "Kimi Work", "K3.2 Flash", "K3.1 Pro", "Instant"]
  ]) {
    const { context } = skin(provider, [active], active);
    const snapshot = context.capabilitiesFor();
    Object.assign(snapshot, { modelsVerified: false, activeSurface: surface });
    const fallback = Array.from(context.modelLabelsForMenu());
    assert.ok(fallback.includes(included));
    assert.equal(fallback.includes(excluded), false);
    snapshot.models.push(excluded);
    assert.ok(context.modelLabelsForMenu().includes(excluded), "verified exceptions win over the catalog");
    snapshot.modelsVerified = true;
    assert.deepEqual(Array.from(context.modelLabelsForMenu()), [active, excluded]);
  }
});

test("bot, style, assistant, and unclassified model families are not declared obsolete by version-like names", async () => {
  const examples = [
    ["Poe", ["Assistant", "Claude-Opus-5", "Claude-Opus-5.5"], "Assistant", "Claude-Opus-5"],
    ["Character.AI", ["PipSqueak 3", "PipSqueak 2", "Rawr"], "PipSqueak 3", "PipSqueak 2"],
    ["Meta AI", ["Muse Spark", "Muse Spark 2"], "Muse Spark", "Muse Spark 2"],
    ["Pi", ["Pi"], "Pi", "Pi"]
  ];
  for (const [provider, labels, active, target] of examples) {
    const ui = skin(provider, labels, active);
    assert.deepEqual(ui.labels(ui.menu.sections[0].items), labels);
    assert.deepEqual(ui.labels(ui.menu.sections[1].items), []);
    ui.menu.select(target);
    if (target === active) {
      assert.deepEqual(ui.messages, [], "A single assistant remains a no-op selection");
      continue;
    }
    assert.equal(ui.messages[0].label, target);
    const host = nativeHost(provider, labels, active);
    await host.context.switchModel(target, 0);
    assert.deepEqual(host.clicks, [target]);
    assert.equal(host.messages.at(-1).ok, true, `${provider} keeps its existing selector semantics`);
  }
});
