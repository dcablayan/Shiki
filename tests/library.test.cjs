const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = name => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
const library = source("library.js");
const shield = source("shield.js");
const section = (file, start, end) => {
  const pos = file.indexOf(start);
  const stop = file.indexOf(end, pos + start.length);
  assert.ok(pos >= 0 && stop > pos);
  return file.slice(pos, stop);
};

const display = vm.runInNewContext(section(library, "function visibleMessages", "function setExpanded") + "\nvisibleMessages");
const question = Object.freeze({ author: "user", text: "Question" });
const reply = Object.freeze({ author: "assistant", text: "First\n\nSecond\n\nGrowing" });
const turns = Object.freeze([question, reply]);

test("live and completed responses preserve the original rich transcript", () => {
  assert.equal(display(turns, "live", true), turns);
  for (const mode of ["paragraph", "instant", "manual"]) assert.equal(display(turns, mode, false), turns);
});

test("instant and manual display withhold the growing assistant turn only", () => {
  for (const mode of ["instant", "manual"]) {
    const result = display(turns, mode, true);
    assert.deepEqual(result, [question]);
    const pending = [question];
    assert.equal(display(pending, mode, true), pending);
  }
});

test("paragraph display withholds incomplete plain text", () => {
  const partial = display(turns, "paragraph", true);
  assert.equal(partial[1].text, "First\n\nSecond");
  assert.equal(display([question, { author: "assistant", text: "Changing" }], "paragraph", true).length, 1);
});

test("a partial list, table or code block cannot leak through the raw text fallback", () => {
  for (const type of ["table", "code", "list"]) {
    const blocks = Object.freeze([{ type: "p", text: "First" }, { type }]);
    const partial = display([question, { ...reply, blocks }], "paragraph", true);
    assert.equal(partial.at(-1).text, "");
    assert.deepEqual(partial.at(-1).blocks, [blocks[0]]);
    assert.equal(display([{ ...reply, blocks: [blocks[1]] }], "paragraph", true).length, 0);
  }
});

test("the early cover is scoped to the same sites as the document bridge", () => {
  const manifest = JSON.parse(source("manifest.json"));
  const early = manifest.content_scripts.find(rule => rule.run_at === "document_start");
  assert.deepEqual(early.matches, manifest.host_permissions);
  assert.deepEqual(early.css, ["shield.css"]);
  assert.deepEqual(early.js, ["shield.js"]);
  assert.deepEqual(manifest.permissions, ["storage"]);
});

function page(pathname, preferences = {}) {
  const classes = new Set();
  const observers = [];
  const context = vm.createContext({
    location: { pathname },
    document: {
      title: "Provider title",
      documentElement: { classList: {
        add: name => classes.add(name), remove: name => classes.delete(name), contains: name => classes.has(name)
      } },
      head: {}
    },
    MutationObserver: class {
      constructor(listener) { observers.push(listener); }
      observe() {}
      disconnect() {}
    },
    chrome: {
      runtime: {},
      i18n: { getMessage: () => "Untitled document" },
      storage: { local: { get: (defaults, done) => done({ ...defaults, ...preferences }) } }
    },
    setTimeout: () => 1, clearTimeout() {}
  });
  vm.runInContext(shield, context);
  return { api: context.ShikiPage, document: context.document, classes, mutate: () => observers.forEach(fn => fn()) };
}

test("blocked routes and disabled workspaces keep native titles and controls", () => {
  for (const route of ["/login", "/auth/callback", "/billing", "/privacy", "/help/one"]) {
    const host = page(route, { shikiLibrary: true });
    assert.equal(host.api.supported(), false);
    assert.equal(host.classes.size, 0);
    assert.equal(host.document.title, "Provider title");
  }
  assert.equal(page("/c/test", { shikiDocsSkinEnabled: false }).classes.size, 0);
});

test("library and standard private titles use independent settings", () => {
  assert.equal(page("/c/one", { shikiLibrary: true }).document.title, "Untitled document");
  assert.equal(page("/c/one", { shikiLibrary: true, shikiLibraryTitle: false, shikiPrivateTitle: true }).document.title, "Provider title");
  assert.equal(page("/c/one", { shikiLibrary: false, shikiPrivateTitle: true }).document.title, "Untitled document");
});

test("title survives page rewrites and restores the latest provider title on exit", () => {
  const host = page("/c/one", { shikiLibrary: true });
  assert.ok(host.classes.has("shiki-preparing"));
  host.api.activate(true);
  host.api.setTitle("  Lecture\n notes ");
  host.document.title = "Updated provider title";
  host.classes.clear();
  host.mutate();
  assert.ok(host.classes.has("shiki-docs-skin-active"));
  assert.equal(host.document.title, "Lecture notes");
  assert.equal(host.api.originalTitle(), "Updated provider title");
  host.api.activate(false);
  assert.equal(host.document.title, "Updated provider title");
});

test("an old fallback timer cannot undo a newer change of document", () => {
  const timers = [];
  const location = { href: "/one", assign(href) { this.href = href; } };
  const context = vm.createContext({
    location, window: { setTimeout: fn => timers.push(fn) },
    extractConversations: () => [{ id: "/one", href: "/one" }, { id: "/two", href: "/two" }],
    findConversationAnchor: () => ({}), normalizeId: href => href,
    resetHistoryState() {}, beginConversationLoad() {}, spaClick() {}
  });
  const code = source("content.js");
  const start = code.indexOf("let navigationRevision =");
  const end = code.indexOf("\n  }", code.indexOf("function switchConversation(", start));
  vm.runInContext(code.slice(start, end + 4), context);
  context.switchConversation("/two");
  location.href = "/two";
  context.switchConversation("/one");
  location.href = "/one";
  timers.forEach(fn => fn());
  assert.equal(location.href, "/one");
  context.switchConversation("/two");
  timers.at(-1)();
  assert.equal(location.href, "/two");
});
