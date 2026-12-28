const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(require.resolve("../skin.js"), "utf8");
function functionSource(name) {
  const start = source.indexOf(`  function ${name}(`);
  assert.ok(start >= 0, `Missing production function ${name}`);
  const end = source.indexOf("\n  function ", start + 1);
  return source.slice(start, end < 0 ? undefined : end);
}

// Exercise production lifecycle and action handlers with a deterministic clock.
// Real-browser verification separately checks the splash and native picker DOM.
function harness({ embedded = true, hidden = false, focused = true } = {}) {
  let now = 0;
  let timerId = 0;
  const timers = new Map();
  const listeners = {};
  const toasts = [];
  const hostMessages = [];
  const focusCalls = [];
  const menus = [];
  const label = { textContent: "Haiku 5.5" };
  const flag = { hidden: true };
  const workspace = { inert: true, attributes: { "aria-busy": "true" }, setAttribute(name, value) { this.attributes[name] = value; } };
  const startupScreen = { hidden: false };
  const modelButton = {
    dataset: { action: "select-model" }, disabled: false, attributes: {}, title: "",
    querySelector: (selector) => selector === ".control-label" ? label : flag,
    setAttribute(name, value) { this.attributes[name] = value; }
  };
  const toast = { classList: { remove() {} } };
  const window = {
    clearTimeout: (id) => timers.delete(id),
    setTimeout: (callback, delay) => { const id = ++timerId; timers.set(id, { at: now + delay, callback }); return id; },
    addEventListener: (name, callback) => { listeners[name] = callback; }
  };
  window.parent = embedded ? {} : window;
  const context = vm.createContext({
    window,
    document: { hidden, hasFocus: () => focused, querySelector: () => toast },
    startupScreen, workspace, modelButton, requestAnimationFrame: (fn) => fn(), priorityImageChosen: false,
    promptLine: { focus: (options) => focusCalls.push({ ...options }) },
    startupComplete: false, waitingForStreamEnd: false, startupTimer: 0, pendingModelSelection: "", modelSelectionTimer: 0,
    showToast: (message) => toasts.push(message),
    t: (key, args) => [key, ...(args || [])].join(":"),
    currentProvider: "Claude", PROVIDER_CONFIG: { Claude: {} }, ADAPTERS: null,
    matchModelEntry: () => null, currentPlanMode: () => "Auto", currentTier: () => "Free",
    capabilitiesFor: () => ({ modelSelector: true }), usingDetectedCapabilities: () => true,
    isModelAvailable: () => true, flash() {},
    normLabel: (value) => String(value).toLowerCase(),
    modelLabelsForMenu: () => ["Haiku 5.5", "Opus 5.5"], menuOptionSpecs: (values) => values,
    openMenu: (_side, _options, _selected, choose) => menus.push(choose),
    notifyHost: (type, payload) => hostMessages.push({ type, ...payload }),
    HOST_SOURCE: "shiki-host", hostOrigin: "", rejectedSelections: new Set(),
    selectionFailureKey: (control, value) => `${control}:${value}`,
    loadStored() {}, loadImageControlPreference() {}, loadTierPreference() {}, renderConversations() {},
    conversations: [], activeConversationId: "current", currentModelEntry: () => ({}),
    defaultEffortFor: () => "", resetToggleStates() {}, syncEffortControl() {}, openMenuTrigger: null, lastAppliedToggleStateAt: 0,
    setupOverscrollHistoryLoader() {}, setupConversationListLoader() {}
  });
  for (const name of ["finishStartup", "applyStartupState", "setModelSelectionPending", "currentModelLabel", "syncModelAvailability"]) {
    vm.runInContext(functionSource(name), context);
  }
  const actionStart = source.indexOf("  function handleAction(");
  const actionEnd = source.indexOf('  document.addEventListener("click"', actionStart);
  vm.runInContext(source.slice(actionStart, actionEnd), context);
  const messageStart = source.indexOf('  window.addEventListener("message",');
  const loadStart = source.indexOf('  window.addEventListener("load",', messageStart);
  const loadEnd = source.indexOf("\n  try {", loadStart);
  assert.ok(messageStart >= 0 && loadStart > messageStart && loadEnd > loadStart);
  vm.runInContext(source.slice(messageStart, loadEnd), context);
  const advance = (duration) => {
    const target = now + duration;
    while (true) {
      const due = [...timers].filter(([, value]) => value.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      now = due[1].at;
      timers.delete(due[0]);
      due[1].callback();
    }
    now = target;
  };
  const receive = (message) => listeners.message({ source: window.parent, origin: "https://claude.ai", data: { source: "shiki-host", ...message } });
  const openModelMenu = () => context.handleAction(modelButton, { stopPropagation() {} });
  return { context, workspace, startupScreen, modelButton, label, toasts, hostMessages, focusCalls, menus, timers, advance, receive, openModelMenu, load: listeners.load };
}

test("an active opening reply is readable while picker controls wait for discovery", () => {
  const ui = harness();
  ui.load();
  ui.context.applyStartupState({ status: "streaming" });
  assert.equal(ui.startupScreen.hidden, true);
  assert.equal(ui.workspace.inert, false);
  assert.equal(ui.modelButton.disabled, true);
  assert.equal(ui.modelButton.attributes["aria-busy"], "true");
  ui.context.applyStartupState({ status: "ready" });
  assert.equal(ui.modelButton.disabled, false);
  assert.equal(ui.modelButton.attributes["aria-busy"], "false");
  assert.equal(ui.focusCalls.length, 1);
});

test("waiting and scanning keep the workspace inert until live readiness, then release once", () => {
  const ui = harness();
  ui.load();
  for (const status of ["waiting", "scanning"]) {
    ui.context.applyStartupState({ status });
    assert.equal(ui.workspace.inert, true);
    assert.equal(ui.workspace.attributes["aria-busy"], "true");
    assert.equal(ui.startupScreen.hidden, false);
    assert.equal(ui.focusCalls.length, 0);
  }
  ui.context.applyStartupState({ status: "ready" });
  assert.equal(ui.workspace.inert, false);
  assert.equal(ui.workspace.attributes["aria-busy"], "false");
  assert.equal(ui.startupScreen.hidden, true);
  assert.deepEqual(ui.focusCalls, [{ preventScroll: true }]);
  for (const status of ["scanning", "ready", "limited"]) ui.context.applyStartupState({ status });
  ui.advance(10000);
  assert.equal(ui.workspace.inert, false, "Later scans cannot reboot the workspace");
  assert.equal(ui.focusCalls.length, 1, "Later scans cannot steal composer focus");
  assert.deepEqual(ui.toasts, [], "A cleared backstop cannot announce a stale startup failure");
});

test("limited startup releases once without stealing focus from a hidden or unfocused document", () => {
  for (const options of [{ hidden: true }, { focused: false }]) {
    const ui = harness(options);
    ui.context.applyStartupState({ status: "limited" });
    ui.context.applyStartupState({ status: "ready" });
    ui.context.applyStartupState({ status: "limited" });
    assert.equal(ui.workspace.inert, false);
    assert.equal(ui.startupScreen.hidden, true);
    assert.deepEqual(ui.toasts, ["startupStillLoading"]);
    assert.deepEqual(ui.focusCalls, []);
  }
});

test("an embedded workspace with no host response exits the splash at the nine-second backstop", () => {
  const ui = harness();
  ui.load();
  assert.equal(ui.hostMessages.at(-1).type, "ready");
  ui.advance(8999);
  assert.equal(ui.workspace.inert, true);
  ui.advance(1);
  assert.equal(ui.workspace.inert, false);
  assert.equal(ui.startupScreen.hidden, true);
  assert.deepEqual(ui.toasts, ["startupStillLoading"]);
  ui.context.applyStartupState({ status: "ready" });
  assert.equal(ui.focusCalls.length, 1);
});

test("standalone previews and an older host snapshot do not get stuck behind the splash", () => {
  const preview = harness({ embedded: false });
  preview.load();
  assert.equal(preview.workspace.inert, false);
  assert.equal(preview.timers.size, 0);
  const legacy = harness();
  legacy.context.applyStartupState(undefined);
  legacy.load();
  assert.equal(legacy.workspace.inert, false);
  assert.equal(legacy.timers.size, 0, "An early first snapshot must not arm a stale load backstop");
});

test("manual plans enable the picker only with choices, including recovery from automatic ChatGPT plans", () => {
  const ui = harness();
  const ctx = ui.context;
  vm.runInContext(fs.readFileSync(require.resolve("../provider-adapters.js"), "utf8"), ctx);
  ctx.ADAPTERS = ctx.ShikiProviderAdapters;
  ctx.PROVIDER_CONFIG = ctx.ADAPTERS.PROVIDERS;
  ctx.PROVIDER_TIERS = {};
  ctx.PROVIDER_MODELS = {};
  ctx.providerPlanModes = {};
  ctx.detectedCapabilities = {};
  vm.runInContext(source.slice(source.indexOf("  function normLabel("), source.indexOf("  // Efforts are authored")), ctx);
  vm.runInContext(functionSource("modesForMenu"), ctx);
  vm.runInContext(functionSource("matchModelEntry"), ctx);
  const automatic = [];
  for (const [name, provider] of Object.entries(ctx.PROVIDER_CONFIG)) {
    if (name === "AI") continue;
    ctx.currentProvider = name;
    ctx.PROVIDER_TIERS[name] = provider.tiers;
    ctx.PROVIDER_MODELS[name] = provider.models;
    ctx.detectedCapabilities[name] = { scanned: true, modelSelector: true, nativeControl: true };
    ui.label.textContent = provider.defaultModel.label;
    for (const tier of provider.tiers) {
      ctx.providerPlanModes[name] = tier;
      ctx.syncModelAvailability();
      if (ui.modelButton.disabled) {
        automatic.push([name, tier]);
        assert.equal(ui.modelButton.attributes["aria-haspopup"], "false");
        assert.equal(ui.modelButton.title, `automaticModelPlan:${name}:${tier}`);
        ui.openModelMenu();
        assert.equal(ui.menus.length, 0);
      } else {
        assert.equal(ui.modelButton.attributes["aria-haspopup"], "menu");
      }
    }
  }
  assert.deepEqual(automatic, [["ChatGPT", "Free"], ["ChatGPT", "Go"]]);
  ctx.currentProvider = "ChatGPT";
  ui.label.textContent = "GPT-6.2 Sol";
  ctx.providerPlanModes.ChatGPT = "Free";
  ctx.openMenuTrigger = ui.modelButton;
  ctx.closeMenu = () => { ctx.openMenuTrigger = null; };
  ctx.syncModelAvailability();
  assert.equal(ctx.openMenuTrigger, null, "A plan change closes the previous paid menu");
  assert.equal(ui.label.textContent, "GPT-6.2 Sol");
  ctx.providerPlanModes.ChatGPT = "Auto";
  ctx.syncModelAvailability();
  assert.equal(ui.modelButton.disabled, false);
  ui.openModelMenu();
  assert.equal(ui.menus.length, 1);
  assert.equal(ui.hostMessages.length, 0);
});

test("a model choice immediately blocks duplicate selections and retains the observed active label", () => {
  const ui = harness();
  ui.openModelMenu();
  assert.equal(ui.menus.length, 1);
  ui.menus[0]("Haiku 5.5");
  assert.equal(ui.modelButton.disabled, false);
  assert.equal(ui.hostMessages.length, 0, "Choosing the active model must not start a native switch");
  ui.menus[0]("Opus 5.5");
  assert.equal(ui.modelButton.disabled, true);
  assert.equal(ui.modelButton.attributes["aria-busy"], "true");
  assert.equal(ui.label.textContent, "Haiku 5.5");
  ui.openModelMenu();
  ui.menus[0]("Opus 5.5");
  assert.equal(ui.menus.length, 1);
  assert.equal(ui.hostMessages.filter((message) => message.type === "select-model").length, 1);
});

test("the model picker passes live evidence so an unverified fallback cannot bury a usable older choice", () => {
  const ui = harness();
  const adapterSource = fs.readFileSync(require.resolve("../provider-adapters.js"), "utf8");
  vm.runInContext(adapterSource, ui.context);
  ui.context.ADAPTERS = ui.context.ShikiProviderAdapters;
  ui.context.currentProvider = "Qwen";
  ui.label.textContent = "Qwen3.7-Max";
  const labels = ["Qwen3.7-Max", "Qwen3.6-Plus", "Qwen3.5-Plus", "Qwen3.7-Plus"];
  const capabilities = { scanned: true, nativeControl: true, modelsVerified: false, models: labels.slice(0, 3) };
  ui.context.capabilitiesFor = () => capabilities;
  ui.context.modelLabelsForMenu = () => labels;
  let sections;
  ui.context.openMenu = (_side, options) => { sections = options; };
  ui.openModelMenu();
  assert.deepEqual(Array.from(sections[0].items), ["Qwen3.7-Max", "Qwen3.6-Plus", "Qwen3.7-Plus"]);
  assert.deepEqual(Array.from(sections[1].items), ["Qwen3.5-Plus"]);
  capabilities.models.push("Qwen3.7-Plus");
  ui.openModelMenu();
  assert.deepEqual(Array.from(sections[0].items), ["Qwen3.7-Max", "Qwen3.7-Plus"]);
  assert.deepEqual(Array.from(sections[1].items), ["Qwen3.6-Plus", "Qwen3.5-Plus"]);
  assert.deepEqual(ui.hostMessages, [], "Opening and regrouping the menu cannot switch models");
});

test("host model success or failure clears pending state and cancels the recovery timeout", () => {
  for (const ok of [true, false]) {
    const ui = harness();
    ui.receive({ type: "selection-pending", control: "model", label: "Opus 5.5" });
    assert.equal(ui.modelButton.disabled, true);
    ui.receive({ type: "selection-result", control: "model", label: "Opus 5.5", ok });
    assert.equal(ui.modelButton.disabled, false);
    assert.equal(ui.modelButton.attributes["aria-busy"], "false");
    assert.equal(ui.label.textContent, "Haiku 5.5", "Only an observed host state may change the active label");
    ui.advance(20000);
    assert.equal(ui.toasts.includes("modelSwitchUnconfirmed"), false);
    assert.equal(ui.toasts.length, ok ? 0 : 1);
  }
});

test("limited names stay out of pending and failed selection announcements after access changes", () => {
  const ui = harness();
  vm.runInContext(fs.readFileSync(require.resolve("../provider-adapters.js"), "utf8"), ui.context);
  ui.context.ADAPTERS = ui.context.ShikiProviderAdapters;
  ui.context.currentProvider = "ChatGPT";
  ui.label.textContent = "GPT-6.3 Pro";
  ui.receive({ type: "selection-pending", control: "model", label: "GPT Ada" });
  assert.doesNotMatch(ui.modelButton.attributes["aria-label"], /Ada/i);
  ui.receive({ type: "selection-result", control: "model", label: "GPT Ada", ok: false, reason: "option-not-found" });
  assert.deepEqual(ui.toasts, ["modelSwitchUnconfirmed"]);
  assert.equal(ui.context.rejectedSelections.size, 0);
  assert.equal(ui.modelButton.disabled, false);
});

test("only a missing native option is marked absent, while scan and confirmation failures stay retryable", () => {
  const reasons = [
    ["scan-pending", "startupStillLoading"],
    ["selection-rejected", "modelSwitchUnconfirmed"],
    ["selector-not-found", "nativeControlUnavailable"],
    ["option-not-found", "nativeOptionUnavailable:Opus 5.5:Claude"]
  ];
  for (const [reason, expectedToast] of reasons) {
    const ui = harness();
    ui.receive({ type: "selection-pending", control: "model", label: "Opus 5.5" });
    ui.receive({ type: "selection-result", control: "model", label: "Opus 5.5", ok: false, reason });
    assert.deepEqual(ui.toasts, [expectedToast], reason);
    assert.equal(ui.context.rejectedSelections.has("model:Opus 5.5"), reason === "option-not-found", reason);
    assert.equal(ui.modelButton.disabled, false, `${reason} must release the pending control`);
    assert.equal(ui.label.textContent, "Haiku 5.5", `${reason} cannot invent a successful switch`);
    ui.advance(20000);
    assert.deepEqual(ui.toasts, [expectedToast], `${reason} must cancel the pending timeout`);
    ui.receive({ type: "selection-result", control: "model", label: "Opus 5.5", ok: true });
    assert.equal(ui.context.rejectedSelections.has("model:Opus 5.5"), false, "A later successful retry clears the missing-option marker");
  }
  const ui = harness();
  ui.receive({ type: "selection-result", control: "effort", label: "High", ok: false, reason: "option-not-found" });
  assert.equal(ui.context.rejectedSelections.has("effort:High"), true);
  ui.receive({ type: "selection-result", control: "surface", label: "Chat", ok: false, reason: "option-not-found" });
  assert.equal(ui.context.rejectedSelections.has("surface:Chat"), false, "Surface navigation must not mark model or effort choices absent");
});

test("a missing model result recovers the control without inventing a selected model", () => {
  const ui = harness();
  ui.receive({ type: "selection-pending", control: "model", label: "Opus 5.5" });
  ui.advance(13999);
  assert.equal(ui.modelButton.disabled, true);
  ui.advance(1);
  assert.equal(ui.modelButton.disabled, false);
  assert.equal(ui.modelButton.attributes["aria-busy"], "false");
  assert.equal(ui.label.textContent, "Haiku 5.5");
  assert.deepEqual(ui.toasts, ["modelSwitchUnconfirmed"]);
});
