const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "skin.js"), "utf8");
function functionSource(name) {
  const start = source.indexOf(`  function ${name}(`);
  assert.ok(start >= 0, `Missing ${name}`);
  const end = source.indexOf("\n  function ", start + 1);
  return source.slice(start, end < 0 ? undefined : end);
}

test("deep user blockquotes terminate and preserve text past the nesting limit", () => {
  const start = source.indexOf("  function mdMatchLink(");
  const end = source.indexOf("  function fillMessageNode(", start);
  const context = vm.createContext({ isSafeHref: () => false });
  vm.runInContext(source.slice(start, end), context);
  for (const depth of [1, 6, 7, 100]) {
    context.input = `${"> ".repeat(depth)}quoted text\n\nFollowing paragraph`;
    // A timeout makes a failure bounded if the parser stops advancing again.
    const blocks = vm.runInContext("parseUserMarkdown(input)", context, { timeout: 500 });
    let quote = blocks[0];
    let nesting = 0;
    while (quote.type === "quote") { nesting += 1; quote = quote.blocks[0]; }
    assert.equal(nesting, Math.min(depth, 6));
    assert.equal(quote.runs.map((run) => run.text).join(""), `${"> ".repeat(Math.max(0, depth - 6))}quoted text`);
    assert.equal(blocks.at(-1).runs.map((run) => run.text).join(""), "Following paragraph");
  }
});

// A minimal document model exercises the production reconciliation functions.
// Browser verification separately checks real layout and animation timelines.
class Element {
  constructor(tagName) {
    this.tagName = tagName.toUpperCase();
    this.children = [];
    this.dataset = {};
    this.style = {};
    this.parentElement = null;
    this.className = "";
    this.classList = { add: (name) => { this.className += ` ${name}`; } };
    this.animation = { currentTime: 0 };
    this.value = "";
  }
  get lastElementChild() { return this.children.at(-1) || null; }
  get childNodes() { return this.children; }
  set textContent(value) {
    this.children.forEach((child) => { child.parentElement = null; });
    this.children = [];
    this.value = value;
  }
  get textContent() { return this.value + this.children.map((child) => child.textContent).join(""); }
  appendChild(child) {
    assert.notEqual(child, this, "Cannot insert a node into itself");
    child.remove();
    child.parentElement = this;
    // Reattachment creates a new CSS animation; production restores its time.
    child.animation = { currentTime: 0 };
    this.children.push(child);
    return child;
  }
  remove() {
    if (this.parentElement) {
      const siblings = this.parentElement.children;
      siblings.splice(siblings.indexOf(this), 1);
      this.parentElement = null;
    }
  }
  contains(child) { return child === this || this.children.some((node) => node.contains(child)); }
  setAttribute(name, value) { this[name] = value; }
  getAnimations() { return this.parentElement ? [this.animation] : []; }
}

function renderer() {
  const documentContent = new Element("main");
  const frames = [];
  const context = vm.createContext({
    documentContent,
    document: {
      createElement: (tag) => new Element(tag),
      createTextNode: (value) => { const node = new Element("#text"); node.value = value; return node; },
      querySelector: () => null
    },
    renderedMessages: [],
    scrollToBottomOnLoad: false,
    lastRichMode: true,
    optimisticThinkingUntil: 0,
    streamingCaret: null,
    streamingCaretAnimationTime: null,
    reducedMotionQuery: { matches: false },
    performance: { now: () => 0 },
    requestAnimationFrame: (frame) => frames.push(frame),
    Date: { now: () => 1000 },
    isRenderableImageSrc: () => true,
    parseUserMarkdown: () => null,
    prependOlderMessages: () => { throw new Error("Unexpected history prepend"); }
  });
  for (const name of ["isSafeHref", "appendInlineRuns", "buildDocList", "buildDocTable", "renderBlocks", "blocksFingerprint", "appendMessageImages", "fillMessageNode", "buildMessageNode", "scrollToConversationEnd", "nearBottom", "sameRenderedMessage", "messagesTailMatch", "renderDocumentContent", "updateStreamingCaret", "smoothScrollBy"]) {
    // buildMessageNode is followed by a top-level media query declaration.
    const code = functionSource(name).replace(/\n  const reducedMotionQuery =[^\n]+;/, "");
    vm.runInContext(code, context);
  }
  return { context, documentContent, frames };
}
const message = (author, text, blocks) => ({ author, text, blocks });

test("new model effort choices do not invent an active default", () => {
  const context = vm.createContext({
    selectableLevelsFor: () => ["Low", "Medium", "High", "Max"],
    capabilitiesFor: () => ({}),
    PROVIDER_CONFIG: { Claude: {} },
    currentProvider: "Claude"
  });
  vm.runInContext(functionSource("defaultEffortFor"), context);
  assert.equal(context.defaultEffortFor({ label: "Haiku 5.5" }), "");
  assert.equal(context.defaultEffortFor({ default: "Medium" }), "Medium");
  context.capabilitiesFor = () => ({ activeMode: "Low" });
  assert.equal(context.defaultEffortFor({}), "Low");
});

test("same-text heading, emphasis and link updates change the rendered document", () => {
  const { context, documentContent } = renderer();
  const render = (block) => context.renderDocumentContent([message("assistant", "Hello", [block])]);
  render({ type: "p", runs: [{ text: "Hello" }] });
  assert.equal(documentContent.children[0].children[0].tagName, "P");
  render({ type: "h", level: 3, runs: [{ text: "Hello" }] });
  assert.equal(documentContent.children[0].children[0].tagName, "H3");
  render({ type: "h", level: 3, runs: [{ text: "Hello", bold: true }] });
  assert.equal(documentContent.children[0].children[0].children[0].style.fontWeight, "700");
  render({ type: "h", level: 3, runs: [{ text: "Hello", href: "https://example.com/a" }] });
  render({ type: "h", level: 3, runs: [{ text: "Hello", href: "https://example.com/b" }] });
  assert.equal(documentContent.children[0].children[0].children[0].href, "https://example.com/b");
});

test("regeneration removes the previous assistant answer even in an optimistic window", () => {
  const { context, documentContent } = renderer();
  const user = message("user", "Question");
  context.renderDocumentContent([user, message("assistant", "Previous answer")]);
  context.optimisticThinkingUntil = 7000;
  context.renderDocumentContent([user]);
  assert.equal(documentContent.children.length, 1);
  assert.equal(documentContent.textContent, "Question");
});

test("only an unexpired user echo survives a temporarily shorter host transcript", () => {
  const { context, documentContent } = renderer();
  const previous = message("assistant", "Previous answer");
  context.renderDocumentContent([previous, message("user", "New question")]);
  context.optimisticThinkingUntil = 7000;
  context.renderDocumentContent([previous]);
  assert.equal(documentContent.children.length, 2);
  context.optimisticThinkingUntil = 999;
  context.renderDocumentContent([previous]);
  assert.equal(documentContent.children.length, 1);
});

test("older edits and the rolling 200-turn window preserve unchanged paragraphs", () => {
  const { context, documentContent } = renderer();
  const turns = Array.from({ length: 200 }, (_, i) => message(i % 2 ? "user" : "assistant", "Item " + i));
  context.renderDocumentContent(turns);
  const stable = documentContent.children[87].children[0];
  turns[2] = message("assistant", "Edit 2");
  context.renderDocumentContent(turns);
  assert.equal(documentContent.children[2].textContent, "Edit 2");
  assert.equal(documentContent.children[87].children[0], stable);
  turns.push(message("assistant", "Next"));
  context.renderDocumentContent(turns);
  assert.equal(documentContent.children.length, 200);
  assert.equal(documentContent.children[0].textContent, "Item 1");
  assert.equal(documentContent.children[86].children[0], stable);
  assert.equal(documentContent.lastElementChild.textContent, "Next");
});

test("long image URLs and alternative text must match fully to reuse a rendered reply", () => {
  const { context } = renderer();
  const row = (end, alt) => ({ ...message("user", "Image"), images: [{ src: "https://example.org/" + "a".repeat(240) + end, alt }] });
  assert.equal(context.sameRenderedMessage(row("x", "A"), row("x", "A")), true);
  assert.equal(context.sameRenderedMessage(row("x", "A"), row("y", "A")), false);
  assert.equal(context.sameRenderedMessage(row("x", "A"), row("x", "B")), false);
});

test("streaming caret retains its node and animation phase through repeated and growing states", () => {
  const { context, documentContent } = renderer();
  context.renderDocumentContent([message("assistant", "First")]);
  context.updateStreamingCaret(true);
  const caret = context.streamingCaret;
  caret.animation.currentTime = 375;
  context.updateStreamingCaret(true);
  assert.equal(context.streamingCaret, caret);
  assert.equal(caret.animation.currentTime, 375);
  context.renderDocumentContent([message("assistant", "First, with more text")]);
  context.updateStreamingCaret(true);
  assert.equal(context.streamingCaret, caret);
  assert.equal(caret.animation.currentTime, 375);
  assert.equal(documentContent.children[0].children[0].lastElementChild, caret);
  context.updateStreamingCaret(false);
  assert.equal(caret.parentElement, null);
  assert.equal(context.streamingCaret, null);
});

test("an empty assistant wrapper can retain a caret without appending it to itself", () => {
  const { context } = renderer();
  context.renderDocumentContent([message("assistant", "")]);
  context.updateStreamingCaret(true);
  context.updateStreamingCaret(true);
  assert.equal(context.streamingCaret.parentElement.dataset.author, "assistant");
});

test("reduced motion is read at scroll start and terminates an active correction", () => {
  const { context, frames } = renderer();
  const scroller = { scrollTop: 20 };
  let done = 0;
  context.reducedMotionQuery.matches = true;
  context.smoothScrollBy(scroller, 100, () => done++);
  assert.equal(scroller.scrollTop, 120);
  assert.equal(frames.length, 0);
  context.reducedMotionQuery.matches = false;
  context.smoothScrollBy(scroller, 200, () => done++);
  assert.equal(frames.length, 1);
  frames.shift()(30);
  assert.ok(scroller.scrollTop > 120 && scroller.scrollTop < 320);
  context.reducedMotionQuery.matches = true;
  frames.shift()(45);
  assert.equal(scroller.scrollTop, 320);
  assert.equal(frames.length, 0);
  assert.equal(done, 2);
});

function conversationViewport(context, { tailOffset, scrollTop = 0, scale = 1 }) {
  const viewportHeight = 600;
  const viewportTop = 100;
  const scroller = {
    scrollTop,
    offsetHeight: viewportHeight,
    clientHeight: viewportHeight,
    // The document can contain much more blank space below its composer.
    scrollHeight: 5000,
    getBoundingClientRect: () => ({
      top: viewportTop,
      bottom: viewportTop + viewportHeight * scale,
      height: viewportHeight * scale
    })
  };
  const composer = {
    getBoundingClientRect: () => ({ bottom: viewportTop + (tailOffset - scroller.scrollTop) * scale })
  };
  context.document.querySelector = (selector) => selector === ".composer" ? composer
    : selector === ".editor-body" ? scroller : null;
  return { scroller, composer };
}

test("following a short conversation returns to the top instead of scrolling through blank page space", () => {
  const { context } = renderer();
  const { scroller } = conversationViewport(context, { tailOffset: 350, scrollTop: 900 });
  context.scrollToConversationEnd(scroller);
  assert.equal(scroller.scrollTop, 0);
});

test("following a long conversation keeps 32 pixels after its composer and ignores the blank page bottom", () => {
  const { context } = renderer();
  const { scroller, composer } = conversationViewport(context, { tailOffset: 1800, scrollTop: 200 });
  context.scrollToConversationEnd(scroller);
  assert.equal(scroller.scrollTop, 1232);
  assert.equal(scroller.getBoundingClientRect().bottom - composer.getBoundingClientRect().bottom, 32);
  assert.notEqual(scroller.scrollTop, scroller.scrollHeight - scroller.clientHeight);
});

test("conversation following converts 85 percent zoom rectangles into scroll offsets", () => {
  const { context } = renderer();
  const { scroller, composer } = conversationViewport(context, { tailOffset: 1400, scrollTop: 200, scale: 0.85 });
  context.scrollToConversationEnd(scroller);
  assert.ok(Math.abs(scroller.scrollTop - 832) < 0.001);
  const visualPadding = scroller.getBoundingClientRect().bottom - composer.getBoundingClientRect().bottom;
  assert.ok(Math.abs(visualPadding - 32 * 0.85) < 0.001);
});

test("streaming leaves history readers in place and resumes following near the visible conversation tail", () => {
  const { context } = renderer();
  const { scroller } = conversationViewport(context, { tailOffset: 1400, scrollTop: 200, scale: 0.85 });
  assert.equal(context.nearBottom(scroller), false);
  context.renderDocumentContent([message("assistant", "First part")]);
  context.renderDocumentContent([message("assistant", "First part, with more text")]);
  assert.equal(scroller.scrollTop, 200);
  scroller.scrollTop = 700;
  assert.equal(context.nearBottom(scroller), true);
  context.renderDocumentContent([message("assistant", "First part, with more text and a final sentence")]);
  assert.ok(Math.abs(scroller.scrollTop - 832) < 0.001);
});

test("the viewport starts only visible sources, reserves space and picks one primary image", () => {
  const { context, documentContent } = renderer();
  const observed = new Set();
  const batches = [];
  Object.assign(context, {
    imageObserver: { observe: img => observed.add(img), unobserve: img => observed.delete(img) },
    pendingImages: new WeakMap(), localImages: new Map(), priorityImageChosen: false, activeImageBatch: null,
    imageBatchTimeout: 0, window: { setTimeout() {}, clearTimeout() {} },
    notifyHost: (type, data) => batches.push({ type, ...data })
  });
  for (const name of ["requestImageBatch", "applyImageBatch", "showVisibleImages", "appendTranscriptImage", "isRenderableImageSrc"]) {
    vm.runInContext(functionSource(name), context);
  }
  const srcset = "https://images.example/s.webp 480w, https://images.example/l.webp 1280w";
  for (let i = 0; i < 18; i++) {
    context.appendTranscriptImage(documentContent, { src: "https://images.example/" + i, width: 1280, height: 800, srcset }, true);
  }
  const images = documentContent.children;
  assert.equal(observed.size, 18);
  assert(images.every(img => !img.src && !img.srcset && img.width === 1280 && img.height === 800));
  const entry = (target, height) => {
    target.isConnected = true;
    return { target, isIntersecting: height > 0, intersectionRect: { width: 350, height }, boundingClientRect: { width: 350 } };
  };
  context.showVisibleImages(images.map((img, i) => entry(img, i === 16 ? 50 : i === 17 ? 220 : 0)));
  assert.equal(observed.size, 16);
  assert.equal(images.filter(img => img.src).length, 2);
  assert.equal(images[17].srcset, srcset);
  assert.equal(images[17].sizes, "350px");
  assert.equal(images[17].referrerPolicy, "no-referrer");
  assert.equal(images[17].fetchPriority, "high");
  assert.equal(images[16].fetchPriority, undefined);
  context.showVisibleImages([entry(images[0], 220)]);
  assert.equal(images.filter(img => img.fetchPriority === "high").length, 1);
  assert.equal(batches.length, 0);

  const local = new Element("div");
  for (let i = 0; i < 8; i++) context.appendTranscriptImage(local, { src: "shiki-image:" + i, width: 240, height: 960 });
  assert(local.children.every(img => img.width === 90 && img.height === 360));
  context.showVisibleImages(local.children.map(img => entry(img, 170)));
  assert.equal(batches.length, 1);
  assert.equal(batches[0].ids.length, 6);
  for (const img of local.children) img.removeAttribute = () => {};
  context.applyImageBatch({ ids: ["unrelated"] });
  assert.equal(batches.length, 1);
  const ids = batches[0].ids;
  context.applyImageBatch({ ids, images: ids.map(id => ({ id, src: "data:image/png;base64,AAAA" })) });
  assert.equal(batches[1].ids.length, 2);
  assert.equal(local.children.filter(img => img.src).length, 6);
});

test("reconciliation replaces a reused URL when its size or responsive candidates change", () => {
  const { context } = renderer();
  const row = (width, srcset) => ({ author: "user", text: "Image", images: [{ src: "https://images.example/a", width, height: 240, srcset }] });
  assert.equal(context.sameRenderedMessage(row(320, "a"), row(320, "a")), true);
  assert.equal(context.sameRenderedMessage(row(320, "a"), row(330, "a")), false);
  assert.equal(context.sameRenderedMessage(row(320, "a"), row(320, "b")), false);
});

test("a send retry retires only its own notice and a stale result cannot clear the new attempt", () => {
  let id = 0, visible = false;
  const toast = { dataset: {}, classList: { add: () => { visible = true; }, remove: () => { visible = false; } } };
  const ctx = vm.createContext({
    document: { querySelector: selector => selector === ".skin-toast" || toast.dataset.notice === "send" ? toast : null },
    window: { setTimeout: () => 1, clearTimeout() {} }, t: key => key,
    crypto: { randomUUID: () => String(++id) },
    otherComposers: [], refreshComposers() {}, toastTimer: 0, pendingSend: null, restoredSend: null, currentProvider: "ChatGPT", pendingModelSelection: "",
    chatSettingPending: null, promptLine: { textContent: "Draft", setAttribute() {} }, pendingAttachments: [],
    optimisticThinkingUntil: 0, sawGeneratingSignal: false, lastSyncedConversationId: "one",
    thinkingEl: null, documentContent: null, renderedMessages: [],
    appendMessage() {}, clearAttachments() {}, reflectGenerating() {}, notifyHost() {}, renderAttachments() {}
  });
  for (const fn of ["showToast", "clearSendNotice", "finishSend", "submitPrompt"]) vm.runInContext(functionSource(fn), ctx);
  ctx.submitPrompt();
  ctx.finishSend({ requestId: "1", ok: false, reason: "send-failed" });
  assert.equal(ctx.promptLine.textContent, "Draft");
  assert.equal(toast.textContent, "sendUnconfirmed");
  assert.equal(visible, true);
  ctx.submitPrompt();
  assert.equal(visible, false, "a deliberate retry supersedes the old warning");
  ctx.submitPrompt();
  assert.equal(visible, true);
  assert.equal(toast.textContent, "sending");
  ctx.finishSend({ requestId: "1", ok: true });
  assert.equal(visible, true);
  ctx.finishSend({ requestId: "2", ok: true });
  assert.equal(visible, false, "a successful send clears repeat-key feedback");
  ctx.showToast("unrelated");
  ctx.promptLine.textContent = "Next message";
  ctx.submitPrompt();
  ctx.finishSend({ requestId: "3", ok: true });
  assert.equal(visible, true);
  assert.equal(toast.textContent, "unrelated");

  for (const edit of [false, true]) {
    const acks = [];
    ctx.notifyHost = type => acks.push(type);
    ctx.promptLine.textContent = "Slow";
    ctx.submitPrompt();
    const requestId = ctx.pendingSend.requestId;
    ctx.finishSend({ requestId, ok: false, reason: "send-failed" });
    if (edit) ctx.promptLine.textContent = "Newer";
    ctx.finishSend({ requestId, ok: true, reconciled: true });
    assert.equal(visible, false);
    assert.equal(ctx.promptLine.textContent, edit ? "Newer" : "");
    assert.deepEqual(acks, ["submit-prompt", "send-reconciled"]);
    assert.equal(ctx.restoredSend, null);
  }

  ctx.promptLine.textContent = "First draft";
  ctx.submitPrompt();
  const awaiting = ctx.pendingSend.requestId;
  ctx.promptLine.textContent = "New draft";
  ctx.finishSend({ requestId: awaiting, ok: false, reason: "send-failed" });
  assert.equal(ctx.otherComposers[0].text, "First draft");
  ctx.finishSend({ requestId: awaiting, ok: true, reconciled: true });
  assert.equal(ctx.otherComposers.length, 0, "retire only the matching queued draft");
  assert.equal(ctx.promptLine.textContent, "New draft");
  assert.equal(visible, false);

  let removed = false;
  ctx.documentContent = { lastElementChild: { remove() { removed = true; } } };
  ctx.renderedMessages.push({ text: "Slow" }, { text: "Slow" });
  ctx.submitPrompt();
  ctx.finishSend({ requestId: ctx.pendingSend.requestId, ok: true, reconciled: true });
  assert.equal(removed, true);
  assert.equal(ctx.renderedMessages.length, 1);
  assert.equal(ctx.promptLine.textContent, "");
});
