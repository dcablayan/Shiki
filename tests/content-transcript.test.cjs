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

// Small semantic DOM fixture: selectors run over the tree in document order,
// rather than supplying the production functions with preselected turns.
class Element {
  constructor(tag, attrs = {}, children = []) {
    this.tagName = tag.toUpperCase(); this.nodeType = 1; this.attrs = attrs;
    this.childNodes = children.map(child => typeof child === 'string' ? {nodeType:3,textContent:child} : child);
    this.childNodes.forEach(child => {child.parentElement = this;});
  }
  get children() {return this.childNodes.filter(child => child.nodeType === 1);}
  get textContent() {return this.childNodes.map(child => child.textContent).join('');}
  get innerText() {return this.textContent;}
  get className() {return this.attrs.class || '';}
  getAttribute(name) {return this.attrs[name] ?? null;}
  hasAttribute(name) {return name in this.attrs;}
  contains(node) {return this === node || this.children.some(child => child.contains(node));}
  matches(selectors) {
    return selectors.split(',').some(raw => {
      let selector = raw.trim();
      if (selector === '*') return true;
      let valid = true;
      selector = selector.replace(/\[([\w-]+)(?:(\$=|\*=|=)["']([^"']*)["'](?:\s+i)?)?\]/g, (_, name, op, value) => {
        const actual = this.getAttribute(name);
        valid &&= actual !== null && (!op || (op === '$=' ? actual.endsWith(value) : op === '*=' ? actual.includes(value) : actual === value));
        return '';
      });
      selector = selector.replace(/\.([\w-]+)/g, (_, name) => {valid &&= this.className.split(/\s+/).includes(name); return '';});
      return valid && (!selector || selector.toUpperCase() === this.tagName);
    });
  }
  querySelectorAll(selector) {return this.children.flatMap(child => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]);}
  querySelector(selector) {return this.querySelectorAll(selector)[0] || null;}
  closest(selector) {return this.matches(selector) ? this : this.parentElement?.closest(selector) || null;}
}
const el = (tag, attrs, ...children) => new Element(tag, attrs, children);
const unit = (role, index, ...children) => el('div', {'data-content-search-unit-key':`fallback-turn-${index}:0:${role}`}, ...children);
const authorHeading = () => el('h4', {'data-conversation-role':'assistant',class:'sr-only m-0 print:not-sr-only'}, 'ChatGPT said:');
function harness(...children) {
  const root = el('main', {}, ...children);
  const ctx = vm.createContext({
    document:root, location:{hostname:'chatgpt.com'}, provider:() => ({name:'ChatGPT'}), richFormatting:true,
    messageImage:() => null, pendingSubmission:null, uncertainSubmission:null,
    nativeProbeAllowed:() => true, submittedTurn:() => false,
    cleanText:value => String(value || '').replace(/\s+/g,' ').trim(),
    isElementVisible:() => true, isShikiOwnedNode:() => false,
  });
  vm.runInContext(section('  function messageNodeSelectors()', '  // ---- Images'), ctx);
  vm.runInContext(section('  function collectMessageImages(', '  function setNativeValue('), ctx);
  vm.runInContext(section('  function nativeInteractiveElements(', '  function isMobileChatGPTWeb()'), ctx);
  return ctx;
}

test('ChatGPT legacy and current transcript units retain DOM order and exact authors without nested duplicates', () => {
  const user = unit('user', 0, el('div', {}, 'Voice question'));
  const legacyNested = el('div', {'data-message-author-role':'assistant'}, 'Voice answer');
  const assistant = unit('assistant', 0, authorHeading(), legacyNested);
  const legacy = el('div', {'data-message-author-role':'user'}, 'Older markup later in the conversation');
  const outer = el('div', {'data-chatgpt-search-unit-key':'fallback-turn-0:0:user'}, user);
  const sidebar = el('aside', {}, el('button', {}, 'assistant'));
  const unknown = el('div', {'data-content-search-unit-key':'fallback-turn-0:0:tool'}, 'Tool chrome');
  const ctx = harness(sidebar, outer, assistant, legacy, unknown);
  assert.deepEqual(Array.from(ctx.messageNodes()), [user, assistant, legacy]);
  assert.equal(ctx.detectAuthor(assistant, 0), 'assistant', 'role never depends on alternating index');
  assert.equal(ctx.closestMessageNode(legacyNested.childNodes[0]), assistant, 'mutation invalidation targets the selected unit');
  const messages = JSON.parse(JSON.stringify(ctx.extractMessages()));
  assert.deepEqual(messages.map(message => [message.author,message.text]), [
    ['user','Voice question'], ['assistant','Voice answer'], ['user','Older markup later in the conversation']
  ]);
  assert.deepEqual(messages[1].blocks, [{type:'p',runs:[{text:'Voice answer'}]}]);
});

test('one-character submissions remain matchable with or without a native id', () => {
  const ctx = harness(unit('user', 0, 'π'), el('div', {'data-message-author-role':'user', 'data-message-id':'u2'}, 'π'));
  const turns = ctx.extractMessages();
  assert.deepEqual(Array.from(turns, row => row.text), ['π', 'π']);
  assert.ok(turns.every(row => row.author === 'user' && row.turnId));
  assert.notEqual(turns[0].turnId, turns[1].turnId);
});

test('single-character answers survive extraction while empty placeholders are skipped', () => {
  const ctx = harness(unit('user', 0, '2 + 5?'), unit('assistant', 1, '7'), unit('assistant', 2, ' '));
  assert.deepEqual(Array.from(ctx.extractMessages(), row => row.text), ['2 + 5?', '7']);
});

test('identical prompts retain distinct identities on rescans and native message remounts', () => {
  const native = () => el('div', {'data-message-author-role':'user', 'data-message-id':'abc'}, 'Again');
  const first = unit('user', 0, 'Again'), second = unit('user', 1, 'Again');
  const ctx = harness(first, second, native());
  const ids = () => Array.from(ctx.extractMessages(), message => message.turnId);
  const initial = ids();
  assert.equal(new Set(initial).size, 3);
  assert.ok(initial.every(Boolean));
  assert.deepEqual(ids(), initial);
  const replacement = native();
  replacement.parentElement = ctx.document;
  ctx.document.childNodes[2] = replacement;
  assert.deepEqual(ids(), initial);
});

test('new assistant units preserve real headings while omitting only the native screen-reader author heading', () => {
  const realHeading = el('h4', {}, 'Camera choices');
  const reply = unit('assistant', 1, authorHeading(), el('div', {}, realHeading, el('p', {}, 'Use a CS mount.')));
  const ctx = harness(reply);
  const message = JSON.parse(JSON.stringify(ctx.extractMessages()))[0];
  assert.doesNotMatch(message.text, /ChatGPT said/);
  assert.equal(message.blocks[0].type, 'h');
  assert.equal(message.blocks[0].level, 4);
  assert.equal(message.blocks[0].runs[0].text, 'Camera choices');
  assert.equal(ctx.isSkippable(realHeading), false);
  assert.equal(ctx.isSkippable(el('h4', {class:'sr-only'}, 'Response content')), false);
  assert.equal(ctx.isSkippable(el('h4', {'data-conversation-role':'assistant'}, 'Response content')), false);
});

test('interactive content in current ChatGPT assistant units is discoverable independently of transcript text', () => {
  const canvas = el('canvas', {});
  const response = unit('assistant', 2, authorHeading(), el('div', {}, canvas, el('button', {'aria-label':'Rate response'})));
  const user = unit('user', 2, el('button', {}, 'User attachment'));
  const ctx = harness(user, response);
  assert.deepEqual(Array.from(ctx.nativeInteractiveElements()), [canvas]);
});

test('a long mixed transcript resolves each candidate author once and keeps the latest 200 turns', () => {
  const turns = Array.from({ length: 240 }, (_, i) => {
    const role = i % 2 ? 'user' : 'assistant';
    return unit(role, i, el('div', { 'data-message-author-role': role }, 'Turn ' + i));
  });
  const ctx = harness(...turns);
  const detect = ctx.detectAuthor;
  let visits = 0;
  ctx.detectAuthor = (...args) => { visits++; return detect(...args); };
  const nodes = ctx.messageNodes();
  assert.equal(visits, turns.length * 2, 'no all-pairs comparison of unrelated turns');
  assert.deepEqual(Array.from(nodes), turns);
  const messages = ctx.extractMessages(nodes);
  assert.equal(messages.length, 200);
  assert.equal(messages[0].text, 'Turn 40');
  assert.equal(messages.at(-1).text, 'Turn 239');
});

test('equal-length streaming edits refresh rich text and reuse unchanged blocks', () => {
  const paragraph = el('p', {}, 'alpha');
  const ctx = harness(unit('assistant', 1, paragraph));
  const [first] = ctx.extractMessages();
  assert.equal(ctx.extractMessages()[0].blocks, first.blocks);
  paragraph.childNodes[0].textContent = 'bravo';
  const [second] = ctx.extractMessages();
  assert.equal(second.text, 'bravo');
  assert.equal(second.blocks[0].runs[0].text, 'bravo');
  assert.equal(first.blocks[0].runs[0].text, 'alpha');
});

function observe(ctx) {
  const timers = new Map();
  let next = 0, now = 1000, reads = 0;
  Object.assign(ctx, {
    FRAME_ID: 'frame', STYLE_ID: 'style', NATIVE_RETURN_ID: 'return',
    Date: { now: () => now }, enabled: true, capabilityScanPromise: null, modelSwitchInProgress: false,
    earlyScanRetries: 0, detectedCapabilities: null, postState: () => { reads++; },
    window: {
      setTimeout(callback, delay) { timers.set(++next, { callback, delay }); return next; },
      clearTimeout(id) { timers.delete(id); }
    }
  });
  vm.runInContext(section('  let observer = null;', '  function startSync()'), ctx);
  return {
    timers, reads: () => reads,
    tick() {
      assert.equal(timers.size, 1);
      const [{ callback, delay }] = timers.values();
      timers.clear();
      now += delay;
      callback();
    }
  };
}

test('text mutations preempt toolbar work, coalesce bursts and cancel on stop', () => {
  const p = el('p', {}, 'response');
  const ctx = harness(unit('assistant', 1, p));
  const clock = observe(ctx);
  const record = (target) => [{ target, addedNodes: [], removedNodes: [] }];
  const chrome = ctx.noteMutations(record(ctx.document));
  const token = ctx.noteMutations(record(p.childNodes[0]));
  assert.ok(token <= 50 && token < chrome);
  ctx.requestSync(chrome);
  clock.tick();
  ctx.requestSync(chrome);
  for (let i = 0; i < 100; i++) ctx.requestSync(token);
  ctx.requestSync(chrome);
  assert.deepEqual(Array.from(clock.timers.values(), t => t.delay), [token]);
  clock.tick();
  assert.equal(clock.reads(), 2);
  ctx.requestSync(token);
  ctx.stopObserver();
  assert.equal(clock.timers.size, 0);
  ctx.document.hidden = true;
  ctx.requestSync(token);
  assert.equal(clock.timers.size, 0);
});

test('detached menus leave unrelated cached replies intact while older edited messages update', () => {
  const paragraphs = Array.from({ length: 25 }, (_, i) => el('p', {}, 'Initial ' + i));
  const ctx = harness(...paragraphs.map((p, i) => unit('assistant', i, p)));
  observe(ctx);
  const before = ctx.extractMessages();
  paragraphs[2].childNodes[0].textContent = 'Revised 2';
  ctx.noteMutations([
    { target: ctx.document, addedNodes: [], removedNodes: [el('div', { role: 'menu' })] },
    { target: paragraphs[2], addedNodes: [], removedNodes: [] }
  ]);
  const after = ctx.extractMessages();
  assert.equal(before[0], after[0]);
  assert.equal(after[2].blocks[0].runs[0].text, 'Revised 2');
});

test('a picker mounted after composer-only startup triggers one live scan without a heartbeat', () => {
  const ctx = harness();
  const clock = observe(ctx);
  let probes = 0;
  Object.assign(ctx, {
    modelSelectors: () => ['button'], visibleModelTrigger: () => true,
    detectedCapabilities: { scanned: true, nativeControl: false },
    discoverCapabilities(force) { assert.equal(force, true); probes++; ctx.capabilityScanPromise = {}; }
  });
  ctx.requestSync(200);
  clock.tick();
  ctx.requestSync(200);
  clock.tick();
  assert.equal(probes, 1);
});

test('text sends take an early opportunity only for the live matching draft and leave attachment timing intact', () => {
  for (const [enabledAt, draftAt, photo, expected] of [
    [0, 0, false, 16], [0, 40, false, 50], [84, 0, false, 90],
    [0, 0, true, 50], [3250, 0, true, 3290]
  ]) {
    const ctx = harness();
    const input = { isConnected: true };
    let now = 0, draft = '', uploads = 0;
    const sent = [], results = [];
    const button = { click() { sent.push([now, draft]); draft = ''; } };
    Object.assign(ctx, {
      Date: { now: () => now },
      window: { setTimeout(cb, ms) { now += ms; cb(); } },
      attachImagesToComposer: () => { uploads++; return true; },
      findComposer: () => input,
      insertComposerText: (_, text) => { draft = text; },
      composerText: () => now >= draftAt ? draft : '',
      findSendButton: () => now >= enabledAt ? button : null,
      isClickable: Boolean, messageNodes: () => [],
      pressEnter: () => assert.fail('no fallback Enter'),
      notifySkin: (action, result) => results.push([action, result.ok]),
      postState: () => {}
    });
    vm.runInContext(section('  function submitPrompt(', '  function conversationCacheKey('), ctx);
    assert.equal(ctx.submitPrompt('Meeting notes', photo ? [{}] : []), true);
    assert.equal(uploads, Number(photo));
    assert.deepEqual(sent, [[expected, 'Meeting notes']]);
    assert.deepEqual(results, [['submit-result', true]]);
  }
});

test('the sidebar reuses unchanged link identities, keeps live titles and stops at 200 distinct conversations', () => {
  const links = Array.from({ length: 600 }, (_, i) => el('a', { href: '/c/id-' + i }, 'Chat ' + i));
  links.splice(1, 0, el('a', { href: '/c/id-0?ref=home' }, 'Duplicate'));
  const ctx = harness(...links);
  let lookups = 0;
  Object.assign(ctx, {
    URL, location: { origin: 'https://chatgpt.com' },
    provider: () => ({ name: 'ChatGPT', conversationPatterns: ['/c/'], conversationSelectors: ['a'] }),
    ADAPTERS: { canonicalConversationId(_, href) { lookups++; return new URL(href).pathname; } }
  });
  vm.runInContext(section('  function absoluteHref(', '  function extractActiveConversation('), ctx);
  const initial = ctx.extractConversations();
  assert.equal(initial.length, 200);
  assert.equal(initial.at(-1).id, '/c/id-199');
  assert.equal(lookups, 201);
  links[0].childNodes[0].textContent = 'Retitled chat';
  links[2].attrs.href = '/c/recycled-row';
  const next = ctx.extractConversations();
  assert.equal(next[0].title, 'Retitled chat');
  assert.equal(next[1].id, '/c/recycled-row');
  assert.equal(lookups, 202);
});

function sendHarness() {
  let now = 0;
  const timers = [];
  const clicks = [], results = [];
  const input = { isConnected: true, value: '' };
  const turns = [];
  const ctx = harness();
  Object.assign(ctx, {
    input, turns, Date: { now: () => now },
    window: { setTimeout(callback, delay) { timers.push({ at: now + delay, callback }); } },
    location: { href: 'https://chatgpt.com/c/one' },
    findComposer: () => input, composerText: node => node?.value || '',
    insertComposerText: (node, text) => { node.value = text; },
    messageNodes: () => turns, detectAuthor: node => node.author, messageBodyText: node => node.textContent,
    findSendButton: () => ({ click() { clicks.push([now, input.value]); } }),
    isClickable: Boolean, pressEnter: () => assert.fail('must never retry with Enter'),
    notifySkin: (type, data) => results.push({ type, ...data }), postState: () => {}
  });
  vm.runInContext(section('  function submittedTurn(', '  // ---- Outbound photo'), ctx);
  vm.runInContext(section('  function submitPrompt(', '  function conversationCacheKey('), ctx);
  const advance = duration => {
    const limit = now + duration;
    while (timers.length && timers[0].at <= limit) {
      const { at, callback } = timers.shift();
      now = at;
      callback();
    }
    now = limit;
  };
  return { ctx, input, clicks, turns, results, advance };
}

test('a slow provider receives a single send, even if the button stays enabled and Enter repeats', () => {
  const { ctx, input, clicks, results, advance } = sendHarness();
  ctx.submitPrompt('Send once', [], 'first');
  advance(1500);
  ctx.submitPrompt('Other draft', [], 'second');
  assert.equal(input.value, 'Send once');
  assert.deepEqual(clicks, [[16, 'Send once']]);
  assert.deepEqual(results, [{ type: 'submit-result', ok: false, reason: 'send-pending', requestId: 'second' }]);
  input.value = '';
  advance(2000);
  assert.equal(results[1].requestId, 'first');
  assert.equal(results[1].ok, true);
  assert.equal(ctx.pendingSubmission, null);
});

test('timeout is uncertain, a matching late user turn prevents replay, and an unrelated turn cannot confirm it', () => {
  const { ctx, input, clicks, results, turns, advance } = sendHarness();
  turns.push({ author: 'user', textContent: 'Repeated text' });
  ctx.submitPrompt('Repeated text', [], 'slow');
  advance(30);
  input.isConnected = false;
  turns.push({ author: 'assistant', textContent: 'Repeated text' });
  advance(3800);
  assert.equal(results[0].ok, false);
  assert.equal(results[0].reason, 'send-failed');
  assert.equal(clicks.length, 1);
  input.isConnected = true;
  turns.push({ author: 'user', textContent: 'Repeated text' });
  ctx.submitPrompt('Repeated text', [], 'check');
  assert.equal(results[1].requestId, 'check');
  assert.equal(results[1].ok, true);
  assert.equal(results[1].reconciled, true);
  assert.equal(clicks.length, 1);
});

test('a route change, a newer native draft or failed photo staging cannot post the wrong prompt', () => {
  for (const change of ['route', 'draft', 'photo']) {
    const { ctx, input, clicks, results, advance } = sendHarness();
    ctx.attachImagesToComposer = () => false;
    const result = ctx.submitPrompt('First', change === 'photo' ? [{}] : [], change);
    if (change === 'route') ctx.location.href = 'https://chatgpt.com/c/two';
    if (change === 'draft') input.value = 'Second';
    advance(33000);
    assert.equal(clicks.length, 0);
    if (change === 'photo') assert.equal(result, false);
    else assert.equal(results[0].ok, false);
    assert.equal(ctx.pendingSubmission, null);
  }
});

function mediaHarness() {
  const doc = [], posts = [];
  const ctx = vm.createContext({
    URL, document: { querySelectorAll: () => doc }, cleanText: value => value.trim(),
    notifySkin: (type, message) => posts.push({ type, ...message }),
    imageReferences: new WeakMap(), nextImageId: 0, imageConverting: new Map(),
    imageDataCache: new Map(), imageDataCacheTotalBytes: 0,
    IMAGE_CONVERT_MAX_IN_FLIGHT: 6, IMAGE_CACHE_MAX_ITEM_BYTES: 200,
    IMAGE_CACHE_MAX_BYTES: 270, IMAGE_CACHE_MAX_ENTRIES: 2
  });
  vm.runInContext(section('  // ---- Images', '  // Preserve line breaks'), ctx);
  const add = (src, attrs = {}) => {
    const img = el('img', { src, alt: 'Agenda', width: '1280', height: '800', ...attrs });
    img.isConnected = true;
    img.getBoundingClientRect = () => ({ width: 0, height: 0 });
    doc.push(img);
    return img;
  };
  return { ctx, add, posts, doc };
}

test('image descriptors preserve dimensions and accept only bounded same-origin HTTPS width variants', () => {
  const { ctx, add } = mediaHarness();
  const src = 'https://images.example/photo.png';
  const srcset = 'https://images.example/480.webp 480w, https://images.example/1280.webp 1280w';
  assert.deepEqual({ ...ctx.messageImage(add(src, { srcset })) }, { src, srcset, alt: 'Agenda', width: 1280, height: 800 });
  for (const value of ['http://images.example/a 100w', 'https://another.example/photo 480w',
    'https://images.example/a 2x', 'data:image/png;base64,abc 640w', srcset + ', https://images.example/b 480w']) {
    assert.equal(ctx.messageImage(add(src, { srcset: value })).srcset, undefined);
  }
  assert.equal(ctx.messageImage(add('data:image/svg+xml;base64,AAAA')), null);
  assert.equal(ctx.messageImage(add('data:image/png;base64,' + 'a'.repeat(200))), null);
  assert.equal(ctx.messageImage(add('http://images.example/unsafe.png')), null);
});

test('local photos are resolved only for requested rows with one reply per visible batch and no full state repost', async () => {
  const { ctx, add, posts } = mediaHarness();
  const data = 'data:image/png;base64,AAAA';
  let conversions = 0;
  ctx.convertImageToDataUrl = async () => { conversions++; return data; };
  const imgs = Array.from({ length: 18 }, (_, i) => add('blob:https://chatgpt.com/' + i));
  const refs = imgs.map(img => ctx.messageImage(img).src);
  assert.equal(conversions, 0);
  assert.equal(new Set(refs).size, 18);
  assert(!JSON.stringify(refs).includes('blob:'));
  assert.equal(ctx.messageImage(imgs[0]).src, refs[0]);
  await Promise.all([ctx.requestVisibleImages(refs.slice(0, 2)), ctx.requestVisibleImages(refs.slice(0, 2))]);
  assert.equal(conversions, 2, 'same-turn requests share conversions');
  assert.equal(posts.length, 2);
  assert(posts.every(post => post.type === 'images-result' && post.images.length === 2));
  await ctx.requestVisibleImages(refs.slice(0, 2));
  assert.equal(conversions, 2, 'a repeat read uses the bounded tab cache');
  await ctx.requestVisibleImages(refs.slice(2, 8));
  assert.equal(conversions, 8);
  assert.equal(ctx.imageDataCache.size, 2);
  await ctx.requestVisibleImages(refs.slice(0, 7));
  assert.equal(posts.length, 4, 'oversized batches are rejected');
  imgs[0].attrs.src = 'blob:https://chatgpt.com/replaced';
  await ctx.requestVisibleImages([refs[0], 'https://arbitrary.example/prompt']);
  assert.equal(posts.at(-1).images.length, 0);
  assert.equal(conversions, 8);
});

test('a late blob decode cannot deliver pixels into another conversation or poison its cache', async () => {
  const { ctx, add, posts } = mediaHarness();
  let resolve;
  ctx.convertImageToDataUrl = () => new Promise(done => { resolve = done; });
  const img = add('blob:https://chatgpt.com/current');
  const original = ctx.messageImage(img);
  const pending = ctx.requestVisibleImages([original.src]);
  ctx.clearImageDataCache();
  assert.notEqual(ctx.messageImage(img).src, original.src);
  resolve('data:image/png;base64,AAAA');
  await pending;
  assert.equal(posts.at(-1).images.length, 0);
  assert.equal(ctx.imageDataCache.size, 0);
});

test('late sends require a matching new user body and notify exactly once without a second scan', () => {
  const { ctx, clicks, results, turns, advance } = sendHarness();
  turns.push({ author: 'user', textContent: 'share' });
  ctx.submitPrompt('share', [], 'slow');
  advance(3900);
  ctx.messageNodes = () => assert.fail('reuse the transcript already read for sync');
  turns.push({ author: 'assistant', textContent: 'share' }, { author: 'user', textContent: 'share a document' });
  ctx.reconcileLateSubmission(turns);
  assert.equal(results.length, 1);
  turns.push({ author: 'user', textContent: ' share\u200B ' });
  ctx.location.href += '/other';
  ctx.reconcileLateSubmission(turns);
  assert.equal(results.length, 1);
  ctx.location.href = ctx.uncertainSubmission.href;
  ctx.reconcileLateSubmission(turns);
  ctx.reconcileLateSubmission(turns);
  assert.equal(results.length, 2);
  assert.deepEqual(results[1], { type: 'submit-result', requestId: 'slow', ok: true, reconciled: true });
  ctx.submitPrompt('share', [], 'racing');
  assert.equal(results.at(-1).reconciled, true);
  assert.equal(clicks.length, 1);
  assert.equal(ctx.uncertainSubmission, null);
});

test('a text match alone cannot retire an uncertain photo upload during sync', () => {
  const { ctx, results } = sendHarness();
  ctx.uncertainSubmission = { text: 'caption', hasImages: true, baseline: 0, href: ctx.location.href };
  ctx.reconcileLateSubmission([{ author: 'user', textContent: 'caption' }]);
  assert.equal(results.length, 0);
});
