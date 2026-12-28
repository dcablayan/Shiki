const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const test = require("node:test");

function fixture(wait = async () => {}) {
  const context = vm.createContext({
    document: { getElementById: () => null, querySelectorAll: () => [] },
    Event: class { constructor(type) { this.type = type; } },
    KeyboardEvent: class { constructor(type, options) { Object.assign(this, { type }, options); } }
  });
  for (const file of ["provider-adapters.js", "chatgpt-controls.js"]) {
    vm.runInContext(fs.readFileSync(require.resolve("../" + file), "utf8"), context, { filename: file });
  }
  const controls = context.ShikiChatGPTControls;
  const inline = [];
  const frame = { querySelectorAll: () => inline };
  const button = (text = "", attrs = {}) => ({
    textContent: text, innerText: text, attrs, isConnected: true, clicks: 0,
    getAttribute(key) { return this.attrs[key] ?? null; },
    hasAttribute(key) { return this.attrs[key] != null; },
    closest() { return null; },
    matches(selector) { return selector.includes("button") || (this.attrs.role === "slider" && selector.includes("slider")); },
    click() { this.clicks++; this.onClick?.(); }
  });
  const readState = (el) => {
    const state = el.attrs["aria-checked"] || el.attrs["aria-pressed"];
    return state == null ? null : state === "true";
  };
  const bridge = controls.create({
    composer: () => ({ closest: () => frame }),
    modelPicker: () => null, activeModel: () => "GPT-6.3 Pro",
    activeEffort: () => "Medium", visible: () => true, readState,
    wait, hover: () => {}, optionLabel: (el) => el.innerText
  });
  return { controls, button, bridge, inline, context };
}

test("ChatGPT limits infinity buttons to the picker and reads switch direction", () => {
  const { controls, button, bridge } = fixture();
  const glyph = button("∞", { "aria-pressed": "false" });
  assert.equal(controls.switchName(glyph, false), "");
  assert.equal(controls.switchName(glyph, true), "Persistent mode");
  const snapshot = bridge.read([
    button("", { "aria-label": "Turn off Persistent mode" }), button("Web search", { "aria-pressed": "false" }),
    button("Think harder", { "aria-checked": "true" }), button("6.3 Pro"), button("Ultra"), button("Extra High")
  ], true);
  assert.deepEqual({ ...snapshot.states }, { "Persistent mode": true, "Web search": false, "Think harder": true });
  assert.deepEqual(Array.from(snapshot.efforts), ["Ultra", "XHigh"]);
});

test("ChatGPT confirms inline switch state without retrying a rejected press or changing a sibling", async () => {
  const { button, bridge, inline } = fixture();
  const search = button("Web search", { "aria-pressed": "false" });
  const persistent = button("Persistent mode", { "aria-pressed": "false" });
  inline.push(search, persistent);
  assert.equal((await bridge.select("Persistent mode", false, () => true)).ok, true);
  assert.equal(persistent.clicks, 0, "request already satisfied");
  assert.equal((await bridge.select("Persistent mode", true, () => true)).ok, false);
  assert.equal(persistent.clicks, 1);
  persistent.onClick = () => { persistent.attrs["aria-pressed"] = "true"; };
  assert.equal((await bridge.select("Persistent mode", true, () => true)).ok, true);
  assert.equal(persistent.clicks, 2);
  assert.equal(search.clicks, 0);
  assert.equal((await bridge.select("Persistent mode", false, () => false)).ok, false);
  assert.equal(persistent.clicks, 2, "a cancelled operation never touches the native control");
});

test("ChatGPT confirms immediate and delayed toggles as soon as possible with one native press", async () => {
  for (const latency of [0, 30, 230, 750]) {
    let time = 0;
    const { bridge, button, inline } = fixture(async (ms) => {
      time += ms;
      if (time >= latency) toggle.attrs["aria-pressed"] = "true";
    });
    const toggle = button("Persistent mode", { "aria-pressed": "false" });
    inline.push(toggle);
    assert.equal((await bridge.select("Persistent mode", true, () => true)).ok, true);
    assert.equal(toggle.clicks, 1);
    assert.ok(time >= latency);
    if (latency <= 30) assert.ok(time <= 50);
  }
});

test("a tool menu that closes and snapshots a delayed switch is reopened read-only", async () => {
  for (const latency of [0, 315, Infinity]) {
    let time = 0, changeAt = Infinity, presses = 0, popup = null;
    const { bridge, context, button, inline } = fixture(async (ms) => { time += ms; });
    const tools = button("Open tools", { "aria-haspopup": "menu", "aria-expanded": "false" });
    function close() {
      tools.attrs["aria-expanded"] = "false";
      popup.isConnected = false;
      popup = null;
    }
    tools.onClick = () => {
      const item = button("Web search", { "aria-pressed": String(time >= changeAt) });
      item.onClick = () => { presses++; changeAt = time + latency; close(); };
      tools.attrs["aria-expanded"] = "true";
      popup = { ...button(), querySelectorAll: () => [item], dispatchEvent: close };
    };
    inline.push(tools);
    context.document.querySelectorAll = () => popup ? [popup] : [];
    const result = await bridge.select("Web search", true, () => true);
    assert.equal(result.ok, latency !== Infinity);
    assert.equal(presses, 1);
    assert.equal(popup, null);
    if (latency === 0) assert.ok(time < 200, 'an immediate switch does not wait for the slow path');
  }
});

test("Skydive returns a precise handoff target without starting an action during discovery", async () => {
  const { bridge, button, inline } = fixture();
  const target = button("", { title: "Open Skydive" });
  const decoy = button("Start Skydive in another workspace");
  const submit = button("Skydive"); submit.form = {}; submit.type = "submit";
  inline.push(submit, decoy, target);
  assert.equal((await bridge.select("Skydive", undefined, () => true)).handoff, target);
  assert.equal(target.clicks + decoy.clicks + submit.clicks, 0);
  target.isConnected = false;
  assert.equal((await bridge.select("Skydive", undefined, () => true)).missing, true);
});

test("slider discovery validates order against the active stop and prefers explicit server labels", () => {
  const { button, controls } = fixture();
  const slider = button("", { role: "slider", "aria-valuenow": "4", "aria-valuemin": "1", "aria-valuemax": "6", "aria-valuetext": "Extra High" });
  const names = (model) => Array.from(controls.sliderInfo(slider, model).choices, (item) => item.label);
  assert.deepEqual(names("GPT-6.3 Pro"), ["Light", "Medium", "High", "XHigh", "Ultra", "Pro"]);
  assert.deepEqual(names("GPT-6.2 Sol"), []);
  slider.attrs["aria-valuetext"] = "High";
  assert.deepEqual(names("GPT-6.3 Pro"), []);
  slider.list = { options: [{ label: "High", value: "4" }, { label: "Medium", value: "3" }] };
  assert.deepEqual(names("GPT-6.2 Sol"), ["Medium", "High"]);
  slider.attrs["aria-valuetext"] = "Ultra";
  assert.deepEqual(names("GPT-6.3 Pro"), [], "a stale datalist cannot select the wrong level");
});
