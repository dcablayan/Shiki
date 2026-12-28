const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const vm = require("node:vm");

const popupSource = fs.readFileSync(require.resolve("../popup.js"), "utf8");
const backgroundSource = fs.readFileSync(require.resolve("../background.js"), "utf8");
function popupFunction(name, async = false) {
  const start = popupSource.indexOf(`${async ? "async " : ""}function ${name}(`);
  assert.ok(start >= 0, `Missing production function ${name}`);
  const next = popupSource.indexOf("\nfunction ", start + 1);
  const nextAsync = popupSource.indexOf("\nasync function ", start + 1);
  return popupSource.slice(start, Math.min(...[next, nextAsync, popupSource.length].filter((value) => value > start)));
}

function popupHarness(save = async () => {}) {
  const writes = [];
  const input = { value: "", focus() { this.focused = true; } };
  const form = { scrollIntoView() { this.scrolled = true; } };
  const status = { textContent: "", classList: { add() {}, remove() {} } };
  const preferences = { open: false };
  const context = vm.createContext({
    PROFILE_NAME_KEY: "shikiProfileName", profileNameDirty: true,
    profileNameInput: input, profileNameForm: form, saveProfileNameButton: { disabled: false }, profileNameStatus: status,
    chrome: { storage: { local: { set: async (value) => { writes.push({ ...value }); await save(value); } } } },
    t: (key) => key, Date: { now: () => 100000 },
    document: { querySelector: () => preferences }
  });
  for (const [name, async] of [["normalizeProfileName"], ["saveProfileName", true], ["focusRequestedProfile"]]) {
    vm.runInContext(popupFunction(name, async), context);
  }
  return { context, input, form, status, preferences, writes, save: () => context.saveProfileName({ preventDefault() {} }) };
}

test("profile names are persisted separately from the avatar, normalized and bounded without splitting Unicode", async () => {
  const ui = popupHarness();
  ui.input.value = "  Test\n\t Participant\u0000  ";
  await ui.save();
  assert.deepEqual(ui.writes, [{ shikiProfileName: "Test Participant" }]);
  assert.equal(ui.input.value, "Test Participant");
  assert.equal(ui.status.textContent, "profileNameSaved");
  assert.equal(ui.context.profileNameDirty, false);
  assert.equal(ui.context.normalizeProfileName("🦊".repeat(61)), "🦊".repeat(60));
  assert.equal(ui.context.normalizeProfileName({ name: "Unexpected object" }), "");
  ui.input.value = " \n ";
  await ui.save();
  assert.equal(ui.writes.at(-1).shikiProfileName, "", "Clearing the custom name returns to the localized default");
});

test("a failed name save keeps the draft and re-enables retry without claiming success", async () => {
  const ui = popupHarness(async () => { throw new Error("Storage denied"); });
  ui.input.value = "Draft name";
  await ui.save();
  assert.equal(ui.input.value, "Draft name");
  assert.equal(ui.status.textContent, "profileNameSaveFailed");
  assert.equal(ui.context.profileNameDirty, true);
  assert.equal(ui.context.saveProfileNameButton.disabled, false);
});

test("a save in progress cannot discard a newer edit or write twice", async () => {
  let finish;
  const pending = new Promise((resolve) => { finish = resolve; });
  const ui = popupHarness(() => pending);
  ui.input.value = "First name";
  const saved = ui.save();
  ui.input.value = "Newer draft";
  await ui.save();
  finish();
  await saved;
  assert.deepEqual(ui.writes, [{ shikiProfileName: "First name" }]);
  assert.equal(ui.input.value, "Newer draft");
  assert.equal(ui.context.profileNameDirty, true);
});

test("only a fresh profile intent expands Appearance and focuses its display-name field", () => {
  for (const value of [0, undefined, NaN, 69999, 100001]) {
    const ui = popupHarness();
    ui.context.focusRequestedProfile(value);
    assert.equal(ui.preferences.open, false);
    assert.equal(ui.input.focused, undefined);
  }
  const ui = popupHarness();
  ui.context.focusRequestedProfile(99000);
  assert.equal(ui.preferences.open, true);
  assert.equal(ui.input.focused, true);
  assert.equal(ui.form.scrolled, true);
});

function workerHarness({ denyHint = false } = {}) {
  let listener;
  const opened = [];
  const hints = [];
  const context = vm.createContext({
    URL, Date: { now: () => 100000 },
    chrome: {
      runtime: { id: "shiki-test", getURL: (file) => `chrome-extension://shiki-test/${file}`, onInstalled: { addListener() {} }, onMessage: { addListener(callback) { listener = callback; } } },
      storage: { local: { set() {} }, session: { async set(value) { if (denyHint) throw new Error("Denied"); hints.push({ ...value }); } } },
      commands: { onCommand: { addListener() {} } },
      action: { async openPopup(options) { opened.push({ ...options }); } }
    }
  });
  vm.runInContext(backgroundSource, context);
  return { listener, opened, hints };
}
const contentSender = {
  id: "shiki-test", frameId: 0, url: "https://chatgpt.com/c/example",
  tab: { id: 9, windowId: 3, url: "https://chatgpt.com/c/example" }
};
const profileRequest = { type: "open-settings", section: "profile" };
const settle = () => new Promise((resolve) => setImmediate(resolve));

test("our own top-frame ChatGPT content can open just the profile section without changing the disguise", async () => {
  for (const origin of ["https://chatgpt.com", "https://chat.openai.com"]) {
    const worker = workerHarness();
    const sender = { ...contentSender, url: `${origin}/c/example`, tab: { ...contentSender.tab, url: `${origin}/c/example` } };
    const responses = [];
    assert.equal(worker.listener(profileRequest, sender, (result) => responses.push({ ...result })), true);
    await settle();
    assert.deepEqual(worker.opened, [{ windowId: 3 }]);
    assert.deepEqual(worker.hints, [{ shikiOpenProfileSettings: 100000 }]);
    assert.deepEqual(responses, [{ ok: true }]);
  }
});

test("profile popup requests reject other extensions, sites, subframes, missing tabs and non-profile requests", async () => {
  const invalid = [
    { ...contentSender, id: "other-extension" },
    { ...contentSender, frameId: 1 },
    { ...contentSender, frameId: undefined },
    { ...contentSender, tab: undefined },
    { ...contentSender, url: "https://claude.ai/new" },
    { ...contentSender, url: "http://chatgpt.com/" },
    { ...contentSender, url: "https://chatgpt.com:8443/" },
    { ...contentSender, url: "https://chatgpt.com.evil.example/" },
    { ...contentSender, url: "not a URL" },
    { ...contentSender, tab: { ...contentSender.tab, url: "https://example.com/" } }
  ];
  const worker = workerHarness();
  for (const sender of invalid) assert.equal(worker.listener(profileRequest, sender, () => {}), undefined);
  for (const section of [undefined, "appearance", "diagnostics"]) {
    assert.equal(worker.listener({ type: "open-settings", section }, contentSender, () => {}), undefined);
  }
  await settle();
  assert.deepEqual(worker.opened, []);
  assert.deepEqual(worker.hints, []);
});

test("denied focus-hint storage does not prevent opening authorized settings", async () => {
  const worker = workerHarness({ denyHint: true });
  const responses = [];
  worker.listener(profileRequest, contentSender, (result) => responses.push({ ...result }));
  await settle();
  assert.deepEqual(worker.opened, [{ windowId: 3 }]);
  assert.deepEqual(worker.hints, []);
  assert.deepEqual(responses, [{ ok: true }]);
});
