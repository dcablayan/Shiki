const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const test = require('node:test');
const source = fs.readFileSync(require.resolve('../content.js'), 'utf8');
const adaptersSource = fs.readFileSync(require.resolve('../provider-adapters.js'), 'utf8');
function section(from, to) {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start);
  assert.ok(start >= 0 && end > start, from);
  return source.slice(start, end);
}
function harness() {
  let now = 1000;
  let model = 'Opus 5.5';
  let effort = 'Extra High';
  let surface = 'Chat';
  let hydrated = true;
  let descriptor = 'menu';
  let scans = 0;
  let posts = 0;
  let digests = 0;
  const timers = [];
  const control = { tagName: 'BUTTON', getAttribute: name => name === 'aria-haspopup' ? descriptor : null };
  const composer = { tagName: 'DIV', getAttribute: () => null, readOnly: false };
  const ctx = vm.createContext({ TextEncoder, crypto: { subtle: { digest: (...args) => { digests += 1; return webcrypto.subtle.digest(...args); } } } });
  vm.runInContext(adaptersSource, ctx);
  Object.assign(ctx, {
    ADAPTERS: ctx.ShikiProviderAdapters,
    CAPABILITY_SCHEMA_VERSION: ctx.ShikiProviderAdapters.CAPABILITY_SCHEMA_VERSION,
    EXTENSION_VERSION: 'test', CAPABILITY_REFRESH_MS: 300000, STARTUP_TIMEOUT_MS: 8000, PAGE_START: 0,
    Date: { now: () => now }, location: { origin: 'https://claude.ai', pathname: '/new' },
    provider: () => ({ name: 'Claude' }), routeFamily: () => ctx.location.pathname.split('/')[1] || 'root',
    isSupportedRoute: () => true, detectGenerating: () => false,
    findComposer: () => hydrated ? composer : null,
    modelSelectors: () => ['model'], effortSelectors: () => ['model'], safeQuery: () => hydrated ? control : null,
    isElementVisible: Boolean, extractModel: () => hydrated ? { label: model } : null,
    extractEffort: () => effort ? { label: effort } : null,
    surfaceControlEntries: () => [{ text: surface, checked: true }],
    initialCapabilityScanComplete: false, startupCacheValidated: false, startupState: { status: 'waiting', reason: '' },
    startupCacheCandidate: null, startupValidationPromise: null, startupValidationTimer: 0,
    liveCapabilityScanStarted: false, fingerprintRouteKey: '', fingerprintRoutePromise: null,
    fingerprintStateKey: '', fingerprintStatePromise: null, capabilityScanPromise: null,
    detectedCapabilities: null, lastCapabilityScan: 0, enabled: true,
    cacheStats: { hits: 0, invalidations: 0, startupHits: 0, startupValidationMs: 0 },
    window: { setTimeout: (callback, delay) => { timers.push({ callback, delay }); return timers.length; } },
    postState: () => { posts += 1; },
    discoverCapabilities: () => { scans += 1; },
    readCapabilityCache: callback => callback({ Claude: ctx.startupCacheCandidate }),
    writeCapabilityCache: () => {},
    advance: ms => { now += ms; },
    change: values => { if ('model' in values) model = values.model; if ('effort' in values) effort = values.effort; if ('surface' in values) surface = values.surface; if ('hydrated' in values) hydrated = values.hydrated; if ('control' in values) descriptor = values.control; },
    stats: () => ({ scans, posts, digests }), timers
  });
  vm.runInContext(section('  function refreshStartupState(', '  // A mounted portal can contain only'), ctx);
  return ctx;
}
async function cacheFor(ctx) {
  return {
    provider: 'Claude', schemaVersion: ctx.CAPABILITY_SCHEMA_VERSION, extensionVersion: 'test', routeFamily: 'new',
    scanned: true, nativeControl: true, modelsVerified: true, primaryOptionsVerified: true,
    models: ['Haiku 5.5', 'Opus 5.5'], efforts: ['Low', 'Medium', 'High', 'Extra High', 'Max'],
    effortModel: 'Opus 5.5', updatedAt: ctx.Date.now(),
    startupFingerprint: await ctx.startupFingerprint(ctx.observedStartupIdentity())
  };
}

test('same native state releases warm boot while preserving mandatory background discovery', async () => {
  const ctx = harness();
  ctx.startupCacheCandidate = await cacheFor(ctx);
  vm.runInContext(section('  // Stale-while-revalidate:', '  // The boot screen must release'), ctx);
  await ctx.startupValidationPromise;
  assert.equal(ctx.startupState.status, 'ready');
  assert.equal(ctx.startupState.reason, 'cached');
  assert.equal(ctx.cacheStats.startupHits, 1);
  assert.equal(ctx.initialCapabilityScanComplete, false, 'cached readiness must not masquerade as a live scan');
  assert.ok(ctx.timers.some(timer => timer.delay === 350));
  ctx.timers.find(timer => timer.delay === 350).callback();
  assert.equal(ctx.stats().scans, 1);
  assert.equal(ctx.startupState.status, 'ready', 'the background scan does not reopen the boot screen');
});

test('a mismatched warm route starts a live scan immediately after rejecting its fingerprint', async () => {
  const ctx = harness();
  ctx.startupCacheCandidate = await cacheFor(ctx);
  ctx.location.pathname = '/new/another-conversation';
  vm.runInContext(section('  // Stale-while-revalidate:', '  // The boot screen must release'), ctx);
  await ctx.startupValidationPromise;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(ctx.startupCacheValidated, false);
  assert.equal(ctx.stats().scans, 1, 'no fixed delay on a verified cache miss');
});

test('a warm candidate waits for native hydration rather than guessing composer or picker readiness', async () => {
  const ctx = harness();
  ctx.startupCacheCandidate = await cacheFor(ctx);
  ctx.change({ hydrated: false });
  assert.equal(await ctx.validateCachedStartup(), false);
  assert.equal(ctx.startupState.status, 'waiting');
  assert.equal(ctx.timers[0].delay, 120);
  ctx.change({ hydrated: true });
  ctx.advance(120);
  ctx.timers.shift().callback();
  await ctx.startupValidationPromise;
  assert.equal(ctx.startupState.reason, 'cached');
});

test('changed native model, effort, product surface, control, or exact conversation route takes the full path', async () => {
  for (const change of [{ model: 'Haiku 5.5' }, { effort: 'Medium' }, { surface: 'Cowork' }, { control: 'listbox' }, { path: '/new/another' }]) {
    const ctx = harness();
    ctx.startupCacheCandidate = await cacheFor(ctx);
    if (change.path) ctx.location.pathname = change.path;
    else ctx.change(change);
    assert.equal(await ctx.validateCachedStartup(), false, JSON.stringify(change));
    assert.equal(ctx.startupCacheValidated, false);
    assert.equal(ctx.startupState.status, 'waiting');
  }
});

test('stale, incomplete, foreign, old-schema, old-release and malformed cache snapshots cannot fast-boot', async () => {
  for (const change of [
    { updatedAt: -300000 }, { updatedAt: 10000 }, { provider: 'ChatGPT' }, { routeFamily: 'chat' },
    { schemaVersion: 1 }, { extensionVersion: 'old' }, { scanned: false }, { nativeControl: false },
    { primaryOptionsVerified: false }, { startupFingerprint: '' }
  ]) {
    const ctx = harness();
    ctx.startupCacheCandidate = { ...await cacheFor(ctx), ...change };
    assert.equal(await ctx.validateCachedStartup(), false, JSON.stringify(change));
    assert.equal(ctx.startupCacheValidated, false);
  }
  const cold = harness();
  assert.equal(await cold.validateCachedStartup(), false);
});

test('missing observed reasoning or a read-only composer cannot validate a warm cache', async () => {
  const ctx = harness();
  ctx.startupCacheCandidate = await cacheFor(ctx);
  ctx.change({ effort: '' });
  assert.equal(await ctx.validateCachedStartup(), false);
  assert.equal(ctx.startupCacheValidated, false);
  ctx.change({ effort: 'Extra High' });
  ctx.findComposer().readOnly = true;
  assert.equal(ctx.observedStartupIdentity(), null);
});

test('an async digest cannot accept state that changed while validation was pending', async () => {
  const ctx = harness();
  ctx.startupCacheCandidate = await cacheFor(ctx);
  const expected = ctx.startupCacheCandidate.startupFingerprint;
  let resolve;
  ctx.startupFingerprint = () => new Promise(done => { resolve = done; });
  const pending = ctx.validateCachedStartup();
  ctx.change({ model: 'Haiku 5.5' });
  resolve(expected);
  assert.equal(await pending, false);
  assert.equal(ctx.startupCacheValidated, false);
});

test('a late cache callback cannot overwrite an in-flight or newer live snapshot', async () => {
  for (const completed of [false, true]) {
    const ctx = harness();
    ctx.startupCacheCandidate = await cacheFor(ctx);
    const newer = { provider: 'Claude', models: ['New live model'], updatedAt: 2000 };
    ctx.detectedCapabilities = newer;
    ctx.liveCapabilityScanStarted = true;
    ctx.initialCapabilityScanComplete = completed;
    vm.runInContext(section('  // Stale-while-revalidate:', '  // The boot screen must release'), ctx);
    assert.equal(ctx.detectedCapabilities, newer);
    assert.equal(ctx.startupCacheValidated, false);
  }
});

test('fingerprints keep route text private and memoize hashes for unchanged routes and state', async () => {
  const ctx = harness();
  const identity = ctx.observedStartupIdentity();
  const first = await ctx.startupFingerprint(identity);
  assert.match(first, /^[a-f0-9]{64}$/);
  assert.equal(ctx.stats().digests, 2, 'one route hash plus one state hash');
  assert.equal(await ctx.startupFingerprint(ctx.observedStartupIdentity()), first);
  assert.equal(ctx.stats().digests, 2);
  ctx.change({ effort: 'Medium' });
  assert.notEqual(await ctx.startupFingerprint(ctx.observedStartupIdentity()), first);
  assert.equal(ctx.stats().digests, 3, 'changing effort reuses the route hash');
});

test('a hidden warm provider resumes the skipped live scan without waiting for cache expiry', () => {
  const ctx = harness();
  let handler, probes = 0, starts = 0, stops = 0, generating = false;
  Object.assign(ctx, {
    document: { hidden: true, addEventListener: (event, fn) => { if (event === 'visibilitychange') handler = fn; } },
    enabled: true, voicePassthrough: false, nativePassthrough: '', lastCapabilityScan: ctx.Date.now(),
    expireLivePickerRows() {}, startSync: () => { starts++; }, stopSync: () => { stops++; },
    postState: () => ({ generating }), discoverCapabilities: () => { probes++; }
  });
  vm.runInContext(section('  document.addEventListener("visibilitychange"', '  // The actual in-page sidebar'), ctx);
  handler();
  assert.equal(stops, 1);
  assert.equal(probes, 0);
  ctx.document.hidden = false;
  handler();
  assert.equal(starts, 1);
  assert.equal(probes, 1, 'a recent entry is not proof this tab ever ran a native scan');
  ctx.initialCapabilityScanComplete = true;
  handler();
  assert.equal(probes, 1);
  ctx.initialCapabilityScanComplete = false;
  generating = true;
  handler();
  assert.equal(probes, 1, 'the stream must finish before opening controls');
  generating = false;
  ctx.voicePassthrough = true;
  handler();
  assert.equal(probes, 1, 'never interrupt an active voice session');
});

test('concurrent warm validation shares a digest and cannot leak stored switch states into the current chat', async () => {
  const ctx = harness();
  ctx.startupCacheCandidate = { ...await cacheFor(ctx), toggles: ['Extended'], toggleStates: { Extended: true } };
  vm.runInContext(section('  // Stale-while-revalidate:', '  // The boot screen must release'), ctx);
  await Promise.all(Array.from({ length: 12 }, () => ctx.validateCachedStartup()));
  assert.equal(ctx.cacheStats.startupHits, 1);
  assert.equal(ctx.stats().digests, 2);
  assert.equal(ctx.startupState.status, 'ready');
  assert.deepEqual(Object.keys(ctx.detectedCapabilities.toggleStates), []);
});
