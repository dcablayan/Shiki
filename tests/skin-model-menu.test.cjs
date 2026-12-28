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

// Model the DOM operations used by the real menu and its keyboard listener.
// Layout, scrolling, and native button activation are checked in the browser.
class Element {
  constructor(tag, document) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = document;
    this.children = [];
    this.parentElement = null;
    this.attributes = {};
    this.listeners = {};
    this.style = {};
    this.hidden = false;
    this.disabled = false;
    this.value = "";
  }
  get isConnected() { return this.ownerDocument.body.contains(this); }
  get firstElementChild() { return this.children[0] || null; }
  set textContent(value) { this.value = String(value); this.children = []; }
  get textContent() { return this.value + this.children.map((child) => child.textContent).join(""); }
  appendChild(child) { child.remove(); child.parentElement = this; this.children.push(child); return child; }
  remove() {
    if (this.parentElement) this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1);
    this.parentElement = null;
  }
  contains(element) { return this === element || this.children.some((child) => child.contains(element)); }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  querySelectorAll(selector) {
    assert.equal(selector, "button:not(:disabled)");
    return this.children.flatMap((child) => [
      ...(child.tagName === "BUTTON" && !child.disabled ? [child] : []),
      ...child.querySelectorAll(selector)
    ]);
  }
  closest(selector) {
    assert.equal(selector, "[hidden]");
    for (let node = this; node; node = node.parentElement) if (node.hidden) return node;
    return null;
  }
  addEventListener(type, listener) { (this.listeners[type] ||= []).push(listener); }
  focus() { this.ownerDocument.activeElement = this; }
  scrollIntoView() { this.ownerDocument.scrolledElement = this; }
  click() {
    assert.equal(this.disabled, false, "A disabled option cannot be activated");
    assert.equal(this.closest("[hidden]"), null, "A collapsed option cannot be activated");
    for (const listener of this.listeners.click || []) listener({ target: this, stopPropagation() {} });
  }
}

function harness() {
  const listeners = {};
  const document = {
    createElement: (tag) => new Element(tag, document),
    addEventListener: (type, listener) => { listeners[type] = listener; }
  };
  document.body = document.createElement("body");
  const titleRow = document.body.appendChild(document.createElement("div"));
  const trigger = titleRow.appendChild(document.createElement("button"));
  trigger.setAttribute("aria-label", "Select model");
  trigger.focus();
  const context = vm.createContext({ document, titleRow, openMenuEl: null, openMenuTrigger: null, t: (key) => key });
  vm.runInContext(adapterSource, context, { filename: "provider-adapters.js" });
  for (const name of ["closeMenu", "visibleMenuButtons", "openMenu"]) vm.runInContext(functionSource(name), context, { filename: `skin.${name}.js` });
  const keyStart = source.indexOf('  document.addEventListener("keydown",');
  const keyEnd = source.indexOf("\n  if (promptLine)", keyStart);
  assert.ok(keyStart >= 0 && keyEnd > keyStart, "Production menu keyboard listener is available");
  vm.runInContext(source.slice(keyStart, keyEnd), context, { filename: "skin.menu-keyboard.js" });
  const selected = [];
  const open = (sections, active = "Opus 5.5") => {
    trigger.focus();
    context.openMenu("left", sections, (label) => label === active, (label) => selected.push(label));
    return context.openMenuEl;
  };
  const buttons = () => Array.from(context.visibleMenuButtons(context.openMenuEl));
  const labels = () => buttons().map((button) => button.children[0].textContent);
  const press = (key) => {
    let prevented = false;
    listeners.keydown({ key, target: document.activeElement, preventDefault() { prevented = true; } });
    return prevented;
  };
  const modelSections = (labels, active) => {
    const groups = context.ShikiProviderAdapters.groupModelChoices("Claude", labels, active);
    return [{ title: "", items: groups.current }, { title: "Older models", items: groups.older, collapsed: true }];
  };
  return { context, document, titleRow, trigger, selected, open, buttons, labels, press, modelSections };
}

const sections = [
  { title: "", items: ["Opus 5.5", "Haiku 5.5"] },
  { title: "Older models", items: ["Opus 4.8", { label: "Opus 3", disabled: true }], collapsed: true }
];

test("a picker with no choices cannot create or focus an empty menu", () => {
  const ui = harness();
  for (const empty of [[], [{ items: [] }, { collapsed: true, items: [] }]]) {
    assert.equal(ui.open(empty), null);
    assert.equal(ui.document.activeElement, ui.trigger);
    assert.notEqual(ui.trigger.getAttribute("aria-expanded"), "true");
  }
});

test("collapsed older models are absent from keyboard navigation until disclosure expands", () => {
  const ui = harness();
  const menu = ui.open(sections);
  const disclosure = ui.buttons().at(-1);
  assert.deepEqual(ui.labels(), ["Opus 5.5", "Haiku 5.5", "Older models"]);
  assert.equal(ui.document.activeElement.textContent, "Opus 5.5");
  assert.equal(ui.press("End"), true);
  assert.equal(ui.document.activeElement, disclosure);
  ui.press("ArrowDown");
  assert.equal(ui.document.activeElement.textContent, "Opus 5.5", "Navigation wraps without entering the hidden group");
  disclosure.click();
  assert.equal(ui.context.openMenuEl, menu, "Disclosure retains the open picker");
  assert.equal(disclosure.getAttribute("aria-expanded"), "true");
  assert.deepEqual(ui.labels(), ["Opus 5.5", "Haiku 5.5", "Older models", "Opus 4.8"]);
  assert.deepEqual(ui.selected, [], "Expanding cannot initiate a model switch");
  assert.equal(ui.document.activeElement, disclosure);
  assert.equal(ui.document.scrolledElement.textContent, "Opus 4.8", "Expanding exposes the first revealed row even when the disclosure was at the menu bottom");
  ui.press("ArrowDown");
  assert.equal(ui.document.activeElement.textContent, "Opus 4.8");
  ui.press("End");
  assert.equal(ui.document.activeElement.textContent, "Opus 4.8", "Disabled historical choices remain outside navigation");
  disclosure.click();
  assert.equal(disclosure.getAttribute("aria-expanded"), "false");
  assert.equal(ui.document.activeElement, disclosure);
  assert.equal(ui.document.scrolledElement, disclosure, "Collapsing keeps the focused disclosure visible");
  assert.deepEqual(ui.labels(), ["Opus 5.5", "Haiku 5.5", "Older models"]);
  assert.deepEqual(ui.selected, []);
});

test("choosing an expanded older model selects once, closes the picker, and restores trigger focus", () => {
  const ui = harness();
  const menu = ui.open(sections);
  ui.buttons().at(-1).click();
  ui.buttons().find((button) => button.textContent === "Opus 4.8").click();
  assert.deepEqual(ui.selected, ["Opus 4.8"]);
  assert.equal(ui.context.openMenuEl, null);
  assert.equal(menu.isConnected, false);
  assert.equal(ui.document.activeElement, ui.trigger);
  assert.equal(ui.trigger.getAttribute("aria-expanded"), "false");
  ui.open(sections, "Opus 4.8");
  assert.deepEqual(ui.labels(), ["Opus 5.5", "Haiku 5.5", "Older models"], "Each newly opened disclosure starts collapsed");
});

test("a selected older model remains checked and focused above the collapsed group", () => {
  const ui = harness();
  const active = "Opus 4.8";
  ui.open(ui.modelSections(["Opus 5.5", "Haiku 5.5", active, "Opus 4.7"], active), active);
  assert.deepEqual(ui.labels(), ["Opus 5.5", "Haiku 5.5", "Opus 4.8", "Older models"]);
  assert.equal(ui.document.activeElement.textContent, active);
  assert.equal(ui.document.activeElement.getAttribute("aria-checked"), "true");
  ui.buttons().at(-1).click();
  assert.deepEqual(ui.labels(), ["Opus 5.5", "Haiku 5.5", "Opus 4.8", "Older models", "Opus 4.7"]);
  assert.equal(ui.buttons().filter((button) => button.textContent === active).length, 1, "The active model is not duplicated in Older models");
});

test("flat reasoning menus retain checked focus, arrow navigation, selection, and Escape dismissal", () => {
  const ui = harness();
  ui.open(["Low", "Medium", "High"], "Medium");
  assert.deepEqual(ui.labels(), ["Low", "Medium", "High"]);
  assert.equal(ui.document.activeElement.textContent, "Medium");
  assert.equal(ui.document.activeElement.getAttribute("aria-checked"), "true");
  ui.press("Home");
  ui.press("ArrowUp");
  assert.equal(ui.document.activeElement.textContent, "High");
  ui.document.activeElement.click();
  assert.deepEqual(ui.selected, ["High"]);
  assert.equal(ui.document.activeElement, ui.trigger);
  ui.open(["Low", "Medium", "High"], "High");
  assert.equal(ui.press("Escape"), true);
  assert.equal(ui.context.openMenuEl, null);
  assert.equal(ui.document.activeElement, ui.trigger);
  assert.deepEqual(ui.selected, ["High"], "Dismissal does not change the selected reasoning level");
});
