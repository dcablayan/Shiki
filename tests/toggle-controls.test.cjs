const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("Share hides Docs style through the shared preference or host bridge", () => {
  const source = read("skin.js");
  const start = source.indexOf("  function hideDocsStyle() {");
  const end = source.indexOf("  function handleAction(", start);
  assert.ok(start >= 0 && end > start);
  const writes = [];
  const messages = [];
  const context = vm.createContext({
    ENABLED_STORAGE_KEY: "shikiDocsSkinEnabled",
    chrome: { storage: { local: { set: (value) => writes.push({ ...value }) } } },
    notifyHost: (type) => messages.push(type)
  });
  vm.runInContext(source.slice(start, end), context);
  context.hideDocsStyle();
  assert.deepEqual(writes, [{ shikiDocsSkinEnabled: false }]);
  assert.deepEqual(messages, []);
  delete context.chrome;
  context.hideDocsStyle();
  assert.deepEqual(messages, ["toggle-docs-style"]);
});

test("all Docs-style toggle entry points use the shared stored preference", () => {
  const popup = read("popup.js");
  const skin = read("skin.js");
  const background = read("background.js");
  const content = read("content.js");

  assert.match(popup, /const STORAGE_KEY = "shikiDocsSkinEnabled"/);
  assert.match(popup, /values: \{ \[STORAGE_KEY\]: enabled \}/);
  assert.match(popup, /chrome\.storage\.local\.set\(action\.values\)/);
  assert.match(popup, /lastFocusedWindow: true/);
  assert.match(skin, /chrome\.storage\.local\.set\(\{ \[ENABLED_STORAGE_KEY\]: false \}\)/);
  assert.match(background, /async function toggleStoredState\(\)/);
  assert.match(background, /await toggleStoredState\(\)/);
  assert.match(content, /frame\.style\.setProperty\("display", "none", "important"\)/);
  assert.match(content, /frame\.style\.removeProperty\("display"\)/);
});

test("the suggested shortcut avoids Chrome's bookmark-all-tabs binding", () => {
  const manifest = JSON.parse(read("manifest.json"));
  assert.equal(manifest.commands["toggle-skin"].suggested_key.default, "Alt+Shift+D");
  assert.equal(manifest.commands["toggle-skin"].suggested_key.mac, "Alt+Shift+D");
});

test("surface switching is wired end to end", () => {
  const content = read("content.js");
  const skin = read("skin.js");
  assert.match(content, /message\.type === "select-surface"/);
  assert.match(content, /function switchSurface\(/);
  assert.match(content, /location\.hostname\.includes\("kimi"\)/);
  assert.match(content, /chat_enter_method=new_chat/);
  assert.match(skin, /action === "select-surface"/);
  assert.match(skin, /syncSurfaceControl\(\)/);
  assert.match(read("index.html"), /data-action="select-surface"/);
});

test("the reasoning control shows its current value and groups menu items", () => {
  const html = read("index.html");
  assert.match(html, /effort-title-button/);
  assert.doesNotMatch(html, /control-label sr-only/);
  const skin = read("skin.js");
  assert.match(skin, /menuReasoning/);
  assert.match(skin, /skin-menu-heading/);
});

test("partial probes preserve model and reasoning fallbacks independently", () => {
  const skin = read("skin.js");
  const adapters = read("provider-adapters.js");
  assert.match(skin, /capabilities\.modelsVerified === true/);
  assert.match(skin, /capabilities\.effortsVerified === true/);
  assert.match(skin, /capabilities\.modesVerified === true/);
  assert.match(skin, /capabilities\.togglesVerified === true/);
  assert.match(skin, /mergeCapabilityOptions/);
  assert.match(adapters, /CAPABILITY_SCHEMA_VERSION = 13/);
  assert.match(adapters, /primaryOptionsVerified/);
  assert.match(adapters, /function liveOptionStatus\(/);
  assert.match(skin, /function menuOptionSpecs\(/);
  assert.match(skin, /menuNotConfirmed/);
  assert.match(skin, /selectorKind === "mode"/);
  assert.match(skin, /if \(normLabel\(label\) === normLabel\(currentEffortLabel\)\) return/);
  assert.match(skin, /rejectedSelections/);
});

function popupPreferenceHarness() {
  const source = read("popup.js");
  const start = source.indexOf("const preferenceDefaults =");
  const end = source.indexOf("bindPreference([formattingButton]", start);
  const writes = [], notices = [], timers = new Set();
  let shown, stored = true, reads = 0;
  const button = {
    attributes: {},
    addEventListener(_, fn) { this.click = fn; },
    setAttribute(name, value) { this.attributes[name] = value; }
  };
  const context = vm.createContext({
    STORAGE_KEY: "enabled", RICH_KEY: "rich", IMAGE_CONTROL_KEY: "images",
    TIERS_KEY: "tiers", LEGACY_CHATGPT_PRO_KEY: "pro", PLAN_MODE_KEY: "plans", PROFILE_KEY: "photo",
    toggleButton: button, t: key => key,
    setStatus: (text, kind) => notices.push([text, kind]),
    reflectEnabled: on => { shown = on; },
    chrome: { storage: { local: {
      set: ({ enabled }) => new Promise((resolve, reject) => {
        writes.push({ enabled, succeed() { stored = enabled; resolve(); }, reject });
      }),
      get: async () => { reads++; return { enabled: stored }; }
    } } },
    window: {
      setTimeout(fn) { timers.add(fn); return fn; },
      clearTimeout(fn) { timers.delete(fn); }
    }
  });
  vm.runInContext(source.slice(start, end), context);
  return {
    button, writes, notices, timers,
    shown: () => shown, stored: () => stored, reads: () => reads,
    settle: () => new Promise(resolve => setImmediate(resolve))
  };
}

test("preference previews are immediate and rapid updates persist in intent order", async () => {
  const ui = popupPreferenceHarness();
  ui.button.click();
  assert.equal(ui.shown(), false);
  assert.equal(ui.stored(), true);
  assert.equal(ui.button.attributes["aria-busy"], "true");
  ui.button.click();
  assert.equal(ui.shown(), true);
  assert.equal(ui.writes.length, 1, "one writer per setting");
  ui.writes[0].succeed();
  await ui.settle();
  assert.equal(ui.shown(), true);
  assert.equal(ui.writes[1].enabled, true);
  ui.writes[1].succeed();
  await ui.settle();
  assert.equal(ui.shown(), ui.stored());
  assert.equal(ui.button.attributes["aria-busy"], "false");
  assert.equal(ui.timers.size, 0);
  assert.equal(ui.reads(), 0, "successful fast clicks do not reread storage");
});

test("rejections restore a confirmed setting, announce the failure and permit a verified retry", async () => {
  const ui = popupPreferenceHarness();
  ui.button.click();
  ui.writes[0].reject(new Error("Storage unavailable"));
  await ui.settle();
  assert.equal(ui.shown(), true);
  assert.equal(ui.reads(), 1);
  assert.deepEqual(ui.notices.at(-1), ["preferenceFailed", "error"]);
  ui.button.click();
  ui.writes[1].succeed();
  await ui.settle();
  assert.equal(ui.shown(), false);
  assert.equal(ui.stored(), false);
  assert.equal(ui.notices.at(-1)[0], "docsHidden");
});

test("a slow preference stays pending and is verified before the next write", async () => {
  const ui = popupPreferenceHarness();
  ui.button.click();
  for (const fn of ui.timers) fn();
  assert.deepEqual(ui.notices.at(-1), ["checkingPreference", "pending"]);
  ui.button.click();
  assert.equal(ui.writes.length, 1);
  ui.writes[0].succeed();
  await ui.settle();
  assert.equal(ui.reads(), 1);
  assert.equal(ui.shown(), true, "earlier completion cannot overwrite newer intent");
  assert.equal(ui.writes[1].enabled, true);
  ui.writes[1].succeed();
  await ui.settle();
  assert.equal(ui.shown(), ui.stored());
  assert.equal(ui.button.attributes["aria-busy"], "false");
});

test("a rejected sidebar edit restores only its own pin without undoing a newer pin", async () => {
  const source = read("skin.js");
  const writes = [], statuses = [];
  const context = vm.createContext({
    PINNED_KEY: "pins", ALIAS_KEY: "aliases", LIBRARY_ALIAS_KEY: "libraryAliases", HIDDEN_KEY: "hidden",
    pinnedIds: new Set(["original"]), aliases: {}, hiddenIds: new Set(),
    renderConversations() {}, conversationList: { setAttribute() {} },
    t: key => key, document: { querySelector: () => null }, showToast: value => statuses.push(value),
    window: { setTimeout() {}, clearTimeout() {} },
    chrome: { storage: { local: {
      set: ({ pins }) => new Promise((resolve, reject) => writes.push({ pins: Array.from(pins), resolve, reject })),
      get: async () => ({ pins: ["original"] })
    } } }
  });
  vm.runInContext(source.slice(source.indexOf("  const sidebarWrites ="), source.indexOf("  function loadStored()")), context);
  const first = context.editSidebar("pins", "early", true);
  await context.editSidebar("pins", "later", true);
  assert.deepEqual([...context.pinnedIds], ["original", "early", "later"]);
  assert.equal(writes.length, 1);
  writes[0].reject();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(writes[1].pins, ["original", "later"]);
  writes[1].resolve();
  await first;
  assert.deepEqual([...context.pinnedIds], ["original", "later"]);
  assert.deepEqual(statuses, ["preferenceFailed"]);
});
