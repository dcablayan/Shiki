const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const test = require("node:test");

const source = fs.readFileSync(require.resolve("../content.js"), "utf8");
const adaptersSource = fs.readFileSync(require.resolve("../provider-adapters.js"), "utf8");
function section(from, to) {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start);
  assert.ok(start >= 0 && end > start, from);
  return source.slice(start, end);
}
function row(label, { disabled = false, description = "", role = "option" } = {}) {
  const attrs = { role, "aria-disabled": disabled ? "true" : "false" };
  return {
    textContent: label + description,
    innerText: description ? `${label}\n${description}` : label,
    children: [],
    getAttribute: (name) => attrs[name] || null,
    querySelector: () => null,
    matches: () => false
  };
}
function contextFor(providerName = "Claude") {
  const context = vm.createContext({});
  vm.runInContext(adaptersSource, context);
  Object.assign(context, {
    ADAPTERS: context.ShikiProviderAdapters,
    provider: () => ({ ...context.ShikiProviderAdapters.PROVIDERS[providerName], name: providerName }),
    location: { hostname: "fixture.test" },
    document: { getElementById: () => null, querySelectorAll: () => [], hidden: false },
    surfaceOptionText: (value) => String(value || "").replace(/\s+/g, " ").trim(),
    cleanText: (value) => String(value || "").replace(/\s+/g, " ").trim(),
    normOption: (value) => String(value || "").toLowerCase().replace(/[^a-z0-9.]/g, ""),
    isElementVisible: () => true,
    isMenuSurfaceElement: () => true,
    window: { setTimeout: (callback) => callback() }
  });
  vm.runInContext(section("  function isNativeModelRow(", "  function baseCapabilities()"), context);
  vm.runInContext(section("  function findMatchingOption(", "  async function switchModel("), context);
  return context;
}

test("native discovery preserves unknown names and excludes descriptions and navigation", () => {
  const ctx = contextFor();
  const options = [row("Lyric 6.2", { description: "Compare with GPT-99" }), row("Lyric 6.2 Mini"), row("More models"), row("High")];
  assert.deepEqual(Array.from(ctx.dynamicSurfaceOptions("Claude", options)), ["Lyric 6.2", "Lyric 6.2 Mini"]);
});

test("ChatGPT hides locked, promotional and inactive limited models and cannot select their descendants", () => {
  const ctx = contextFor("ChatGPT");
  const disabled = row("GPT Ada", { disabled: true });
  const locked = row("GPT Ada", { description: "Upgrade to access" });
  const icon = row("GPT-Ada");
  icon.querySelector = (selector) => selector.includes("lock") ? {} : null;
  const child = row("GPT Ada");
  child.closest = (selector) => selector.startsWith("button,") ? locked : null;
  const options = [disabled, locked, icon, child, row("GPT Ada (locked)"), row("GPT-6.3 Pro")];
  ctx.menuOptions = () => options;
  assert.deepEqual(Array.from(ctx.dynamicSurfaceOptions("ChatGPT", options)), ["GPT-6.3 Pro"]);
  assert.equal(ctx.findMatchingOption("GPT Ada"), null);
  const enabled = row("GPT-Ada", { role: "menuitemradio" });
  options.push(enabled);
  assert.deepEqual(Array.from(ctx.dynamicSurfaceOptions("ChatGPT", options)), ["GPT-6.3 Pro", "GPT Ada"]);
  assert.equal(ctx.findMatchingOption("GPT Ada"), enabled);
});

test("a limited ChatGPT option must still belong to the same account and remain enabled before activation", async () => {
  const ctx = contextFor("ChatGPT");
  const enabled = row("GPT Ada");
  let options = [enabled];
  let account = "first";
  let onWait = () => {};
  Object.assign(ctx, {
    livePickerScope: "first", samePickerScope: (scope) => scope === account,
    menuOptions: () => options, waitForDom: async () => onWait(), detectedCapabilities: { models: ["GPT Ada"] }
  });
  const confirm = () => ctx.confirmLimitedRow("GPT Ada", enabled, Infinity, new Set());
  assert.equal(await confirm(), true);
  onWait = () => { enabled.disabled = true; };
  assert.equal(await confirm(), false);
  enabled.disabled = false;
  onWait = () => { options = [row("GPT Ada")]; };
  assert.equal(await confirm(), false);
  options = [enabled];
  onWait = () => { account = "second"; };
  assert.equal(await confirm(), false);
  account = "first";
  onWait = () => { ctx.detectedCapabilities.models = []; };
  assert.equal(await confirm(), false);
});

test("ChatGPT matches a standalone Pro effort separately from both short Pro model rows", () => {
  const ctx = contextFor("ChatGPT");
  const options = ["6 Pro", "6.3", "6.3 Pro", "Extra High", "Ultra", "Pro"].map((label) => row(label));
  ctx.menuOptions = () => options;
  assert.equal(ctx.findMatchingOption("GPT-6.3 Pro"), options[2]);
  assert.equal(ctx.findMatchingOption("GPT-6 Pro"), options[0]);
  assert.equal(ctx.findMatchingOption("Pro", "effort"), options[5]);
  assert.equal(ctx.findMatchingOption("XHigh", "effort"), options[3]);
  options.pop();
  assert.equal(ctx.findMatchingOption("Pro", "effort"), null);
  assert.equal(ctx.findMatchingOption("High", "effort"), null);
});

test("Gemini reads model sublabels, skips locked rows and ignores the sign-in action", () => {
  const ctx = contextFor("Gemini");
  const auto = row("Auto", { description: "Adapts to your needs", role: "menuitemradio" });
  const helium = row("Everyday help", { description: "Helium", role: "menuitemradio" });
  const neon = row("Deeper analysis", { description: "Neon", role: "menuitemradio", disabled: true });
  const carbon = row("Code & complex work", { description: "Carbon", role: "menuitemradio", disabled: true });
  const signIn = row("Sign in", { description: "Get more access", role: "menuitem" });
  const options = [auto, helium, neon, carbon, signIn];
  ctx.menuOptions = () => options;
  assert.deepEqual(Array.from(ctx.dynamicSurfaceOptions("Gemini", options)), ["Auto", "Helium"]);
  assert.equal(ctx.findMatchingOption("Helium"), helium);
  assert.equal(ctx.findMatchingOption("Neon"), null);
  assert.equal(ctx.findMatchingOption("Everyday help"), null);
});

test("Kimi uses menuitemradio leaves in the main, More models and effort menus", () => {
  const ctx = contextFor("Kimi");
  ctx.location.hostname = "www.kimi.com";
  const options = ["K3.1 Pro", "K3.2 Flash", "Instant", "K3", "K2.8 Preview", "Standard", "High"]
    .map((name) => row(name, { role: "menuitemradio" }));
  const parent = row("Thinking effort", { role: "menuitem", description: "High" });
  ctx.menuOptions = () => [parent, ...options];
  assert.deepEqual(Array.from(ctx.dynamicSurfaceOptions("Kimi", ctx.menuOptions())),
    ["K3.1 Pro", "K3.2 Flash", "Instant", "K3", "K2.8 Preview"]);
  for (const option of options.slice(0, 5)) assert.equal(ctx.findMatchingOption(option.innerText), option);
  assert.equal(ctx.findMatchingOption("K2.8"), null);
  assert.equal(ctx.findMatchingOption("High", "effort"), options.at(-1));
  assert.equal(ctx.ADAPTERS.isCapabilitySubmenu("effort", "Thinking effortHigh", true), true);
});

test("model selection picks the exact native sibling and never clicks disabled options", () => {
  const ctx = contextFor("ChatGPT");
  const base = row("GPT-7 Nebula");
  const mini = row("GPT-7 Nebula Mini");
  const disabled = row("GPT-7 Nebula", { disabled: true });
  ctx.menuOptions = () => [mini, disabled, base];
  assert.equal(ctx.findMatchingOption("GPT-7 Nebula"), base);
  ctx.menuOptions = () => [mini, disabled];
  assert.equal(ctx.findMatchingOption("GPT-7 Nebula"), null);
  assert.equal(ctx.modelLabelsMatch("GPT-7 Nebula", "GPT-7 Nebula Mini"), false);
  const disabledChild = row("GPT-7 Nebula");
  disabledChild.closest = () => disabled;
  ctx.menuOptions = () => [disabledChild];
  assert.equal(ctx.findMatchingOption("GPT-7 Nebula"), null);
  assert.deepEqual(Array.from(ctx.dynamicSurfaceOptions("ChatGPT", [disabledChild, disabled])), []);
  ctx.location.hostname = "www.kimi.com";
  ctx.document.querySelectorAll = () => [disabledChild, disabled];
  assert.equal(ctx.findMatchingOption("GPT-7 Nebula"), null, "custom Kimi candidates retain disabled-ancestor filtering");
});

test("an unknown current model can open its own nested native model list", () => {
  const ctx = contextFor();
  const modelSubmenu = row("Lyric 6.2");
  const toolsSubmenu = row("Tools");
  for (const element of [modelSubmenu, toolsSubmenu]) {
    const original = element.getAttribute;
    element.getAttribute = (name) => name === "aria-haspopup" ? "menu" : original(name);
  }
  ctx.extractModel = () => ({ label: "Lyric 6.2" });
  ctx.menuOptions = () => [toolsSubmenu, modelSubmenu];
  vm.runInContext(section("  function modelSubmenuTrigger()", "  function findMatchingOption("), ctx);
  assert.equal(ctx.modelSubmenuTrigger(), modelSubmenu);
  const moreModels = row("More models", { role: "" });
  ctx.menuOptions = () => [toolsSubmenu, moreModels];
  assert.equal(ctx.modelSubmenuTrigger(), moreModels, "Claude navigation rows need not expose aria-haspopup");
});

test("visible-tab heartbeat refreshes expired capabilities without switching models", () => {
  const ctx = contextFor();
  let heartbeat;
  let now = 500000;
  let scans = 0;
  Object.assign(ctx, {
    Date: { now: () => now }, stopSync: () => {}, postState: () => {}, startObserver: () => {},
    syncTimer: 0, SYNC_INTERVAL_MS: 1500, CAPABILITY_REFRESH_MS: 300000,
    lastCapabilityScan: 450000, liveCapabilityScanStarted: true, modelSwitchInProgress: false,
    discoverCapabilities: () => { scans += 1; },
    switchModel: () => { throw new Error("Refresh must never select a model"); }
  });
  ctx.window.setInterval = (callback) => { heartbeat = callback; return 1; };
  vm.runInContext(section("  function startSync()", "  function stopSync()"), ctx);
  ctx.startSync();
  heartbeat();
  assert.equal(scans, 0);
  now += 300000;
  heartbeat();
  assert.equal(scans, 1);
  ctx.modelSwitchInProgress = true;
  heartbeat();
  assert.equal(scans, 1, "a refresh cannot interfere with the user's pending selection");
});

test("changing models immediately drops the previous model's reasoning evidence", () => {
  const ctx = contextFor();
  ctx.detectedCapabilities = { effortModel: "Sonnet 5.5", efforts: ["High"], toggles: ["Extended"], toggleStates: { Extended: true }, effortsVerified: true, togglesVerified: true };
  ctx.lastCapabilityScan = 123;
  vm.runInContext(section("  function invalidateModelDependentCapabilities(", "  function stateFromPage()"), ctx);
  ctx.invalidateModelDependentCapabilities("Lyric 6.2");
  assert.deepEqual(Array.from(ctx.detectedCapabilities.efforts), []);
  assert.deepEqual(Array.from(ctx.detectedCapabilities.toggles), []);
  assert.equal(ctx.detectedCapabilities.effortsVerified, false);
  assert.equal(ctx.detectedCapabilities.togglesVerified, false);
  assert.equal(ctx.detectedCapabilities.effortModel, "Lyric 6.2");
  assert.equal(ctx.lastCapabilityScan, 0);
});

test("structured visible names outrank descriptive ARIA names and role-less rows retain new families", () => {
  const ctx = contextFor();
  const decorated = row("Opus 5.5 Max");
  decorated.children = [{ textContent: "Opus 5.5" }, { textContent: "Max" }];
  const originalGetAttribute = decorated.getAttribute;
  decorated.getAttribute = (name) => name === "aria-label" ? "Claude Opus 5.5 New, best for complex work" : originalGetAttribute(name);
  assert.equal(ctx.nativeOptionLabel(decorated), "Opus 5.5");
  ctx.menuOptions = () => [decorated];
  assert.equal(ctx.findMatchingOption("Opus 5.5"), decorated);
  decorated.children = [
    { textContent: "Opus 5.5Max", children: [{ textContent: "Opus 5.5" }, { textContent: "Max" }] },
    { textContent: "Best for complex work" }
  ];
  assert.equal(ctx.nativeOptionLabel(decorated), "Opus 5.5", "nested heading groups separate labels from plan badges");
  decorated.getAttribute = originalGetAttribute;
  assert.equal(ctx.nativeOptionLabel(decorated), "Opus 5.5", "nested heading groups also work without an ARIA label");
  const roleless = row("Lyric 6.2 Best for everyday work", { role: "" });
  roleless.children = [{ textContent: "Lyric 6.2" }, { textContent: "Best for everyday work" }];
  ctx.window.getComputedStyle = () => ({ cursor: "pointer" });
  assert.deepEqual(Array.from(ctx.dynamicSurfaceOptions("Claude", [roleless])), ["Lyric 6.2"]);
});

test("model verification requires observed state and accepts a later confirmed update", async () => {
  const ctx = contextFor();
  assert.equal(await ctx.verifySwitchApplied(() => null, [1, 2], false), false);
  assert.equal(await ctx.verifySwitchApplied(() => false, [1, 2], false), false);
  let checks = 0;
  assert.equal(await ctx.verifySwitchApplied(() => ++checks === 2, [1, 2], false), true);
});

test("Claude effort selection maps native Extra to Extra High without confusing High", () => {
  const ctx = contextFor("Claude");
  const extra = row("Extra");
  const high = row("High");
  ctx.menuOptions = () => [high, extra];
  assert.equal(ctx.findMatchingOption("Extra High", "effort"), extra);
  assert.equal(ctx.findMatchingOption("Extra", "effort"), extra);
  assert.equal(ctx.findMatchingOption("High", "effort"), high);
  const full = row("Extra High");
  ctx.menuOptions = () => [full];
  assert.equal(ctx.findMatchingOption("Extra", "effort"), full, "the alias also resolves in the opposite direction");
});

test("fresh scans replace disappeared options, reject unrelated text, and cancel safely for a native handoff", async () => {
  const ctx = contextFor();
  const extra = row("Extra");
  const extraAttribute = extra.getAttribute;
  extra.getAttribute = (name) => name === "aria-label" ? "Extra" : extraAttribute(name);
  let options = [row("Lyric 6.2"), row("Nebula 7 Max"), row("Sonnet 5.5"), extra];
  const unrelated = row("Account Nebula 99");
  let opened = false;
  const trigger = { click: () => { opened = !opened; }, getAttribute: () => null };
  Object.assign(ctx, {
    capabilityScanPromise: null, modelSwitchInProgress: false, detectedCapabilities: null,
    nativeProbeAllowed: () => true, nativeInteractionEpoch: 0, nativeScanTrigger: null,
    initialCapabilityScanComplete: false, PAGE_START: Date.now(), STARTUP_TIMEOUT_MS: 8000,
    refreshStartupState: () => {}, waitForPrimaryOptions: async () => true,
    observedStartupIdentity: () => null,
    lastCapabilityScan: 0, CAPABILITY_REFRESH_MS: 300000, CAPABILITY_SCHEMA_VERSION: ctx.ADAPTERS.CAPABILITY_SCHEMA_VERSION,
    EXTENSION_VERSION: "test", CAPABILITIES_KEY: "capabilities", earlyScanRetries: 0, capabilityErrorRetries: 0,
    cacheStats: { hits: 0, misses: 0, invalidations: 0 },
    isSupportedRoute: () => true, detectGenerating: () => false,
    extractModel: () => ({ label: "Sonnet 5.5" }), modelSelectors: () => ["model"], effortSelectors: () => [],
    safeQuery: () => trigger, inlinePrimaryControl: () => null, capabilityHintTexts: () => ["Claude Opus 99"],
    menuSurfaceElements: () => [unrelated, ...(opened ? options : [])],
    surfaceToggleEntries: () => [], surfaceControlEntries: () => [], inlineControlTexts: () => [],
    concealNativeControls: () => {}, revealNativeControls: () => {},
    waitForSurface: async () => true, waitForDom: async () => {}, hoverOpen: () => {},
    captureMenuPages: async (capture) => { capture(); return true; },
    closeCapabilitySurface: async () => { opened = false; },
    routeFamily: () => "chat", findVoiceControl: () => null, postState: () => {},
    chrome: { runtime: { lastError: { message: "Access to storage is not allowed from this context." } } },
    capabilityStorage: { get: (_defaults, callback) => callback(undefined), set: (_value, callback) => callback() },
    baseCapabilities: () => { throw new Error("Unexpected scan failure"); }
  });
  vm.runInContext(section("  function readCapabilityCache(", "  // Routes on supported hosts"), ctx);
  vm.runInContext(section("  async function discoverCapabilities(", "  function stateFromPage()"), ctx);
  ctx.detectedCapabilities = { scanned: true, models: ["Retired 4"] };
  ctx.lastCapabilityScan = Date.now();
  const first = await ctx.discoverCapabilities(false);
  assert.deepEqual(Array.from(first.models), ["Sonnet 5.5", "Lyric 6.2", "Nebula 7 Max"]);
  assert.deepEqual(Array.from(first.efforts), ["Medium", "Extra High"], "native Extra remains an effort despite duplicate ARIA, while model suffix Max is not one");
  assert.equal(first.modelsVerified, true);
  options = [row("Lyric 6.3"), row("Sonnet 5.5")];
  const second = await ctx.discoverCapabilities(true);
  assert.deepEqual(Array.from(second.models), ["Sonnet 5.5", "Lyric 6.3"]);
  assert.equal(ctx.ADAPTERS.liveOptionStatus(second, "models", "Lyric 6.2"), "unverified");
  let release;
  let laterClicks = 0;
  trigger.click = () => { laterClicks += 1; opened = !opened; };
  ctx.nativePassthrough = "";
  ctx.nativeProbeAllowed = (epoch = ctx.nativeInteractionEpoch) => !ctx.nativePassthrough && epoch === ctx.nativeInteractionEpoch;
  ctx.waitForSurface = () => new Promise(resolve => { release = resolve; });
  const pending = ctx.discoverCapabilities(true);
  ctx.nativePassthrough = "voice";
  ctx.nativeInteractionEpoch += 1;
  release(false);
  assert.equal(await pending, second, "cancellation preserves the last verified snapshot");
  assert.equal(laterClicks, 1, "no hover/reopening/selection follows the cancelled await");
  assert.equal(ctx.capabilityErrorRetries, 0, "native handoff is not a scan error");
  assert.equal(await ctx.discoverCapabilities(true), second, "even forced scans stay paused during native voice");
  assert.equal(laterClicks, 1);
});
