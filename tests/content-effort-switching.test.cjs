const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(require.resolve("../content.js"), "utf8");
const adapterSource = fs.readFileSync(require.resolve("../provider-adapters.js"), "utf8");
function section(from, to) {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start);
  assert.ok(start >= 0 && end > start, from);
  return source.slice(start, end);
}

// Use the production effort extractor against native control/checked-radio
// fixtures, with deterministic delayed updates rather than trusting clicks.
function harness(provider) {
  const context = vm.createContext({});
  vm.runInContext(adapterSource, context);
  let now = 0;
  let nextTimer = 0;
  const timers = [];
  const messages = [];
  const clicks = [];
  const state = { model: provider === "Gemini" ? "Gemini 3.1 Pro" : "DeepSeek", effort: provider === "Gemini" ? "Extended" : "Instant" };
  let onClick = () => {};
  const schedule = (callback, delay = 0) => {
    timers.push({ callback, at: now + delay, id: ++nextTimer });
    return nextTimer;
  };
  const trigger = {
    get textContent() { return state.model ? `${state.model} ${state.effort || ""}`.trim() : ""; },
    getAttribute: () => null,
    click() {}
  };
  const modes = ["Instant", "Expert", "Vision"].map((label) => ({
    textContent: label, children: [],
    getAttribute: (name) => name === "aria-checked" ? String(state.effort === label) : name === "role" ? "radio" : null,
    closest: () => null,
    click() { clicks.push(label); onClick(label); }
  }));
  Object.assign(context, {
    ADAPTERS: context.ShikiProviderAdapters,
    location: { hostname: provider === "Gemini" ? "gemini.google.com" : "chat.deepseek.com" },
    provider: () => ({ name: provider }),
    document: { querySelectorAll: (selector) => selector === '[role="radio"][aria-checked="true"]'
      ? modes.filter((mode) => mode.getAttribute("aria-checked") === "true") : modes },
    window: { setTimeout: schedule },
    modelSelectors: () => provider === "Gemini" ? ["model"] : [],
    effortSelectors: () => provider === "Gemini" ? ["model"] : [],
    safeQuery: () => trigger, isElementVisible: Boolean,
    getComputedStyle: () => ({ cursor: "pointer" }),
    cleanText: (value) => String(value || "").replace(/\s+/g, " ").trim(),
    normOption: (value) => String(value || "").toLowerCase().replace(/[^a-z0-9.]/g, ""),
    extractModel: () => state.model ? { label: state.model } : null,
    menuSurfaceElements: () => [trigger],
    clickMatchingOption: (label) => { clicks.push(label); onClick(label); return true; },
    concealNativeControls() {}, settleNativeControlInteraction() {}, discoverCapabilities() {}, postState() {},
    nativeProbeAllowed: () => true, nativeInteractionEpoch: 0, nativeScanTrigger: null,
    cacheStats: { invalidations: 0 }, lastCapabilityScan: 1,
    notifySkin: (type, payload) => messages.push({ type, ...payload })
  });
  vm.runInContext(section("  function extractEffort()", "  // While the model is replying"), context);
  vm.runInContext(section("  function nativeToggleState(", "  function surfaceToggleEntries("), context);
  vm.runInContext(section("  function verifySwitchApplied(", "  async function switchModel("), context);
  vm.runInContext(section("  function switchEffort(", "  // Switch the host's product surface"), context);
  const settle = async () => {
    for (let steps = 0; steps < 100; steps++) {
      await Promise.resolve();
      if (!timers.length) return;
      timers.sort((left, right) => left.at - right.at || left.id - right.id);
      const timer = timers.shift();
      now = timer.at;
      timer.callback();
    }
    assert.fail("Effort selection failed to settle within its bounded timers");
  };
  return { context, state, messages, clicks, schedule, settle, onClick: (callback) => { onClick = callback; } };
}

test("Gemini Standard rejects a no-op that leaves Extended selected, including after its bounded retry", async () => {
  const host = harness("Gemini");
  host.context.switchEffort("Standard", null);
  await host.settle();
  assert.deepEqual(host.clicks, ["Gemini 3.1 Pro", "Gemini 3.1 Pro"]);
  assert.equal(host.state.effort, "Extended");
  assert.deepEqual(host.messages, [{ type: "selection-result", control: "effort", ok: false, reason: "option-not-found", label: "Standard" }]);
});

test("Gemini Standard requires the same observed model when its effort badge disappears", async () => {
  for (const model of [null, "Gemini 3.5 Flash"]) {
    const host = harness("Gemini");
    host.onClick(() => { host.state.model = model; host.state.effort = null; });
    host.context.switchEffort("Standard", null, 0);
    await host.settle();
    assert.equal(host.messages.at(-1).ok, false, `A missing badge on ${model || "an unobservable model"} cannot prove the original model reset`);
  }
});

test("Gemini Standard confirms a delayed reset or an explicit Standard value on the same model", async () => {
  for (const effort of [null, "Standard"]) {
    const host = harness("Gemini");
    host.onClick(() => host.schedule(() => { host.state.effort = effort; }, 1200));
    host.context.switchEffort("Standard", null, 0);
    assert.deepEqual(host.messages, [], "The click alone does not announce success");
    await host.settle();
    assert.deepEqual(host.clicks, ["Gemini 3.1 Pro"]);
    assert.deepEqual(host.messages, [{ type: "selection-result", control: "effort", ok: true, label: "Standard" }]);
  }
});

test("DeepSeek confirms a single Search change on a replaced chip and reports a refused change", async () => {
  for (const accepts of [true, false]) {
    const host = harness("DeepSeek");
    let enabled = false;
    let clicks = 0;
    host.context.document.querySelectorAll = () => [{
      textContent: "Search", children: [],
      getAttribute: (name) => ({ "aria-label": "Search", "aria-pressed": String(enabled) })[name] ?? null,
      click() { clicks += 1; if (accepts) host.schedule(() => { enabled = true; }, 350); }
    }];
    host.context.switchEffort("Search", { name: "Search", on: true });
    assert.equal(host.messages.length, 0);
    await host.settle();
    assert.equal(clicks, 1);
    assert.equal(host.messages[0].ok, accepts);
    if (!accepts) {
      assert.equal(host.messages[0].reason, "toggle-rejected");
      assert.equal(host.messages[0].toggle.on, false);
    }
    host.context.switchEffort("Search", { name: "Search", on: enabled });
    await host.settle();
    assert.equal(clicks, 1, "Setting the same value must not flip the chip");
  }
});

test("DeepSeek mode selection rejects unchanged or missing checked native state", async () => {
  for (const checked of ["Instant", null]) {
    const host = harness("DeepSeek");
    host.state.effort = checked;
    host.context.switchEffort("Expert", null, 0);
    assert.deepEqual(host.clicks, ["Expert"]);
    assert.deepEqual(host.messages, [], "The click alone does not announce success");
    await host.settle();
    assert.deepEqual(host.messages, [{ type: "selection-result", control: "effort", ok: false, reason: "selection-rejected", label: "Expert" }]);
  }
});

test("DeepSeek mode selection confirms only after a delayed native radio update", async () => {
  const host = harness("DeepSeek");
  host.onClick((label) => host.schedule(() => { host.state.effort = label; }, 900));
  host.context.switchEffort("Expert", null, 0);
  assert.deepEqual(host.messages, []);
  await host.settle();
  assert.equal(host.context.extractEffort().label, "Expert");
  assert.deepEqual(host.clicks, ["Expert"]);
  assert.deepEqual(host.messages, [{ type: "selection-result", control: "effort", ok: true, label: "Expert" }]);
});
