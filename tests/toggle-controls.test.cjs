const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("all Docs-style toggle entry points use the shared stored preference", () => {
  const popup = read("popup.js");
  const skin = read("skin.js");
  const background = read("background.js");
  const content = read("content.js");

  assert.match(popup, /const STORAGE_KEY = "shikiDocsSkinEnabled"/);
  assert.match(popup, /chrome\.storage\.local\.set\(\{ \[STORAGE_KEY\]: enabled \}\)/);
  assert.match(popup, /lastFocusedWindow: true/);
  assert.match(skin, /chrome\.storage\.local\.set\(\{ \[ENABLED_STORAGE_KEY\]: false \}\)/);
  assert.match(background, /async function toggleStoredState\(\)/);
  assert.match(background, /await toggleStoredState\(\)/);
  assert.match(content, /frame\.style\.setProperty\("display", "none", "important"\)/);
  assert.match(content, /frame\.style\.removeProperty\("display"\)/);
});

test("the suggested shortcut avoids Chrome's bookmark-all-tabs binding", () => {
  const manifest = JSON.parse(read("manifest.json"));
  assert.equal(manifest.version, "1.6.0");
  assert.equal(manifest.commands["toggle-skin"].suggested_key.default, "Alt+Shift+D");
  assert.equal(manifest.commands["toggle-skin"].suggested_key.mac, "Alt+Shift+D");
});

test("surface switching is wired end to end", () => {
  const content = read("content.js");
  const skin = read("skin.js");
  assert.match(content, /message\.type === "select-surface"/);
  assert.match(content, /function switchSurface\(/);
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
