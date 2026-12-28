const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(require.resolve("../skin.js"), "utf8");
const adapterSource = fs.readFileSync(require.resolve("../provider-adapters.js"), "utf8");
function functionSource(name) {
  const start = source.indexOf(`  function ${name}(`);
  assert.ok(start >= 0, `Missing production function ${name}`);
  const end = source.indexOf("\n  function ", start + 1);
  return source.slice(start, end < 0 ? undefined : end);
}

function harness() {
  const modelLabel = { textContent: "Haiku 5.5" };
  const effortLabel = { textContent: "" };
  const button = (label) => ({
    dataset: {}, disabled: false, attributes: {},
    querySelector: () => label,
    setAttribute(name, value) { this.attributes[name] = value; },
    removeAttribute(name) { delete this.attributes[name]; }
  });
  const modelButton = button(modelLabel);
  const effortButton = button(effortLabel);
  const context = vm.createContext({});
  vm.runInContext(adapterSource, context);
  const adapters = context.ShikiProviderAdapters;
  Object.assign(context, {
    ADAPTERS: { ...adapters, sanitizeCapabilitySnapshot: (_provider, value) => value },
    PROVIDER_CONFIG: adapters.PROVIDERS,
    EXTENSION_VERSION: "1.7.2",
    currentProvider: "Claude", lastModelLabel: "Haiku 5.5", currentEffortLabel: "", observedEffort: null, waitingForStreamEnd: false,
    toggleStates: new Map(), detectedCapabilities: {}, lastAppliedToggleStateAt: 0,
    pendingToggles: new Map(), settingSequence: 0, chatSettingPending: null,
    modelButton, effortButton, voiceButton: null, openMenuTrigger: null,
    capabilitiesFor: () => context.detectedCapabilities[context.currentProvider],
    usingDetectedCapabilities: () => !!context.detectedCapabilities[context.currentProvider],
    currentPlanMode: () => "Auto", fallbackTier: () => "Max",
    effortsForTier: (entry) => (entry?.efforts || []).map((value) => typeof value === "string" ? value : value.label),
    findModelEntry: (provider, label) => adapters.PROVIDERS[provider]?.models.find((entry) => entry.label === label) || { label, efforts: [] },
    modesForMenu: () => [], syncNativeFeatures() {},
    t: (key) => key === "reasoning" ? "Reasoning" : key,
    syncModelAvailability() {}, syncSurfaceControl() {},
    documentContent: null, lastRichMode: null, lastImageControl: "composer",
    normalizeImageControl: () => "composer", applyImageControl() {},
    pendingSwitchId: "", activeConversationId: "current",
    selectConversation() {}, reflectGenerating() {}, applyStartupState() {}
  });
  for (const name of ["normLabel", "mergeOptions", "currentModelLabel", "currentModelEntry", "effortsFor", "selectableLevelsFor", "effortItemsFor", "defaultEffortFor", "resetToggleStates", "togglesFor", "syncEffortControl", "updateSelector", "applyHostState", "applyDetectedCapabilities"]) {
    vm.runInContext(functionSource(name), context);
  }
  return { context, modelLabel, effortLabel, effortButton };
}

const capability = (model, efforts) => ({ effortModel: model, efforts, effortsVerified: true, modes: [], modesVerified: true, toggles: [], togglesVerified: true });

test("DeepSeek keeps mixed switch states across clicks and reconciles each fresh reading independently", () => {
  for (const deepThink of [true, false]) {
    const { context: ctx, effortButton } = harness();
    const messages = [];
    let menu;
    ctx.flash = () => {};
    ctx.menuOptionSpecs = (values) => values;
    ctx.notifyHost = (type, payload) => messages.push({ type, ...payload });
    ctx.openMenu = (_side, _sections, checked, select) => { menu = { checked, select }; };
    vm.runInContext(source.slice(source.indexOf("  function handleAction("), source.indexOf('  document.addEventListener("click"')), ctx);
    const open = () => ctx.handleAction({ dataset: { action: "select-effort" } }, { stopPropagation() {} });
    const apply = (updatedAt, toggleStates) => ctx.applyHostState({
      provider: "DeepSeek", model: { label: "DeepSeek" },
      capabilities: { ...capability("DeepSeek", []), updatedAt, toggles: ["DeepThink", "Search"], toggleStates }
    });
    const initial = { DeepThink: deepThink, Search: !deepThink };
    apply(100, initial);
    open();
    assert.equal(menu.checked("DeepThink"), deepThink);
    assert.equal(menu.checked("Search"), !deepThink);
    assert.match(effortButton.attributes["aria-label"], deepThink ? /DeepThink on · Search off/ : /DeepThink off · Search on/);
    menu.select("Search");
    assert.deepEqual({ ...messages[0].toggle }, { name: "Search", on: deepThink });
    apply(100, initial);
    open();
    assert.equal(menu.checked("Search"), deepThink, "A repeated snapshot cannot undo the click");
    menu.select("DeepThink");
    assert.deepEqual({ ...messages[1].toggle }, { name: "DeepThink", on: !deepThink });
    apply(101, { Search: !deepThink });
    open();
    assert.equal(menu.checked("DeepThink"), !deepThink);
    assert.equal(menu.checked("Search"), !deepThink, "A fresh scan reconciles the named switch");
    ctx.applyDetectedCapabilities({ DeepSeek: { ...capability("DeepSeek", []), toggles: ["DeepThink", "Search"],
      updatedAt: 102, toggleStates: { Search: deepThink } } });
    open();
    assert.equal(menu.checked("Search"), !deepThink, "A shared cache from another tab cannot flip this chat's switch");
    ctx.applyHostState({ provider: "Claude", model: { label: "Haiku 5.5" } });
    assert.equal(ctx.toggleStates.has("Search"), false, "The next provider starts with its own switches");
  }
});

test("a later partial menu scan cannot replace observed Extra High with the model's Medium default", () => {
  const ui = harness();
  ui.context.applyHostState({
    model: { label: "Opus 5.5" }, effort: { label: "Extra High" },
    capabilities: capability("Opus 5.5", ["Low", "Medium", "High", "Extra High", "Max"])
  });
  assert.equal(ui.effortLabel.textContent, "Extra High");
  ui.context.applyDetectedCapabilities({ Claude: capability("Opus 5.5", ["Low", "Medium", "High", "Max"]) });
  assert.equal(ui.effortLabel.textContent, "Extra High");
  assert.equal(ui.effortButton.attributes["aria-label"], "Reasoning: Extra High");
  assert.ok(ui.context.effortsFor(ui.context.currentModelEntry()).includes("Extra High"), "The observed active level remains in the menu");
  ui.context.applyHostState({ model: { label: "Opus 5.5" }, capabilities: capability("Opus 5.5", []) });
  assert.equal(ui.effortLabel.textContent, "Extra High");
  assert.equal(ui.effortButton.disabled, false);
});

test("an observed abbreviated native effort is accepted even when absent from discovered options", () => {
  const ui = harness();
  ui.context.applyHostState({
    model: { label: "Opus 5.5" }, effort: { label: "Extra" },
    capabilities: capability("Opus 5.5", ["Low", "Medium", "High", "Max"])
  });
  assert.equal(ui.effortLabel.textContent, "Extra High");
  assert.equal(ui.effortButton.dataset.effortLevel, "extrahigh");
  ui.context.applyHostState({ model: { label: "Opus 5.5" }, effort: { label: "High" } });
  assert.equal(ui.effortLabel.textContent, "High", "A new direct host reading replaces the previous one");
});

test("a different model or provider cannot inherit the previous observed effort", () => {
  const ui = harness();
  ui.context.applyHostState({ model: { label: "Opus 5.5" }, effort: { label: "Extra High" }, capabilities: capability("Opus 5.5", ["Medium"]) });
  ui.context.applyHostState({ model: { label: "Sonnet 5.5" }, capabilities: capability("Sonnet 5.5", ["Low", "Medium"]) });
  assert.equal(ui.effortLabel.textContent, "Medium");
  assert.equal(ui.context.observedEffort, null);
  assert.equal(ui.context.effortsFor(ui.context.currentModelEntry()).includes("Extra High"), false);
  ui.context.applyHostState({ model: { label: "Sonnet 5.5" }, effort: { label: "Extra High" } });
  ui.context.currentProvider = "Poe";
  assert.equal(ui.context.effortsFor({ label: "Sonnet 5.5", efforts: [] }).includes("Extra High"), false);
});

test("a delayed older cache cannot replace a newer host snapshot or reintroduce removed choices", () => {
  const ui = harness();
  ui.context.ADAPTERS = ui.context.ShikiProviderAdapters;
  const snapshot = (updatedAt, models, efforts, extra = {}) => ({
    ...capability("Opus 5.5", efforts), provider: "Claude",
    schemaVersion: ui.context.ADAPTERS.CAPABILITY_SCHEMA_VERSION,
    extensionVersion: "1.7.2", updatedAt, models, ...extra
  });
  ui.context.applyHostState({ model: { label: "Opus 5.5" }, effort: { label: "Extra High" }, capabilities: snapshot(200, ["Opus 5.5"], ["Extra High"]) });
  ui.context.applyDetectedCapabilities({ Claude: snapshot(100, ["Haiku 5.5", "Sonnet 5.5"], ["Medium"]) });
  assert.deepEqual(Array.from(ui.context.detectedCapabilities.Claude.models), ["Opus 5.5"]);
  assert.equal(ui.context.detectedCapabilities.Claude.updatedAt, 200);
  assert.equal(ui.effortLabel.textContent, "Extra High");
  ui.context.applyDetectedCapabilities({});
  assert.equal(ui.context.detectedCapabilities.Claude.updatedAt, 200, "A partial cache map cannot erase live provider state");
  ui.context.applyDetectedCapabilities({ Claude: snapshot(300, ["Haiku 5.5"], ["Medium"]) });
  assert.deepEqual(Array.from(ui.context.detectedCapabilities.Claude.models), ["Haiku 5.5"], "A newer snapshot replaces the complete option list");
  assert.deepEqual(Array.from(ui.context.detectedCapabilities.Claude.efforts), ["Medium"]);
  for (const extra of [{ schemaVersion: -1 }, { extensionVersion: "old-release" }, { provider: "Poe" }, { updatedAt: undefined }]) {
    ui.context.applyDetectedCapabilities({ Claude: snapshot(400, ["Sonnet 5.5"], ["High"], extra) });
    assert.equal(ui.context.detectedCapabilities.Claude.updatedAt, 300, "Validation and freshness still reject an incompatible cache");
  }
  ui.context.applyDetectedCapabilities({ Poe: snapshot(150, ["Assistant"], [], { provider: "Poe", effortModel: "Assistant" }) });
  assert.equal(ui.context.detectedCapabilities.Poe.updatedAt, 150, "Freshness is compared within each provider");
  assert.equal(ui.context.detectedCapabilities.Claude.updatedAt, 300, "Updating another provider preserves the live Claude snapshot");
});

test("ChatGPT switch previews retain the authoritative value and ignore late replies", () => {
  const { context: ctx, effortButton } = harness();
  const listeners = {}, notices = [], requests = [];
  let timer;
  Object.assign(ctx, {
    currentProvider: "ChatGPT", lastModelLabel: "GPT-6.3 Pro",
    pendingModelSelection: "", chatSettingTimer: 0, settingSequence: 0, openMenuEl: null,
    HOST_SOURCE: "shiki-host", hostOrigin: "", rejectedSelections: new Set(),
    selectionFailureKey: (control, label) => control + label,
    document: { querySelector: () => null },
    window: {
      parent: {}, addEventListener: (type, fn) => { listeners[type] = fn; },
      setTimeout: fn => { timer = fn; return 1; }, clearTimeout: () => { timer = null; }
    },
    showToast: value => notices.push(value),
    notifyHost: (type, value) => requests.push({ type, ...value })
  });
  for (const fn of ["setChatSettingPending", "selectChatSetting"]) vm.runInContext(functionSource(fn), ctx);
  vm.runInContext(source.slice(source.indexOf('  window.addEventListener("message",'), source.indexOf('  window.addEventListener("load",')), ctx);
  const deliver = (requestId, ok, on) => listeners.message({
    source: ctx.window.parent, origin: "https://chatgpt.com",
    data: { source: ctx.HOST_SOURCE, type: "selection-result", control: "effort", requestId,
      label: "Persistent mode", ok, on, reason: ok ? "" : "setting-unconfirmed" }
  });
  const setting = { name: "Persistent mode", on: true };
  ctx.applyHostState({ model: { label: "GPT-6.3 Pro" }, effort: { label: "Medium" }, capabilities: {
    ...capability("GPT-6.3 Pro", ["Medium", "Ultra"]), updatedAt: 100, toggles: [setting.name],
    toggleStates: { [setting.name]: false }
  } });
  ctx.selectChatSetting(setting.name, setting);
  ctx.selectChatSetting(setting.name, setting);
  assert.equal(requests.length, 1, "no duplicate presses");
  assert.equal(ctx.toggleStates.get(setting.name), false);
  assert.equal(effortButton.dataset.persistent, "true");
  assert.equal(effortButton.attributes["aria-busy"], "true");
  deliver(1, false);
  assert.equal(effortButton.dataset.persistent, "false");
  assert.equal(effortButton.attributes["aria-busy"], "false");
  assert.equal(notices.at(-1), "toggleSwitchUnconfirmed");
  ctx.selectChatSetting(setting.name, setting);
  const expired = timer;
  expired();
  assert.equal(requests.at(-1).type, "discover-capabilities");
  assert.equal(effortButton.dataset.persistent, "false");
  ctx.selectChatSetting(setting.name, setting);
  deliver(2, false);
  assert.equal(effortButton.dataset.persistent, "true");
  assert.equal(effortButton.attributes["aria-busy"], "true");
  deliver(3, true, true);
  assert.equal(ctx.toggleStates.get(setting.name), true);
  assert.equal(effortButton.attributes["aria-busy"], "false");
  assert.equal(timer, null);
});
