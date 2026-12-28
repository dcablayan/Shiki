const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const source = fs.readFileSync(require.resolve('../content.js'), 'utf8');
function section(from, to) {
  const start = source.indexOf(from), end = source.indexOf(to, start);
  assert.ok(start >= 0 && end > start, from);
  return source.slice(start, end);
}
function element(text = '', attrs = {}, children = []) {
  const el = { textContent: text, attrs, children, isConnected: true, style: {}, listeners: {}, clicks: 0,
    getAttribute: name => attrs[name] || null,
    setAttribute: (name, value) => {attrs[name] = value;},
    querySelectorAll: () => children,
    closest: () => null,
    contains: node => children.includes(node),
    click() { this.clicks += 1; this.onClick?.(); },
    scrollIntoView() { this.scrolled = true; },
    addEventListener(type, callback) { this.listeners[type] = callback; }
  };
  return el;
}
function harness(providerName = 'ChatGPT') {
  let now = 100000, roots = [], menus = [], turns = [], starts = [], stopped = 0;
  const messages = [], assigned = [], stored = new Map(), mounted = new Map(), classes = new Set();
  const ctx = vm.createContext({ URL, Number, JSON });
  Object.assign(ctx, {
    provider: () => ({name: providerName}),
    location: { href: 'https://chatgpt.com/c/test', origin: 'https://chatgpt.com', hostname: 'chatgpt.com', assign: href => assigned.push(href) },
    navigator: {userAgent: 'Desktop'}, Date: {now: () => now},
    isSupportedRoute: path => !String(path || '').startsWith('/auth'),
    isShikiOwnedNode: el => el.id === 'return', isElementVisible: el => !!el && !el.hidden && !el.disabled,
    messageNodes: () => turns, detectAuthor: node => node.author,
    document: {
      querySelectorAll: selector => selector.startsWith('nav,') ? roots
        : selector.startsWith('[role="dialog"]') && !selector.includes('menu') ? menus.filter(el => el.attrs.role === 'dialog') : menus,
      getElementById: id => mounted.get(id),
      createElement: () => { const node = element(); node.remove = () => mounted.delete(node.id); return node; },
      documentElement: { classList: {remove: name => classes.delete(name), add: name => classes.add(name)}, appendChild: node => mounted.set(node.id, node) }
    },
    sessionStorage: {getItem: key => stored.get(key) || null, setItem: (key,value) => stored.set(key,value), removeItem: key => stored.delete(key)},
    chrome: {i18n: {getMessage: key => key === 'returnToDocument' ? 'Return to document' : ''}, storage:{local:{set(){}}}},
    STORAGE_KEY:'enabled', PROFILE_KEY:'shikiProfileImage', PROFILE_NAME_KEY:'shikiProfileName', RICH_KEY:'rich', IMAGE_CONTROL_KEY:'image',
    profileImage:'', profileName:'',
    NATIVE_RETURN_ID: 'return', NATIVE_HANDOFF_KEY: 'handoff', NATIVE_CONTROL_MASK_CLASS: 'mask',
    nativePassthrough: '', voicePassthrough: false, nativeReturnHref: '', nativeInteractionEpoch: 0,
    nativeScanTrigger: null, nativeControlMaskDepth: 0, capabilityScanPromise: null, modelSwitchInProgress: false, enabled: true,
    voiceHandoffPending:false, voiceStartWasUnavailable:false, voiceLaunchControl:null, voiceLifecycleObserver:null,
    MutationObserver: class {constructor(callback){this.callback=callback;} observe(){} disconnect(){}},
    findVoiceControl: () => null,
    notifySkin: (type, payload) => messages.push({type, ...payload}), postState() {},
    waitForDom: async ms => {now += ms;}, spaClick: el => el.click(),
    closeCapabilitySurface: async (trigger, current) => { if (current()) trigger.attrs['aria-expanded'] = 'false'; },
    hideFrame() { ctx.frame.hidden = true; }, stopSync() {ctx.syncStopped = true;},
    ensureFrame() {ctx.frame.hidden = false;}, startSync() {ctx.syncStopped = false;},
    frame: {hidden: false, focus() {this.focused = true;}},
    ShikiMeetSkin: {start: options => starts.push(options), stop: () => {stopped += 1;}},
    discoverCapabilities() {},
  });
  vm.runInContext(section('  function cleanText(', '  function absoluteHref('), ctx);
  vm.runInContext(section('  function chatGPTNavigationRoots()', '  function modelSelectors()'), ctx);
  vm.runInContext(section('  function clearNativeHandoff()', '  // Mutation-driven sync:'), ctx);
  vm.runInContext(section('  function suspendForProviderVoice()', '  function clearNativeHandoff()'), ctx);
  vm.runInContext(section('  async function startVoice()', '  window.addEventListener("message"'), ctx);
  vm.runInContext(section('  function setEnabled(', '  function toggle()'), ctx);
  return {ctx, messages, assigned, stored, mounted, classes,
    roots: values => {roots = values;}, menus: values => {menus = values;}, turns: values => {turns = values;},
    meet: () => ({starts, stopped}), advance: ms => {now += ms;}
  };
}

test('one navigation pass discovers the live controls without measuring conversation links', () => {
  const h = harness();
  let scans = 0, measured = 0;
  const links = Array.from({ length: 500 }, (_, i) => element('Health', { href: '/c/' + i }));
  const nav = element();
  nav.querySelectorAll = () => { scans++; return [...links, element('Your Dot'), element('More tools')]; };
  h.roots([nav]);
  h.ctx.isElementVisible = () => { measured++; return true; };
  const snapshot = h.ctx.nativeFeaturesFromPage([]);
  assert.equal(scans, 1);
  assert.equal(measured, 2);
  assert.equal(snapshot.items[0].available, true);
  assert.equal(snapshot.items[1].label, 'Your Dot');
});

test('native feature discovery stays scoped and distinguishes Health from a named project or chat', () => {
  const h = harness();
  const project = element('Health', {href: '/g/health-project'});
  const conversation = element('Health', {href: '/c/health-thread'});
  const external = element('Health', {href: 'https://other.example/health'});
  const disabled = element('Health'); disabled.disabled = true;
  h.roots([element('', {}, [project, conversation, external, disabled])]);
  assert.equal(h.ctx.findChatGPTFeatureControl('health'), null);
  const native = element('Health', {href: '/native-health-dashboard'});
  const personalizedDot = element('Felipe', {href: '/dots/my-dot'});
  h.roots([element('', {}, [project, native, personalizedDot])]);
  assert.equal(h.ctx.findChatGPTFeatureControl('health'), native);
  assert.equal(h.ctx.findChatGPTFeatureControl('dot'), personalizedDot);
  assert.equal(h.ctx.nativeFeaturesFromPage().items[1].label, 'Felipe');
  assert.equal(harness('Claude').ctx.nativeFeaturesFromPage(), null);
});

test('Skydive presses the live sidebar entry once and restores the original chat after navigation', async () => {
  const h = harness();
  const chat = element('Skydive', { href: '/c/a' });
  const external = element('Open Skydive', { href: 'https://other.example/skydive' });
  const lookalike = element('Open Skydive', { href: '/settings' });
  const disabled = element('Skydive'); disabled.disabled = true;
  const button = element('', { 'aria-label': 'Open Skydive' });
  h.roots([element('', {}, [chat, external, lookalike, disabled, button])]);
  assert.equal(h.ctx.nativeFeaturesFromPage().items.some((item) => item.id === 'skydive'), true);
  await h.ctx.openNativeFeature('skydive');
  assert.equal(h.ctx.nativePassthrough, 'skydive');
  assert.equal(button.clicks, 1);
  assert.equal(chat.clicks + external.clicks + lookalike.clicks + disabled.clicks, 0);
  h.ctx.location.href = 'https://chatgpt.com/skydive';
  h.mounted.get('return').listeners.click();
  assert.deepEqual(h.assigned, ['https://chatgpt.com/c/test']);
  assert.equal(h.ctx.enabled, true);
});

test('Skydive follows More tools, ignores submission controls and honors an icon title', async () => {
  const h = harness();
  const submit = element('Skydive');
  submit.form = {};
  submit.type = 'submit';
  const more = element('More tools', { 'aria-expanded': 'false', 'aria-haspopup': 'menu' });
  const native = element(' ', { title: 'Open Skydive' });
  more.onClick = () => {
    more.attrs['aria-expanded'] = 'true';
    h.menus([element('', {}, [native])]);
  };
  h.roots([element('', {}, [submit, more])]);
  await h.ctx.openNativeFeature('skydive');
  assert.equal(submit.clicks, 0);
  assert.equal(more.clicks, 1);
  assert.equal(native.clicks, 1);
  assert.equal(h.ctx.nativePassthrough, 'skydive');
});

test('a missing Skydive control requests guidance without navigating or disabling the workspace', async () => {
  const h = harness();
  h.ctx.chatControls = { select: async () => ({ missing: true }) };
  await h.ctx.openNativeFeature('skydive');
  assert.equal(h.messages.at(-1).reason, 'not-available');
  assert.equal(h.ctx.nativePassthrough, '');
  assert.equal(h.mounted.size, 0);
  assert.deepEqual(h.assigned, []);
  let requested;
  h.ctx.selectChatGPTSetting = (name) => { requested = name; };
  await h.ctx.openNativeFeature('persistent');
  assert.equal(requested, 'Persistent mode');
  const other = harness('Gemini');
  await other.ctx.openNativeFeature('skydive');
  await other.ctx.openNativeFeature('persistent');
  assert.deepEqual(other.messages, []);
});

test('pure interactive replies remain discoverable while transcript actions and user controls do not', () => {
  const h = harness();
  const input = element('', {type: 'range'}), canvas = element(), form = element('', {}, [input]);
  input.parentElement = form;
  const copy = element('', {'aria-label': 'Copy response'}), feedback = element('Good response');
  const rate = element('', {'aria-label':'Rate response'}), thumbsUp = element('Thumbs up'), thumbsDown = element('', {'aria-label':'Thumbs-down'});
  const user = element('', {}, [element('Open')]); user.author = 'user';
  const assistant = element('', {}, [form, input, canvas, copy, feedback, rate, thumbsUp, thumbsDown]); assistant.author = 'assistant';
  h.turns([user, assistant]);
  const state = h.ctx.nativeFeaturesFromPage();
  assert.equal(state.interactiveCount, 2);
  assert.equal(state.items[2].available, true);
  h.turns([]);
  assert.equal(h.ctx.nativeFeaturesFromPage().items[2].available, false);
});

test('Health resolves only the More menu just opened and restores the original document without disabling disguise', async () => {
  const h = harness();
  const native = element('Health', {href: '/observed-health'});
  const more = element('More', {'aria-expanded': 'false'});
  more.onClick = () => { more.attrs['aria-expanded'] = 'true'; h.menus([element('', {}, [native])]); };
  h.roots([element('', {}, [more])]);
  await h.ctx.openNativeFeature('health');
  assert.equal(native.clicks, 1);
  assert.equal(h.ctx.enabled, true);
  assert.equal(h.ctx.nativePassthrough, 'health');
  assert.equal(h.mounted.get('return').textContent, 'Return to document');
  assert.match(h.mounted.get('return').style.cssText, /top:16px;z-index:40/, 'feature return leaves the composer edge and native modal layer unobstructed');
  assert.equal(h.ctx.frame.hidden, true);
  h.ctx.location.href = 'https://chatgpt.com/observed-health';
  h.mounted.get('return').listeners.click();
  assert.deepEqual(h.assigned, ['https://chatgpt.com/c/test']);
  assert.equal(h.ctx.enabled, true);
  assert.equal(h.stored.size, 0);
});

test('missing Health never guesses a destination; Dots has only its documented desktop fallback', async () => {
  const h = harness();
  await h.ctx.openNativeFeature('health');
  assert.deepEqual(h.assigned, []);
  assert.equal(h.messages.at(-1).reason, 'not-available');
  assert.equal(h.ctx.nativePassthrough, '');
  await h.ctx.openNativeFeature('dot');
  assert.deepEqual(h.assigned, ['https://chatgpt.com/dots']);
  const mobile = harness(); mobile.ctx.navigator.userAgent = 'iPhone';
  assert.equal(mobile.ctx.nativeFeaturesFromPage().items[1].available, false);
  await mobile.ctx.openNativeFeature('dot');
  assert.deepEqual(mobile.assigned, []);
});

test('interactive handoff retains native control state and returns without navigation', async () => {
  const h = harness(), live = element(); live.value = 'native-state';
  const turn = element('', {}, [live]); turn.author = 'assistant'; h.turns([turn]);
  await h.ctx.openNativeFeature('interactive');
  assert.equal(live.scrolled, true);
  assert.equal(live.value, 'native-state');
  h.ctx.restoreNativeFeature();
  assert.equal(h.ctx.frame.hidden, false);
  assert.equal(h.ctx.frame.focused, true);
  assert.equal(h.ctx.nativeProbeAllowed(), true);
  assert.deepEqual(h.assigned, []);
});

test('handoff state survives native reloads but rejects stale, foreign, malformed and auth-route entries', () => {
  const h = harness(); h.ctx.nativeReturnHref = h.ctx.location.href; h.ctx.saveNativeHandoff('health');
  assert.equal(h.ctx.readNativeHandoff().feature, 'health');
  for (const entry of [
    {feature:'health', returnHref:'https://evil.example/c/a', createdAt:100000},
    {feature:'health', returnHref:h.ctx.location.href},
    {feature:'voice', returnHref:h.ctx.location.href, createdAt:100000},
    {feature:'health', returnHref:h.ctx.location.href, createdAt:-1800001}
  ]) {h.stored.set('handoff', JSON.stringify(entry)); assert.equal(h.ctx.readNativeHandoff(), null);}
});

test('a superseded pending request cannot consume the newer handoff or launch its old feature', async () => {
  const h = harness(); let release;
  h.ctx.capabilityScanPromise = new Promise(resolve => {release = resolve;});
  const health = element('Health'); h.roots([element('', {}, [health])]);
  const oldRequest = h.ctx.openNativeFeature('health');
  h.ctx.restoreNativeFeature();
  const newRequest = h.ctx.openNativeFeature('dot');
  release();
  await Promise.all([oldRequest, newRequest]);
  assert.equal(health.clicks, 0);
  assert.deepEqual(h.assigned, ['https://chatgpt.com/dots']);
});

test('voice handoff closes its pending picker before voice starts and restores when the native session ends', async () => {
  const h = harness(); const order = [];
  const trigger = element('', {'aria-expanded':'true'});
  h.ctx.nativeScanTrigger = trigger;
  h.ctx.closeCapabilitySurface = async (_trigger, current) => { if(current()) order.push('picker closed'); };
  const voice = element(); voice.onClick = () => order.push('voice opened');
  h.ctx.findVoiceControl = () => voice;
  await h.ctx.startVoice();
  assert.deepEqual(order, ['picker closed', 'voice opened']);
  assert.equal(h.ctx.nativeProbeAllowed(), false);
  assert.equal(h.mounted.get('return').style.top, 'auto');
  assert.equal(h.mounted.get('return').style.left, '24px');
  assert.equal(h.mounted.get('return').style.right, 'auto', 'voice return leaves the right chat dock clear');
  assert.match(h.mounted.get('return').style.bottom, /104px/, 'voice return occupies a row above native call controls');
  assert.equal(h.meet().starts[0].provider, 'ChatGPT');
  h.meet().starts[0].onEnded();
  assert.equal(h.ctx.nativePassthrough, '');
  assert.equal(h.ctx.frame.hidden, false);
  assert.equal(h.ctx.enabled, true);
});

test('Gemini dictation microphone and voice labels are not advertised as a Live session', () => {
  const h = harness('Gemini'); h.ctx.location.hostname = 'gemini.google.com';
  vm.runInContext(section('  function voiceSelectors()', '  function controlModelLabel('), h.ctx);
  const microphone = element('', {'aria-label':'Use microphone'});
  h.ctx.safeQuery = selector => /microphone|voice/i.test(selector) ? microphone : null;
  assert.equal(h.ctx.findVoiceControl(), null);
  const live = element('', {'aria-label':'Gemini Live'});
  h.ctx.safeQuery = selector => selector.includes('Gemini Live') ? live : null;
  assert.equal(h.ctx.findVoiceControl(), live);
});

test('Return cannot conceal an active call, including an unrecognized native voice layout', () => {
  for (const recognized of [true, false]) {
    const h = harness();
    h.ctx.suspendForNativeFeature('voice');
    if (recognized) h.ctx.ShikiMeetSkin.getState = () => ({status:'active'});
    else h.menus([element('', {'aria-label':'End voice conversation'})]);
    h.ctx.restoreNativeFeature();
    assert.equal(h.ctx.frame.hidden, true, 'Docs must remain hidden while the call is active');
    assert.equal(h.ctx.nativePassthrough, 'voice');
    assert.equal(h.mounted.get('return').textContent, 'End the voice conversation to return.');
    assert.equal(h.ctx.enabled, true);
    if (recognized) h.ctx.ShikiMeetSkin.getState = () => ({status:'ended'});
    else h.menus([]);
    h.ctx.findVoiceControl = () => element('', {'aria-label':'Start Voice'});
    h.ctx.restoreNativeFeature();
    assert.equal(h.ctx.frame.hidden, false);
    assert.equal(h.ctx.nativePassthrough, '');
  }
});

test('Return requires native Start Voice to return; an unrelated or setup dialog closing is not completion', () => {
  const h = harness();
  const start = element('', {'aria-label':'Start Voice'});
  h.ctx.voiceLaunchControl = start;
  h.ctx.findVoiceControl = () => start;
  h.ctx.ShikiMeetSkin.getState = () => ({status:'waiting'});
  h.ctx.suspendForNativeFeature('voice');
  h.ctx.restoreNativeFeature();
  assert.equal(h.ctx.frame.hidden, true, 'the original still-mounted start button is not an ended call');
  h.advance(90000);
  h.ctx.restoreNativeFeature();
  assert.equal(h.ctx.frame.hidden, true, 'elapsed time cannot stand in for cancellation');
  h.menus([element('Choose a voice', {role:'dialog'})]);
  h.ctx.observeNativeVoiceReturn();
  h.ctx.restoreNativeFeature();
  assert.equal(h.ctx.frame.hidden, true, 'an enabled background Start button cannot bypass onboarding');
  h.menus([]);
  h.ctx.observeNativeVoiceReturn();
  h.ctx.restoreNativeFeature();
  assert.equal(h.ctx.frame.hidden, true, 'closing a dialog alone is neither cancellation nor an ended call');
  h.menus([element('Account settings', {role:'dialog'})]);
  h.ctx.observeNativeVoiceReturn();
  h.menus([]);
  h.ctx.restoreNativeFeature();
  assert.equal(h.ctx.frame.hidden, true, 'unrelated dialogs cannot establish voice completion');
  start.disabled = true;
  h.ctx.observeNativeVoiceReturn();
  start.disabled = false;
  h.ctx.observeNativeVoiceReturn();
  h.ctx.restoreNativeFeature();
  assert.equal(h.ctx.frame.hidden, false, 'native return from unavailable to enabled Start Voice permits returning');
});

test('Docs off then on resumes native voice instead of hiding active or still-connecting audio', () => {
  for (const active of [true, false]) {
    const h = harness();
    h.ctx.suspendForNativeFeature('voice');
    if (active) h.menus([element('', {'aria-label':'End Voice'})]);
    h.ctx.setEnabled(false);
    assert.equal(h.ctx.enabled, false);
    assert.equal(h.ctx.nativePassthrough, '');
    assert.equal(h.ctx.voiceHandoffPending, true, 'voice intent survives a disguise preference change');
    const before = h.meet().starts.length;
    h.ctx.setEnabled(true);
    assert.equal(h.ctx.enabled, true);
    assert.equal(h.ctx.frame.hidden, true);
    assert.equal(h.ctx.nativePassthrough, 'voice');
    assert.equal(h.meet().starts.length, before + 1, 'native styling resumes without clicking any media control');
    h.menus([]);
    h.ctx.findVoiceControl = () => element('', {'aria-label':'Start Voice'});
    h.ctx.observeNativeVoiceReturn();
    h.ctx.setEnabled(true);
    assert.equal(h.ctx.frame.hidden, false, 'confirmed native return permits ordinary Docs enabling');
  }
});

test('enabling Docs recognizes a native call even without remembered Shiki passthrough', () => {
  const h = harness();
  h.ctx.enabled = false;
  const end = element('', {'aria-label':'End Voice'});
  h.menus([end]);
  h.ctx.setEnabled(true);
  assert.equal(h.ctx.frame.hidden, true);
  assert.equal(h.ctx.nativePassthrough, 'voice');
  assert.equal(end.clicks, 0, 'enabling a disguise never ends or restarts media');
});

test('Meet receives the shared profile and edits it through main settings without changing voice state', async () => {
  const h = harness();
  const requests = [];
  h.ctx.profileName = 'Dylan'; h.ctx.profileImage = 'data:image/png;base64,test';
  h.ctx.chrome.runtime = {sendMessage: async message => {requests.push(message); return {ok:true};}};
  h.ctx.suspendForNativeFeature('voice');
  const options = h.meet().starts[0];
  assert.deepEqual(JSON.parse(JSON.stringify(options.profile)), {name:'Dylan',avatar:'data:image/png;base64,test'});
  const starts = h.meet().starts.length, stopped = h.meet().stopped;
  assert.equal(await options.onEditProfile(), true);
  assert.deepEqual(JSON.parse(JSON.stringify(requests)), [{type:'open-settings',section:'profile'}]);
  assert.equal(h.ctx.nativePassthrough, 'voice');
  assert.equal(h.ctx.frame.hidden, true);
  assert.equal(h.meet().starts.length, starts);
  assert.equal(h.meet().stopped, stopped);
  h.ctx.chrome.runtime.sendMessage = async () => {throw new Error('popup unavailable');};
  assert.equal(await options.onEditProfile(), false, 'module can announce a settings failure without hiding voice');
  h.ctx.nativePassthrough = '';
  assert.equal(await options.onEditProfile(), false, 'a stale profile button cannot open settings after handoff');
});

test('shared profile storage updates the active Meet profile once without restarting the call', () => {
  const h = harness();
  let listener;
  h.ctx.chrome.storage.onChanged = {addListener: callback => {listener = callback;}};
  vm.runInContext(section('  // Reconcile enabled-state and profile picture', '\n})();'), h.ctx);
  const profiles = [];
  h.ctx.ShikiMeetSkin.updateProfile = profile => profiles.push(JSON.parse(JSON.stringify(profile)));
  h.ctx.suspendForNativeFeature('voice');
  const starts = h.meet().starts.length, stopped = h.meet().stopped;
  listener({shikiProfileName:{newValue:'  Dylan\n\u0000 Camera  '},shikiProfileImage:{newValue:'data:image/jpeg;base64,new'}}, 'local');
  assert.deepEqual(profiles, [{name:'Dylan Camera',avatar:'data:image/jpeg;base64,new'}]);
  assert.equal(h.meet().starts.length, starts);
  assert.equal(h.meet().stopped, stopped);
  assert.equal(h.ctx.frame.hidden, true);
  assert.equal(h.ctx.nativePassthrough, 'voice');
  listener({shikiProfileName:{newValue:'🙂'.repeat(80)}}, 'local');
  assert.equal(Array.from(profiles.at(-1).name).length, 60);
  listener({shikiProfileName:{newValue:{invalid:true}}}, 'local');
  assert.equal(profiles.at(-1).name, 'You');
  const count = profiles.length;
  listener({shikiProfileName:{newValue:'Ignored session'}}, 'session');
  assert.equal(profiles.length, count);
  h.ctx.nativePassthrough = '';
  listener({shikiProfileName:{newValue:'Next call'}}, 'local');
  assert.equal(profiles.length, count, 'an ended call is not reactivated by a preference change');
  assert.equal(h.ctx.meetProfile().name, 'Next call');
});
