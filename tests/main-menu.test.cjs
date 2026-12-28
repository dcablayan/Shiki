const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const test = require("node:test");

const backgroundSource = fs.readFileSync(require.resolve("../background.js"), "utf8");
const skinSource = fs.readFileSync(require.resolve("../skin.js"), "utf8");
const actionStart = skinSource.indexOf("  function handleAction(");
const actionEnd = skinSource.indexOf('  document.addEventListener("click"', actionStart);
assert.ok(actionStart >= 0 && actionEnd > actionStart, "Production action handler is available");
const actionSource = skinSource.slice(actionStart, actionEnd);
const extensionId = "shiki-test-extension";
const workspaceUrl = `chrome-extension://${extensionId}/index.html`;
const trustedSender = { id: extensionId, url: workspaceUrl, tab: { windowId: 27 } };
const settle = () => new Promise((resolve) => setImmediate(resolve));

function backgroundHarness(openPopup) {
  let listener;
  const writes = [];
  const context = vm.createContext({
    chrome: {
      runtime: {
        id: extensionId,
        getURL: (path) => `chrome-extension://${extensionId}/${path}`,
        onInstalled: { addListener: () => {} },
        onMessage: { addListener: (callback) => { listener = callback; } }
      },
      commands: { onCommand: { addListener: () => {} } },
      storage: { local: { set: (value) => writes.push({ ...value }) } },
      action: openPopup ? { openPopup } : {}
    }
  });
  vm.runInContext(backgroundSource, context, { filename: "background.js" });
  return { listener, writes };
}

test("the trusted workspace opens the existing action popup in its own browser window", async () => {
  const calls = [];
  const { listener, writes } = backgroundHarness(async (options) => calls.push({ ...options }));
  const replies = [];
  const pending = listener({ type: "open-settings" }, trustedSender, (result) => replies.push({ ...result }));
  assert.equal(pending, true, "The response channel remains open for the asynchronous popup API");
  await settle();
  assert.deepEqual(calls, [{ windowId: 27 }]);
  assert.deepEqual(replies, [{ ok: true }]);
  assert.deepEqual(writes, [], "Opening the main menu does not toggle the disguise");

  listener({ type: "open-settings" }, { id: extensionId, url: workspaceUrl }, () => {});
  await settle();
  assert.deepEqual(calls[1], {}, "A trusted extension page without a tab uses the API's default window");
});

test("provider pages and other extension pages cannot request the main popup", async () => {
  const calls = [];
  const replies = [];
  const { listener } = backgroundHarness(async (options) => calls.push(options));
  const invalidSenders = [
    { ...trustedSender, id: "another-extension" },
    { ...trustedSender, url: "https://chatgpt.com/c/example" },
    { ...trustedSender, url: `chrome-extension://${extensionId}/popup.html` },
    { ...trustedSender, url: `${workspaceUrl}?untrusted=true` },
    { id: extensionId }
  ];
  for (const sender of invalidSenders) {
    assert.equal(listener({ type: "open-settings" }, sender, (reply) => replies.push(reply)), undefined);
  }
  assert.equal(listener({ type: "different-action" }, trustedSender, (reply) => replies.push(reply)), undefined);
  await settle();
  assert.deepEqual(calls, []);
  assert.deepEqual(replies, []);
});

test("rejected or unsupported popup APIs report failure without changing preferences", async () => {
  for (const openPopup of [async () => { throw new Error("Popup unavailable"); }, undefined]) {
    const { listener, writes } = backgroundHarness(openPopup);
    const replies = [];
    assert.equal(listener({ type: "open-settings" }, trustedSender, (reply) => replies.push({ ...reply })), true);
    await settle();
    assert.deepEqual(replies, [{ ok: false }]);
    assert.deepEqual(writes, []);
  }
});

function skinHarness(sendMessage) {
  const messages = [];
  const writes = [];
  const toasts = [];
  const hostMessages = [];
  let stopped = 0;
  let flashes = 0;
  const context = vm.createContext({
    chrome: {
      runtime: sendMessage ? { sendMessage: (message) => { messages.push({ ...message }); return sendMessage(message); } } : {},
      storage: { local: { set: (value) => writes.push({ ...value }) } }
    },
    flash: () => { flashes += 1; },
    t: (key) => key,
    showToast: (message) => toasts.push(message),
    notifyHost: (message) => hostMessages.push(message),
    hideDocsStyle: () => { throw new Error("Opening the main menu must not hide Docs style"); }
  });
  vm.runInContext(actionSource, context, { filename: "skin.handleAction.js" });
  const open = () => context.handleAction({ dataset: { action: "open-settings" } }, { stopPropagation: () => { stopped += 1; } });
  return { open, messages, writes, toasts, hostMessages, stopped: () => stopped, flashes: () => flashes };
}

test("the avatar action requests the full extension popup without toggling disguise", async () => {
  const harness = skinHarness(async () => ({ ok: true }));
  harness.open();
  await settle();
  assert.deepEqual(harness.messages, [{ type: "open-settings" }]);
  assert.equal(harness.flashes(), 1);
  assert.equal(harness.stopped(), 1);
  assert.deepEqual(harness.toasts, []);
  assert.deepEqual(harness.writes, []);
  assert.deepEqual(harness.hostMessages, []);
});

test("failed or unsupported avatar popup requests show the fallback while retaining disguise", async () => {
  const responses = [async () => ({ ok: false }), async () => undefined, async () => { throw new Error("Worker unavailable"); }, undefined];
  for (const sendMessage of responses) {
    const harness = skinHarness(sendMessage);
    harness.open();
    await settle();
    assert.deepEqual(harness.toasts, ["openSettingsFailed"]);
    assert.deepEqual(harness.writes, []);
    assert.deepEqual(harness.hostMessages, []);
    assert.equal(harness.stopped(), 1);
  }
});
