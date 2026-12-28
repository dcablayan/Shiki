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

function harness() {
  const messages = [];
  const document = { activeElement: null, body: { appendChild() {} }, addEventListener(_name, callback) { this.keydown = callback; } };
  const element = (tag = "button") => ({
    tag, className: "", attributes: {}, children: [], listeners: {}, hidden: false, isConnected: true, offsetWidth: 240, style: {},
    get classList() { return { contains: (name) => this.className.split(" ").includes(name) }; },
    getBoundingClientRect() { return tag === "div" ? { width: 204, height: 120 } : { left: 330, top: 80, bottom: 100 }; },
    setAttribute(key, value) { this.attributes[key] = value; },
    getAttribute(key) { return this.attributes[key]; },
    addEventListener(type, callback) { this.listeners[type] = callback; },
    appendChild(child) { this.children.push(child); },
    querySelectorAll() { return this.children.filter((child) => child.tag === "button" && !child.disabled); },
    querySelector() { return this.querySelectorAll()[0] || null; },
    closest() { return null; },
    contains(target) { return this === target || this.children.includes(target); },
    focus() { document.activeElement = this; },
    scrollIntoView() {},
    remove() { this.isConnected = false; },
    click() { this.listeners.click?.({ stopPropagation() {} }); }
  });
  document.createElement = element;
  const trigger = element();
  const placeholder = element("span");
  const context = vm.createContext({
    document, window: { innerWidth: 390, innerHeight: 844 },
    currentProvider: "ChatGPT", nativeFeatureItems: [], chatSettingPending: null,
    pendingModelSelection: "", settingSequence: 0, setChatSettingPending: (next) => { context.chatSettingPending = next; },
    nativeFeaturesButton: trigger, nativeFeaturesPlaceholder: placeholder,
    openMenuEl: null, openMenuTrigger: null,
    t: (key) => ({ nativeHealth: "Health", nativeYourDot: "Your dot", nativeInteractiveResponse: "Interactive response" }[key] || key),
    notifyHost: (type, payload) => messages.push({ type, ...payload })
  });
  for (const name of ["closeMenu", "visibleMenuButtons", "nativeFeaturesFor", "syncNativeFeatures", "selectChatSetting", "openNativeFeaturesMenu"]) {
    vm.runInContext(functionSource(name), context);
  }
  const keydownStart = source.indexOf('  document.addEventListener("keydown",');
  const keydownEnd = source.indexOf("\n  if (promptLine)", keydownStart);
  vm.runInContext(source.slice(keydownStart, keydownEnd), context);
  const key = (key) => document.keydown({ key, target: document.activeElement, preventDefault() {} });
  return { context, trigger, placeholder, messages, document, key };
}

const features = (interactiveCount = 1) => ({
  items: [{ id: "health", available: false }, { id: "dot", available: true }, { id: "interactive", available: true }],
  interactiveCount
});

test("native feature access follows the current provider and response, rejecting unknown and duplicate actions", () => {
  const ui = harness();
  const inputs = { ...features(0), items: [...features(0).items, { id: "unknown", available: true }, { id: "__proto__", available: true }, { id: "dot", available: true }] };
  ui.context.syncNativeFeatures(inputs);
  assert.deepEqual(Array.from(ui.context.nativeFeatureItems, (item) => item.id), ["health", "dot"]);
  assert.equal(ui.trigger.hidden, false);
  assert.equal(ui.placeholder.hidden, true);
  ui.context.currentProvider = "Claude";
  ui.context.syncNativeFeatures(features());
  assert.equal(ui.trigger.hidden, true);
  assert.equal(ui.placeholder.hidden, false);
  ui.context.currentProvider = "ChatGPT";
  ui.context.syncNativeFeatures(undefined);
  assert.equal(ui.trigger.hidden, true, "An older host without nativeFeatures retains the existing Extensions label");
});

test("menu activation sends only the exact available feature ID without any navigation or disguise preference write", () => {
  const ui = harness();
  ui.context.syncNativeFeatures(features());
  ui.context.openNativeFeaturesMenu(ui.trigger);
  const menu = ui.context.openMenuEl;
  assert.equal(menu.attributes.role, "menu");
  assert.equal(menu.children[0].disabled, true);
  assert.equal(menu.children[2].textContent, "Interactive response");
  menu.children[0].click();
  assert.deepEqual(ui.messages, []);
  menu.children[2].click();
  assert.deepEqual(ui.messages, [{ type: "open-native-feature", feature: "interactive" }]);
  assert.equal(ui.context.openMenuEl, null);
  assert.equal(ui.trigger.attributes["aria-expanded"], "false");
  assert.equal(ui.document.activeElement, ui.trigger);
});

test("Extensions exposes the actual Persistent switch when present and an action when unavailable", () => {
  const ui = harness();
  const items = [{ id: "skydive", available: true }, { id: "persistent", available: true }];
  ui.context.currentModelEntry = () => ({ label: "GPT-6.3 Pro" });
  ui.context.togglesFor = () => ["Persistent mode"];
  ui.context.toggleStates = new Map([["Persistent mode", true]]);
  ui.context.syncNativeFeatures({ items });
  ui.context.openNativeFeaturesMenu(ui.trigger);
  const menu = ui.context.openMenuEl;
  assert.equal(menu.children[1].attributes.role, "menuitemcheckbox");
  assert.equal(menu.children[1].attributes["aria-checked"], "true");
  menu.children[1].click();
  assert.deepEqual({ ...ui.messages[0].toggle }, { name: "Persistent mode", on: false });
  assert.equal(ui.context.toggleStates.get("Persistent mode"), true, "stay checked until the host confirms");
  assert.equal(ui.context.chatSettingPending.toggle.on, false, "preview stays separate from confirmed switches");
  ui.context.chatSettingPending = null;
  ui.context.togglesFor = () => [];
  ui.context.openNativeFeaturesMenu(ui.trigger);
  ui.context.openMenuEl.children[1].click();
  assert.deepEqual(ui.messages[1], { type: "open-native-feature", feature: "persistent" });
  ui.context.openNativeFeaturesMenu(ui.trigger);
  ui.context.openMenuEl.children[0].click();
  assert.deepEqual(ui.messages[2], { type: "open-native-feature", feature: "skydive" });
});

test("a disappearing interactive response closes its menu and cannot be opened through a stale option", () => {
  const ui = harness();
  ui.context.syncNativeFeatures(features());
  ui.context.openNativeFeaturesMenu(ui.trigger);
  const staleOption = ui.context.openMenuEl.children[2];
  ui.context.syncNativeFeatures(features(0));
  assert.equal(ui.context.openMenuEl, null);
  staleOption.click();
  assert.deepEqual(ui.messages, []);
});

test("the feature menu uses existing arrow and Escape navigation while skipping unavailable features", () => {
  const ui = harness();
  ui.context.syncNativeFeatures(features());
  ui.context.openNativeFeaturesMenu(ui.trigger);
  const menu = ui.context.openMenuEl;
  assert.equal(ui.document.activeElement, menu.children[1]);
  ui.key("ArrowDown");
  assert.equal(ui.document.activeElement, menu.children[2]);
  ui.key("Home");
  assert.equal(ui.document.activeElement, menu.children[1]);
  ui.key("End");
  assert.equal(ui.document.activeElement, menu.children[2]);
  ui.key("Escape");
  assert.equal(ui.context.openMenuEl, null);
  assert.equal(ui.document.activeElement, ui.trigger);
  assert.deepEqual(ui.messages, []);
});
