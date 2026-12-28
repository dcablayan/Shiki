const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const source = fs.readFileSync(require.resolve('../content.js'), 'utf8');
const adapterSource = fs.readFileSync(require.resolve('../provider-adapters.js'), 'utf8');
function section(from, to) {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start);
  assert.ok(start >= 0 && end > start, from);
  return source.slice(start, end);
}
function context() {
  let now = 0;
  const ctx = vm.createContext({});
  vm.runInContext(adapterSource, ctx);
  Object.assign(ctx, {
    ADAPTERS: ctx.ShikiProviderAdapters,
    Date: { now: () => now },
    PAGE_START: 0, STARTUP_TIMEOUT_MS: 8000, MODEL_SWITCH_TIMEOUT_MS: 12000,
    initialCapabilityScanComplete: false, startupState: { status: 'waiting', reason: '' },
    startupCacheValidated: false,
    capabilityScanPromise: null, findComposer: () => null,
    extractModel: () => ({ label: 'Haiku 5.5' }), modelLabelsMatch: (wanted, actual) => wanted === actual,
    surfaceOptionText: (text) => text.trim(),
    provider: () => ({ name: 'Claude' }),
    modelSelectors: () => ['model'], safeQuery: () => null, isElementVisible: Boolean,
    menuSurfaceElements: () => [], dynamicSurfaceOptions: (_provider, elements) => elements.map(el => el.textContent).filter(text => /^(?:Opus|Haiku|Sonnet)/.test(text)),
    window: { setTimeout: () => {} },
    advance: (ms) => { now += ms; },
    waitForDom: async (ms) => { now += ms; }
  });
  vm.runInContext(section('  function refreshStartupState(', '  function concealNativeControls()'), ctx);
  return ctx;
}
function row(text) {
  return { textContent: text, getAttribute: () => null, closest: () => null };
}

test('startup requires a live scan and composer, bounds waiting, then recovers', () => {
  const ctx = context();
  ctx.detectedCapabilities = { scanned: true, modelsVerified: true };
  assert.equal(ctx.refreshStartupState().status, 'waiting', 'a cached snapshot is not live readiness');
  ctx.capabilityScanPromise = Promise.resolve();
  assert.equal(ctx.refreshStartupState().status, 'scanning');
  ctx.initialCapabilityScanComplete = true;
  assert.equal(ctx.refreshStartupState().status, 'scanning', 'composer must also hydrate');
  ctx.advance(8000);
  assert.equal(ctx.refreshStartupState().status, 'limited');
  assert.equal(ctx.startupState.reason, 'timeout');
  ctx.findComposer = () => ({});
  assert.equal(ctx.refreshStartupState().status, 'ready');
  assert.equal(ctx.startupState.reason, '');
});

test('an opening reply with a composer is readable without claiming the model picker is ready', () => {
  const ctx = context();
  assert.equal(ctx.refreshStartupState(true).status, 'waiting');
  ctx.findComposer = () => ({});
  assert.equal(ctx.refreshStartupState(true).status, 'streaming');
  assert.equal(ctx.initialCapabilityScanComplete, false);
  ctx.capabilityScanPromise = {};
  assert.equal(ctx.refreshStartupState().status, 'streaming');
  ctx.initialCapabilityScanComplete = true;
  assert.equal(ctx.refreshStartupState().status, 'ready');
});

test('a loading portal stays open until delayed actionable model rows hydrate', async () => {
  const ctx = context();
  ctx.menuSurfaceElements = () => ctx.Date.now() < 2400 ? [row('Loading…')] : [row('Haiku 5.5'), row('Opus 5.5')];
  assert.equal(await ctx.waitForPrimaryOptions('Claude'), true);
  assert.ok(ctx.Date.now() >= 2400);
  assert.ok(ctx.Date.now() <= 2480);
});

test('empty or aria-busy model menus time out instead of certifying availability', async () => {
  const ctx = context();
  const busy = row('Opus 5.5');
  busy.closest = () => ({});
  ctx.menuSurfaceElements = () => [busy];
  assert.equal(await ctx.waitForPrimaryOptions('Claude'), false);
  assert.equal(ctx.Date.now(), 3200);
});

test('a current-model submenu is usable readiness evidence before its child rows mount', async () => {
  const ctx = context();
  ctx.dynamicSurfaceOptions = () => [];
  const submenu = row('Haiku 5.5');
  submenu.getAttribute = name => name === 'aria-haspopup' ? 'menu' : null;
  ctx.menuSurfaceElements = () => [submenu];
  assert.equal(await ctx.waitForPrimaryOptions('Claude'), true);
  assert.equal(ctx.Date.now(), 0, 'a known nested model menu needs no arbitrary boot delay');
  assert.equal(await ctx.waitForPrimaryOptions('Claude', 3200, new Set([submenu])), false, 'parent rows cannot certify child-menu readiness');
});

function switchContext({ delay = 2400, missing = false, reject = false, replace = false, throws = false } = {}) {
  const ctx = context();
  let open = false;
  let openedAt = 0;
  let nativeClicks = 0;
  let model = 'Haiku 5.5';
  let scans = 0;
  let mask = 0;
  const events = [];
  const selectedRows = [];
  const trigger = {
    getAttribute: () => open ? 'true' : 'false',
    click: () => { open = !open; openedAt = ctx.Date.now(); nativeClicks += 1; }
  };
  const replacement = { ...trigger };
  const opus = row('Opus 5.5');
  const haiku = row('Haiku 5.5');
  Object.assign(ctx, {
    modelSwitchInProgress: false, lastCapabilityScan: 100, cacheStats: { invalidations: 0 },
    detectedCapabilities: { models: ['Haiku 5.5', 'Opus 5.5'] },
    notifySkin: (type, data) => events.push({ type, ...data }),
    postState: () => {},
    visibleModelTrigger: () => replace && ctx.Date.now() >= 200 ? replacement : trigger,
    menuOptions: () => !open ? [] : ctx.Date.now() - openedAt < delay ? [row('Loading…')] : missing ? [haiku] : [haiku, opus],
    concealNativeControls: () => { mask += 1; }, revealNativeControls: () => { mask -= 1; },
    closeCapabilitySurface: async () => { open = false; },
    findMatchingOption: (label) => { if (throws) throw new Error('native portal detached'); return ctx.menuOptions().find(el => el.textContent === label); },
    nativeOptionLabel: el => el.textContent,
    pressEl: el => { selectedRows.push(el.textContent); if (!reject) model = el.textContent; open = false; },
    clickModelInScrolledMenu: async () => false,
    modelSubmenuTrigger: () => null,
    hoverOpen: () => {},
    extractModel: () => ({ label: model }),
    modelLabelsMatch: (wanted, actual) => wanted === actual,
    verifySwitchApplied: async (read) => read() === true,
    discoverCapabilities: async () => { scans += 1; if (missing) ctx.detectedCapabilities = { models: ['Haiku 5.5'] }; },
    // Deadline races are pending timers; polling advances a deterministic clock.
    waitForDom: ms => ms > 4000 ? new Promise(() => {}) : (ctx.advance(ms), Promise.resolve()),
    stats: () => ({ model, nativeClicks, scans, mask, events, selectedRows })
  });
  vm.runInContext(section('  async function switchModel(', '  function switchEffort('), ctx);
  return ctx;
}

test('an immediately applied model is confirmed in under 100ms without shortening rejection deadlines', async () => {
  const ctx = switchContext({ delay: 0 });
  vm.runInContext(section('  function verifySwitchApplied(', '  // Strip the effort words'), ctx);
  const notify = ctx.notifySkin;
  let resultAt;
  ctx.notifySkin = (type, data) => {
    if (type === 'selection-result') resultAt = ctx.Date.now();
    notify(type, data);
  };
  ctx.window.setTimeout = (fn, ms) => { ctx.advance(ms); fn(); };
  await ctx.switchModel('Opus 5.5');
  assert.equal(ctx.stats().events.at(-1).ok, true);
  assert.deepEqual(ctx.stats().selectedRows, ['Opus 5.5']);
  assert.ok(resultAt < 100);
  const start = ctx.Date.now();
  assert.equal(await ctx.verifySwitchApplied(() => false, [250, 700, 1500], false), false);
  assert.equal(ctx.Date.now() - start, 1500);
});

test('model switching waits for late rows and confirms the exact native selection', async () => {
  const ctx = switchContext();
  await ctx.switchModel('Opus 5.5');
  const result = ctx.stats();
  assert.deepEqual(result.selectedRows, ['Opus 5.5']);
  assert.equal(result.nativeClicks, 1, 'the open loading portal must not be toggled closed');
  assert.equal(result.mask, 0);
  assert.equal(result.events[0].type, 'selection-pending');
  assert.equal(result.events.at(-1).ok, true);
  assert.equal(result.model, 'Opus 5.5');
});

test('model switching reacquires a trigger replaced during hydration', async () => {
  const ctx = switchContext({ delay: 800, replace: true });
  await ctx.switchModel('Opus 5.5');
  assert.equal(ctx.stats().events.at(-1).ok, true);
  assert.ok(ctx.stats().nativeClicks >= 2);
  assert.equal(ctx.stats().mask, 0);
});

test('a retired option refreshes the live list once and never selects a sibling', async () => {
  const ctx = switchContext({ delay: 0, missing: true });
  await ctx.switchModel('Opus 5.5');
  assert.equal(ctx.stats().scans, 1);
  assert.deepEqual(ctx.stats().selectedRows, []);
  assert.deepEqual(ctx.detectedCapabilities.models, ['Haiku 5.5']);
  assert.equal(ctx.stats().model, 'Haiku 5.5');
  assert.equal(ctx.stats().events.at(-1).reason, 'option-not-found');
  assert.equal(ctx.modelSwitchInProgress, false);
  assert.equal(ctx.stats().mask, 0);
  assert.ok(ctx.Date.now() <= 12000);
});

test('rejected selections and detached portals return failure and always release the mask', async () => {
  for (const scenario of [{ delay: 0, reject: true }, { delay: 0, throws: true }]) {
    const ctx = switchContext(scenario);
    await ctx.switchModel('Opus 5.5');
    assert.equal(ctx.stats().events.at(-1).ok, false);
    assert.equal(ctx.stats().model, 'Haiku 5.5');
    assert.equal(ctx.stats().mask, 0);
    assert.equal(ctx.modelSwitchInProgress, false);
  }
});

test('a stuck existing scan cannot keep a user selection pending indefinitely', async () => {
  const ctx = switchContext();
  ctx.capabilityScanPromise = new Promise(() => {});
  ctx.waitForDom = async ms => ctx.advance(ms);
  await ctx.switchModel('Opus 5.5');
  assert.equal(ctx.Date.now(), 12000);
  assert.equal(ctx.stats().nativeClicks, 0);
  assert.equal(ctx.stats().events.at(-1).ok, false);
  assert.equal(ctx.stats().events.at(-1).reason, 'scan-pending');
  assert.equal(ctx.modelSwitchInProgress, false);
});

test('cold-start session-cache denial is consumed and still schedules live readiness', () => {
  const ctx = context();
  let consumedErrors = 0;
  let liveScans = 0;
  let persistenceCalls = 0;
  const runtime = {};
  Object.defineProperty(runtime, 'lastError', {
    get() { consumedErrors += 1; return { message: 'Access to storage is not allowed from this context.' }; }
  });
  Object.assign(ctx, {
    chrome: { runtime }, CAPABILITIES_KEY: 'capabilities', EXTENSION_VERSION: 'test',
    detectedCapabilities: null, lastCapabilityScan: 0, enabled: true, liveCapabilityScanStarted: false,
    isSupportedRoute: () => true,
    capabilityStorage: {
      get: (_defaults, callback) => callback(undefined),
      set: (_value, callback) => { persistenceCalls += 1; callback(); }
    },
    discoverCapabilities: () => {
      liveScans += 1;
      ctx.initialCapabilityScanComplete = true;
      ctx.findComposer = () => ({});
      ctx.refreshStartupState();
    }
  });
  ctx.window.setTimeout = callback => callback();
  vm.runInContext(section('  function readCapabilityCache(', '  // Routes on supported hosts'), ctx);
  assert.doesNotThrow(() => vm.runInContext(section('  // Stale-while-revalidate:', '  // The boot screen must release'), ctx));
  assert.equal(consumedErrors, 1, 'read denial must not produce unchecked runtime.lastError');
  assert.equal(liveScans, 1, 'cache failure must not bypass native discovery');
  assert.equal(ctx.startupState.status, 'ready');
  ctx.writeCapabilityCache({ Claude: { models: ['Haiku 5.5'] } });
  assert.equal(persistenceCalls, 1);
  assert.equal(consumedErrors, 2, 'write denial must also be consumed');
  assert.equal(ctx.startupState.status, 'ready', 'failed optional persistence cannot reset live readiness');
});

test('host bridge waits for iframe navigation and forces its initial state when ready', () => {
  const posted = [];
  const handlers = new Map();
  const view = { postMessage: (...args) => posted.push(args) };
  const ctx = vm.createContext({
    frame: { contentWindow: view, isConnected: true }, frameReady: false,
    nativePassthrough: "",
    lastPostedState: null, HOST_SOURCE: 'shiki-host', SKIN_SOURCE: 'shiki-docs-skin',
    SKIN_ORIGIN: 'chrome-extension://fixture',
    stateFromPage: () => ({ model: { label: 'Haiku 5.5' } }),
    sameState: () => false,
    beginConversationLoad: () => {},
    window: { addEventListener: (name, handler) => handlers.set(name, handler), setTimeout: () => {} }
  });
  vm.runInContext(section('  function postState(', '  function injectStyle()'), ctx);
  vm.runInContext(section('  window.addEventListener("message",', '  chrome.runtime.onMessage.addListener('), ctx);
  ctx.postState();
  ctx.notifySkin('selection-result', { ok: true });
  assert.equal(posted.length, 0, 'about:blank still inherits the provider origin before extension navigation');
  assert.equal(ctx.lastPostedState, null, 'suppressed states must not count as delivered');
  handlers.get('message')({ source: view, origin: 'https://claude.ai', data: { source: 'shiki-docs-skin', type: 'ready' } });
  assert.equal(posted.length, 0, 'a ready message from the inherited provider origin is insufficient');
  handlers.get('message')({ source: view, origin: 'chrome-extension://fixture', data: { source: 'shiki-docs-skin', type: 'ready' } });
  assert.equal(ctx.frameReady, true);
  assert.equal(posted.length, 1);
  assert.equal(posted[0][0].type, 'host-state');
  assert.equal(posted[0][1], 'chrome-extension://fixture');
  ctx.notifySkin('selection-result', { ok: true });
  assert.equal(posted.length, 2);
});

test('remounting a swept iframe clears bridge readiness before its new navigation', () => {
  let appended = 0;
  const ctx = vm.createContext({
    frame: { isConnected: false, hidden: false }, frameReady: true,
    enabled: true, voicePassthrough: false, nativePassthrough: "", isSupportedRoute: () => true,
    Date: { now: () => 5000 }, lastFrameRemountAt: 0, frameRemountWindowStart: 0, frameRemountCount: 0,
    FRAME_ID: 'frame', lastPostedState: {},
    document: {
      getElementById: () => null,
      documentElement: { appendChild: () => { appended += 1; }, classList: { add: () => {} } }
    }
  });
  vm.runInContext(section('  function remountFrameIfDetached()', '  // The sweep can land'), ctx);
  ctx.remountFrameIfDetached();
  assert.equal(appended, 1);
  assert.equal(ctx.frameReady, false);
  assert.equal(ctx.lastPostedState, null);
});

test('an unchanged profile picture stays out of streamed updates but survives resets, refreshes and remounts', () => {
  const delivered = [];
  const ctx = vm.createContext({
    frame: { isConnected: true, contentWindow: { postMessage(event) { delivered.push(event.state.profileImage); } } },
    frameReady: true, HOST_SOURCE: 'shiki-host', SKIN_ORIGIN: 'chrome-extension://fixture',
    sameState: () => false, lastPostedState: null
  });
  vm.runInContext(section('  function postState(', '  function notifySkin('), ctx);
  const first = { profileImage: 'data:image/png;base64,AAAA' };
  const next = { profileImage: 'data:image/png;base64,BBBB' };
  ctx.postState(false, first);
  for (let i = 0; i < 10; i++) ctx.postState(false, { ...first, messages: [{ text: String(i) }] });
  assert.equal(ctx.lastPostedState.profileImage, first.profileImage);
  assert.equal(delivered[0], first.profileImage);
  assert(delivered.slice(1).every(image => image === undefined));
  ctx.postState(true, first);
  ctx.postState(false, next);
  ctx.postState(false, { profileImage: '' });
  ctx.lastPostedState = null;
  ctx.postState(false, next);
  assert.deepEqual(delivered.slice(-4), [first.profileImage, next.profileImage, '', next.profileImage]);
});

test('a no-referrer iframe load recovers an early missed scan and preserves warm refresh timing', () => {
  for (const [mode, expected] of [['cold', 1], ['started', 0], ['warm', 0], ['overdue', 1]]) {
    const events = new Map(), calls = [], timers = [];
    const iframe = { isConnected: true, addEventListener: (event, cb) => events.set(event, cb) };
    const ctx = vm.createContext({
      frame: null, frameReady: false, FRAME_ID: 'workspace', NATIVE_RETURN_ID: 'return',
      lastPostedState: null, voicePassthrough: false, nativePassthrough: '',
      PAGE_START: 0, Date: { now: () => mode === 'overdue' ? 400 : 110 },
      startupCacheValidated: mode === 'warm' || mode === 'overdue',
      liveCapabilityScanStarted: mode === 'started',
      document: {
        getElementById: () => null, createElement: () => iframe,
        documentElement: { appendChild() {}, classList: { add() {} } }
      },
      chrome: { runtime: { getURL: name => 'chrome-extension://test/' + name } },
      window: { setTimeout: (cb, ms) => { assert.equal(ms, 0); timers.push(cb); } },
      injectStyle() {}, watchFrameRemoval() {}, beginConversationLoad: initial => assert.equal(initial, true),
      postState: forced => { assert.equal(forced, true); calls.push('state'); },
      discoverCapabilities: forced => { assert.equal(forced, false); calls.push('probe'); ctx.liveCapabilityScanStarted = true; }
    });
    vm.runInContext(section('  function onWorkspaceReady()', '  function injectStyle()'), ctx);
    vm.runInContext(section('  function ensureFrame()', '  function hideFrame()'), ctx);
    ctx.ensureFrame();
    assert.equal(ctx.frameReady, false);
    events.get('load')();
    events.get('load')();
    assert.equal(ctx.frameReady, true);
    assert.deepEqual(calls, ['state']);
    timers.forEach(cb => cb());
    assert.equal(calls.filter(c => c === 'probe').length, expected, mode);
  }
});
