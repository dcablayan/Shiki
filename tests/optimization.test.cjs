const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const runtimeFiles = [
  "background.js", "provider-adapters.js", "i18n.js", "chatgpt-controls.js", "meet-skin.js", "content.js", "skin.js", "popup.js", "shield.js", "library.js", "shield.css", "library.css",
  "index.html", "popup.html", "manifest.json"
];

function bytesAt(base, files) {
  return files.reduce((total, file) => total + fs.statSync(path.join(base, file)).size, 0);
}

test("optimized stage is materially smaller and remains loadable", () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "shiki-optimized-"));
  const stage = path.join(temp, "stage");
  fs.mkdirSync(stage, { recursive: true });
  try {
    const result = spawnSync(process.execPath, [path.join(root, "scripts/optimize-webstore.mjs"), root, stage], {
      cwd: root,
      encoding: "utf8"
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);

    const sourceBytes = bytesAt(root, runtimeFiles);
    const optimizedBytes = bytesAt(stage, runtimeFiles);
    assert.ok(optimizedBytes < sourceBytes * 0.65, `${optimizedBytes} should be at least 35% below ${sourceBytes}`);
    assert.deepEqual(
      JSON.parse(fs.readFileSync(path.join(stage, "manifest.json"), "utf8")),
      JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"))
    );

    for (const file of runtimeFiles.filter((file) => file.endsWith(".js"))) {
      const syntax = spawnSync(process.execPath, ["--check", path.join(stage, file)], { encoding: "utf8" });
      assert.equal(syntax.status, 0, `${file}: ${syntax.stderr}`);
      assert.doesNotMatch(fs.readFileSync(path.join(stage, file), "utf8"), /sourceMappingURL/);
    }

    const locales = fs.readdirSync(path.join(root, "_locales"));
    locales.forEach((locale) => {
      assert.deepEqual(
        JSON.parse(fs.readFileSync(path.join(stage, "_locales", locale, "messages.json"), "utf8")),
        JSON.parse(fs.readFileSync(path.join(root, "_locales", locale, "messages.json"), "utf8"))
      );
    });
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test("runtime avoids unchanged work and pauses background mirroring", () => {
  const content = fs.readFileSync(path.join(root, "content.js"), "utf8");
  const skin = fs.readFileSync(path.join(root, "skin.js"), "utf8");
  assert.match(content, /sameState\(lastPostedState, state\)/);
  assert.match(content, /document\.addEventListener\("visibilitychange"/);
  assert.match(content, /postState\(true, page\)/);
  assert.match(skin, /renderKey === lastConversationRenderKey/);
  assert.match(skin, /selectionKey !== lastSelectedConversationKey/);
});

test("provider control handoffs stay visually behind the Shiki workspace", () => {
  const content = fs.readFileSync(path.join(root, "content.js"), "utf8");
  assert.match(content, /shiki-native-control-suppressed/);
  assert.match(content, /concealNativeControls\(\)/);
  assert.match(content, /settleNativeControlInteraction\(trigger\)/);
  assert.match(content, /opacity:\s*0\s*!important/);
  assert.match(content, /root\.querySelectorAll\("\*"\)/);
  assert.match(content, /elements\.slice\(\)\.forEach\(\(seed\) =>/);
  assert.match(content, /accountPlan\.confidence === "high" \? accountPlan : inferredPlan/);
  assert.match(content, /accountMarkerPattern/);
  assert.match(content, /explicitPlans\.push\(`\$\{tier\} plan`\)/);
  assert.match(content, /function menuOptions\(\)\s*\{\s*return menuSurfaceElements\(\);/);
  assert.match(content, /\.n-popover__content\.models-popover/);
  assert.match(content, /\.n-popover__content\.effort-popover/);
  assert.match(content, /\.models-popover \.model-item/);
  assert.match(content, /\.effort-popover \.effort-option/);
  assert.match(content, /function dialogContainsCapabilityOptions\(/);
  assert.match(content, /waitForSurface\(maxMs = 900, baseline = null\)/);
  assert.match(content, /new Set\(menuSurfaceElements\(\)\)/);
  assert.match(content, /baseline\.sawRemoval/);
  assert.match(content, /function captureMenuPages\(/);
  assert.match(content, /surfaceOptionText\(el\.textContent/);
  assert.match(content, /modelsVerified/);
  assert.match(content, /effortsVerified/);
  assert.match(content, /modelSelectors\(\)\.map\(safeQuery\)\.find\(\(el\) => isElementVisible\(el\)\)/);
  assert.match(content, /effortSelectors\(\)\.map\(safeQuery\)\.find\(\(el\) => isElementVisible\(el\)\)/);
  assert.match(content, /\.qwen-select-thinking-label/);
  assert.match(content, /button\[aria-haspopup="menu"\]\[aria-pressed\]/);
  assert.match(content, /\[class\*="chat-input-row"\] button\[aria-haspopup="menu"\]/);
  assert.match(content, /function inlinePrimaryControl\(\)/);
  assert.match(content, /secondaryControlSeparate/);
  assert.match(content, /function surfaceControlEntries\(\)/);
  assert.match(content, /\.ant-select-dropdown/);
  // Selection's asynchronous cleanup and hydration behavior are exercised in
  // content-startup.test.cjs rather than coupled to its former callback layout.

  const skin = fs.readFileSync(path.join(root, "skin.js"), "utf8");
  const modelAction = skin.slice(skin.indexOf('if (action === "select-model")'), skin.indexOf('if (action === "select-effort")'));
  const effortAction = skin.slice(skin.indexOf('if (action === "select-effort")'), skin.indexOf('if (action === "switch-conversation")'));
  assert.doesNotMatch(modelAction, /discover-capabilities/);
  assert.doesNotMatch(effortAction, /discover-capabilities/);
});

test("build dependency and archive settings are pinned and reproducible", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.match(pkg.devDependencies.esbuild, /^\d+\.\d+\.\d+$/);
  const build = fs.readFileSync(path.join(root, "scripts/package-webstore.sh"), "utf8");
  assert.match(build, /touch -t 198001010000/);
  assert.match(build, /LC_ALL=C sort/);
  assert.match(build, /zip -X -9 -D/);
});
