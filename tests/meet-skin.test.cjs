const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "meet-skin.js"), "utf8");

// Exercise the whole production module against native-like nodes. No provider
// DOM is cloned or moved; the real browser pass verifies the resulting layout.
function harness() {
  const timers = new Map();
  const observers = [];
  const events = new Map();
  let timerId = 0;
  class Element {
    constructor(tag, attrs = {}) {
      this.tagName = tag.toUpperCase();
      this.attrs = { ...attrs };
      this.children = [];
      this.parentElement = null;
      this.visible = true;
      this.hidden = false;
      this.textContent = "";
      this.events = new Map();
      this.values = new Map();
      this.priorities = new Map();
      this.classes = new Set();
      this.classList = {
        add: (value) => this.classes.add(value),
        remove: (value) => this.classes.delete(value),
        contains: (value) => this.classes.has(value)
      };
      this.style = {
        setProperty: (key, value, priority = "") => { this.values.set(key, value); this.priorities.set(key, priority); },
        getPropertyValue: (key) => this.values.get(key) || "",
        getPropertyPriority: (key) => this.priorities.get(key) || "",
        removeProperty: (key) => { this.values.delete(key); this.priorities.delete(key); }
      };
    }
    get isConnected() { return this === document.documentElement || !!this.parentElement?.isConnected; }
    set id(value) { this.attrs.id = value; }
    get id() { return this.attrs.id; }
    set className(value) { this.classes = new Set(value.split(/\s+/)); }
    get className() { return [...this.classes].join(" "); }
    getAttribute(key) { return this.attrs[key] ?? null; }
    set textContent(value) { this.children.forEach((child) => { child.parentElement = null; }); this.children = []; this._textContent = value; }
    get textContent() { return (this._textContent || "") + this.children.map((child) => child.textContent).join(""); }
    setAttribute(key, value) { this.attrs[key] = String(value); }
    removeAttribute(key) { delete this.attrs[key]; }
    addEventListener(key, callback) { this.events.set(key, callback); }
    focus() { document.activeElement = this; }
    appendChild(child) { child.remove(); this.children.push(child); child.parentElement = this; return child; }
    remove() {
      if (this.parentElement) this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1);
      this.parentElement = null;
    }
    getBoundingClientRect() { return { width: this.visible ? 50 : 0, height: this.visible ? 50 : 0 }; }
    querySelectorAll(selector) {
      const matches = (node) => selector.split(",").some((part) => {
        const token = part.trim();
        const attr = token.match(/^\[([^=\]]+)(?:="([^"]+)")?\]$/);
        return attr ? attr[2] ? node.getAttribute(attr[1]) === attr[2] : node.getAttribute(attr[1]) !== null
          : node.tagName.toLowerCase() === token;
      });
      return this.children.flatMap((child) => [...(matches(child) ? [child] : []), ...child.querySelectorAll(selector)]);
    }
  }
  const document = {
    createElement: (tag) => new Element(tag),
    querySelectorAll: (selector) => document.documentElement.querySelectorAll(selector),
    getElementById: (id) => document.querySelectorAll("[id]").find((element) => element.id === id) || null
  };
  document.documentElement = new Element("html");
  document.head = document.documentElement.appendChild(new Element("head"));
  document.body = document.documentElement.appendChild(new Element("body"));
  const context = vm.createContext({
    document, innerWidth: 1440,
    getComputedStyle: (element) => ({ display: element.hidden ? "none" : "block", visibility: "visible" }),
    setTimeout: (fn, ms) => { const id = ++timerId; timers.set(id, { fn, ms }); return id; },
    clearTimeout: (id) => timers.delete(id),
    addEventListener: (name, fn) => events.set(name, fn),
    removeEventListener: (name) => events.delete(name),
    MutationObserver: class {
      constructor(callback) { this.callback = callback; this.connected = false; observers.push(this); }
      observe() { this.connected = true; }
      disconnect() { this.connected = false; }
    }
  });
  vm.runInContext(source, context);
  function session({ mic = "Mute microphone", end = "End voice", role = "dialog" } = {}) {
    const surface = document.body.appendChild(new Element("div", { role }));
    const visual = surface.appendChild(new Element("canvas"));
    const row = surface.appendChild(new Element("div"));
    const microphone = row.appendChild(new Element("button", { "aria-label": mic }));
    const ending = row.appendChild(new Element("button", { "aria-label": end }));
    return { surface, visual, row, microphone, ending };
  }
  return { context, document, Element, session, api: context.ShikiMeetSkin, events, observers, timers,
    tick(ms) { [...timers.entries()].filter(([, task]) => task.ms === ms).forEach(([id, task]) => { timers.delete(id); task.fn(); }); },
    mutate() { observers.filter((observer) => observer.connected).forEach((observer) => observer.callback([])); }
  };
}

test("voice styling waits for native mic and end actions and ignores unrelated dialogs", () => {
  const h = harness();
  let ended = 0;
  const unrelated = h.session({ mic: "Allow microphone", end: "Close" });
  assert.equal(h.api.start({ provider: "ChatGPT", onEnded: () => { ended += 1; } }).status, "waiting");
  assert.equal(unrelated.surface.classList.contains("shiki-meet-root"), false);
  assert.equal(h.document.getElementById("shiki-meet-style"), null);
  h.tick(350);
  assert.equal(ended, 0);
  const native = h.session();
  h.mutate(); h.tick(80);
  assert.equal(h.api.getState().status, "active");
  assert.equal(native.surface.classList.contains("shiki-meet-root"), true);
  assert.equal(unrelated.surface.classList.contains("shiki-meet-root"), false);
});

test("real controls and visuals retain DOM identity, listeners, labels, and disabled state", () => {
  const h = harness();
  const native = h.session();
  const clicked = () => {};
  native.microphone.onclick = clicked;
  native.ending.setAttribute("aria-disabled", "true");
  h.api.start({ provider: "ChatGPT" });
  assert.equal(native.microphone.parentElement, native.row);
  assert.equal(native.ending.parentElement, native.row);
  assert.equal(native.visual.parentElement, native.surface);
  assert.equal(native.microphone.onclick, clicked);
  assert.equal(native.microphone.getAttribute("aria-label"), "Mute microphone");
  assert.equal(native.ending.getAttribute("aria-disabled"), "true");
  assert.equal(native.row.querySelectorAll("button").length, 2, "No fake native call actions are added");
  native.microphone.setAttribute("aria-label", "Unmute microphone");
  h.api.refresh();
  assert.equal(native.microphone.classList.contains("shiki-meet-muted"), true);
  native.microphone.setAttribute("aria-label", "Mute microphone");
  h.api.refresh();
  assert.equal(native.microphone.classList.contains("shiki-meet-muted"), false);
});

test("observed ChatGPT microphone and Voice settings labels preserve native actions", () => {
  const h = harness();
  const native = h.session({ mic: "Turn off microphone", end: "End Voice" });
  const settings = native.row.appendChild(new h.Element("button", { "aria-label": "Voice settings" }));
  h.api.start({ provider: "ChatGPT" });
  assert.deepEqual(Array.from(h.api.getState().controls), ["mic", "end", "options"]);
  assert.equal(settings.classList.contains("shiki-meet-control"), true);
  native.microphone.setAttribute("aria-label", "Turn on microphone");
  h.api.refresh();
  assert.equal(native.microphone.classList.contains("shiki-meet-muted"), true);
});

test("observed inline ChatGPT voice binds to main and restores clipped ancestor paths", () => {
  const h = harness();
  const clip = h.document.body.appendChild(new h.Element("div"));
  clip.className = "MainContentClip-QvkcTI";
  const main = clip.appendChild(new h.Element("main"));
  const header = main.appendChild(new h.Element("header"));
  const settings = header.appendChild(new h.Element("button", { "aria-label": "Voice settings" }));
  const stage = main.appendChild(new h.Element("div"));
  stage.className = "WorkspaceContent-dnr6uY relative isolate flex overflow-hidden";
  const form = stage.appendChild(new h.Element("form"));
  const input = form.appendChild(new h.Element("textarea", { "aria-label": "Type" }));
  const mic = form.appendChild(new h.Element("button", { "aria-label": "Turn on microphone" }));
  const end = form.appendChild(new h.Element("button", { "aria-label": "End Voice" }));
  h.api.start({ provider: "ChatGPT" });
  assert.equal(h.api.getState().status, "active");
  assert.equal(main.classList.contains("shiki-meet-root"), true);
  assert.equal(stage.classList.contains("shiki-meet-stage"), true);
  assert.equal(clip.classList.contains("shiki-meet-unclip"), true);
  assert.equal(form.classList.contains("shiki-meet-unclip"), true);
  assert.equal(settings.classList.contains("shiki-meet-control"), true);
  assert.equal(mic.classList.contains("shiki-meet-muted"), true);
  assert.equal(input.parentElement, form);
  assert.equal(end.parentElement, form);
  h.api.stop();
  assert.equal(clip.className, "MainContentClip-QvkcTI");
  assert.equal(stage.className, "WorkspaceContent-dnr6uY relative isolate flex overflow-hidden");
  assert.equal(form.className, "");
  assert.equal(main.parentElement, clip);
});

test("ordinary chat main is unchanged when the native voice session has not started", () => {
  const h = harness();
  const main = h.document.body.appendChild(new h.Element("main"));
  main.appendChild(new h.Element("button", { "aria-label": "Start Voice" }));
  main.appendChild(new h.Element("button", { "aria-label": "Dictate" }));
  assert.equal(h.api.start({ provider: "ChatGPT" }).status, "waiting");
  assert.equal(main.className, "");
});

test("portal replacement does not end the session; disappearance ends once after grace", () => {
  const h = harness();
  let ended = 0;
  const first = h.session();
  h.api.start({ provider: "ChatGPT", onEnded: () => { ended += 1; } });
  first.surface.remove();
  h.api.refresh();
  const replacement = h.session();
  h.tick(350);
  assert.equal(ended, 0);
  assert.equal(h.api.getState().status, "active");
  assert.equal(first.surface.classList.contains("shiki-meet-root"), false);
  assert.equal(replacement.surface.classList.contains("shiki-meet-root"), true);
  replacement.surface.remove();
  h.api.refresh(); h.tick(350); h.api.refresh(); h.tick(350);
  assert.equal(ended, 1);
  assert.equal(h.api.getState().status, "ended");
  assert.equal(h.document.getElementById("shiki-meet-chrome"), null);
  assert.equal(h.observers.some((observer) => observer.connected), false);
});

test("stop restores prior styles and classes without ending native audio or controls", () => {
  const h = harness();
  const native = h.session();
  native.microphone.classList.add("provider-mic");
  native.microphone.style.setProperty("--shiki-meet-offset", "7px", "important");
  let ended = 0;
  h.api.start({ provider: "ChatGPT", onEnded: () => { ended += 1; } });
  h.mutate();
  h.api.stop(); h.tick(80); h.tick(350);
  assert.equal(ended, 0);
  assert.equal(native.microphone.className, "provider-mic");
  assert.equal(native.microphone.style.getPropertyValue("--shiki-meet-offset"), "7px");
  assert.equal(native.microphone.style.getPropertyPriority("--shiki-meet-offset"), "important");
  assert.equal(native.surface.isConnected, true);
  assert.equal(native.visual.parentElement, native.surface);
  assert.equal(h.document.getElementById("shiki-meet-style"), null);
  assert.equal(h.events.size, 0);
  assert.equal(h.api.stop().status, "idle");
});

test("Gemini and unsupported providers remain untouched without verified in-page Live support", () => {
  const h = harness();
  const native = h.session();
  assert.equal(h.api.start({ provider: "Gemini" }).status, "idle");
  assert.equal(h.api.start({ provider: "Unknown" }).status, "idle");
  assert.equal(native.surface.className, "");
  assert.equal(h.observers.length, 0);
});

test("temporarily hidden native controls do not count as an ended voice session", () => {
  const h = harness();
  const native = h.session();
  let ended = 0;
  h.api.start({ provider: "ChatGPT", onEnded: () => { ended += 1; } });
  native.surface.visible = false;
  h.api.refresh(); h.tick(350);
  assert.equal(ended, 0);
  assert.equal(h.api.getState().status, "active");
  native.surface.visible = true;
  h.api.refresh();
  assert.equal(h.api.getState().status, "active");
});

test("ending a call is recognized when the provider reuses its native button nodes", () => {
  const h = harness();
  const native = h.session({ mic: "Turn off microphone", end: "End Voice" });
  let ended = 0;
  h.api.start({ provider: "ChatGPT", onEnded: () => { ended += 1; } });
  native.microphone.setAttribute("aria-label", "Dictate");
  native.ending.setAttribute("aria-label", "Start Voice");
  h.api.refresh(); h.tick(350);
  assert.equal(ended, 1);
  assert.equal(h.api.getState().status, "ended");
  assert.equal(native.microphone.className, "");
  assert.equal(native.ending.className, "");
});

test("responsive control placement updates without replacing native buttons", () => {
  const h = harness();
  const native = h.session();
  h.api.start({ provider: "ChatGPT" });
  assert.equal(native.microphone.style.getPropertyValue("--shiki-meet-offset"), "-34px");
  h.context.innerWidth = 390;
  h.events.get("resize")(); h.tick(80);
  assert.equal(native.microphone.style.getPropertyValue("--shiki-meet-offset"), "-29px");
  assert.equal(native.ending.style.getPropertyValue("--shiki-meet-offset"), "29px");
  assert.equal(native.microphone.parentElement, native.row);
});

test("host-localized conversation heading is plain text with an English fallback", () => {
  const h = harness();
  h.session();
  h.api.start({ provider: "ChatGPT", title: "Conversation en direct" });
  const heading = () => h.document.getElementById("shiki-meet-chrome").querySelectorAll("p").find((element) => element.classList.contains("shiki-meet-heading"));
  assert.equal(heading().textContent, "Conversation en direct");
  h.api.start({ provider: "ChatGPT", title: " " });
  assert.equal(heading().textContent, "Live conversation");
});

function inlineSession(h) {
  const main = h.document.body.appendChild(new h.Element("main"));
  const header = main.appendChild(new h.Element("header"));
  header.appendChild(new h.Element("button", { "aria-label": "Voice settings" }));
  const stage = main.appendChild(new h.Element("div"));
  stage.className = "WorkspaceContent-fixture";
  const form = stage.appendChild(new h.Element("form"));
  const input = form.appendChild(new h.Element("textarea", { "aria-label": "Type" }));
  input.value = "Unsent native draft";
  const mic = form.appendChild(new h.Element("button", { "aria-label": "Turn off microphone" }));
  const end = form.appendChild(new h.Element("button", { "aria-label": "End Voice" }));
  return { main, stage, form, input, mic, end };
}

const chromeButton = (h, label) => h.document.getElementById("shiki-meet-chrome").querySelectorAll("button").find((button) => button.getAttribute("aria-label") === label);

test("native chat starts closed, toggles with focus, and retains draft and call control nodes", () => {
  const h = harness();
  const native = inlineSession(h);
  h.api.start({ provider: "ChatGPT", onEditProfile: () => true });
  const toggle = chromeButton(h, "Chat");
  const close = chromeButton(h, "Close chat");
  assert.equal(h.document.getElementById("shiki-meet-chrome").getAttribute("aria-hidden"), null);
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  assert.equal(native.stage.classList.contains("shiki-meet-chat-open"), false);
  toggle.events.get("click")();
  assert.equal(h.api.getState().chatOpen, true);
  assert.equal(h.document.activeElement, close);
  assert.equal(toggle.getAttribute("aria-controls"), native.stage.id);
  assert.equal(native.stage.classList.contains("shiki-meet-chat-open"), true);
  close.events.get("click")();
  assert.equal(h.document.activeElement, toggle);
  assert.equal(h.api.getState().chatOpen, false);
  assert.equal(native.input.value, "Unsent native draft");
  assert.equal(native.input.parentElement, native.form);
  assert.equal(native.mic.parentElement, native.form);
  assert.equal(native.end.classList.contains("shiki-meet-control"), true);
  h.api.stop();
  assert.equal(native.stage.getAttribute("id"), null);
  assert.equal(native.stage.className, "WorkspaceContent-fixture");
});

test("profile updates preserve chat state; unsafe and broken images fall back to initials", () => {
  const h = harness();
  inlineSession(h);
  h.api.start({ provider: "ChatGPT", profile: { name: "  Ada\nLovelace ", avatar: "https://example.com/track.png" }, onEditProfile: () => true });
  const profileButton = chromeButton(h, "Edit profile: Ada Lovelace");
  const avatar = profileButton.children[0];
  assert.equal(avatar.textContent, "AL");
  assert.equal(avatar.querySelectorAll("img").length, 0);
  h.api.toggleChat(true);
  h.api.updateProfile({ name: "Grace Hopper", avatar: "data:image/png;base64,broken" });
  assert.equal(h.api.getState().chatOpen, true);
  const image = avatar.querySelectorAll("img")[0];
  image.events.get("error")();
  assert.equal(avatar.textContent, "GH");
  assert.equal(profileButton.getAttribute("aria-label"), "Edit profile: Grace Hopper");
});

test("profile settings failure is announced without hiding or stopping the native call", async () => {
  const h = harness();
  const native = inlineSession(h);
  let calls = 0;
  h.api.start({ provider: "ChatGPT", profile: { name: "Sam" }, onEditProfile: async () => { calls += 1; return false; }, labels: { openSettingsFailed: "Settings unavailable" } });
  const edit = chromeButton(h, "Edit profile: Sam");
  await edit.events.get("click")();
  assert.equal(calls, 1);
  assert.equal(h.api.getState().status, "active");
  assert.equal(native.end.isConnected, true);
  assert.equal(h.document.getElementById("shiki-meet-chrome").querySelectorAll('[role="status"]')[0].textContent, "Settings unavailable");
});

test("Escape closes native inline chat but leaves native popup Escape handling alone", () => {
  const h = harness();
  inlineSession(h);
  h.api.start({ provider: "ChatGPT" });
  h.api.toggleChat(true);
  let prevented = false;
  h.events.get("keydown")({ key: "Escape", target: { closest: () => ({}) }, preventDefault() { prevented = true; } });
  assert.equal(h.api.getState().chatOpen, true);
  assert.equal(prevented, false);
  h.events.get("keydown")({ key: "Escape", target: { closest: () => null }, preventDefault() { prevented = true; } });
  assert.equal(h.api.getState().chatOpen, false);
  assert.equal(prevented, true);
});

test("collapsed native chat discovers newly mounted call controls and ignores provider-hidden ones", () => {
  const h = harness();
  const native = inlineSession(h);
  h.context.getComputedStyle = (element) => {
    let visibility = element.getAttribute("data-provider-hidden") ? "hidden" : "visible";
    let callControl = false;
    for (let node = element; node; node = node.parentElement) {
      if (node.classList.contains("shiki-meet-control")) callControl = true;
      if (node.classList.contains("shiki-meet-stage") && !node.classList.contains("shiki-meet-chat-open")
          && node.getAttribute("data-shiki-meet-discovering") === null && !callControl) visibility = "hidden";
    }
    return { display: element.hidden ? "none" : "block", visibility };
  };
  let ended = 0;
  h.api.start({ provider: "ChatGPT", onEnded: () => { ended += 1; } });
  const camera = native.form.appendChild(new h.Element("button", { "aria-label": "Turn on camera" }));
  const unavailable = native.form.appendChild(new h.Element("button", { "aria-label": "Share screen", "data-provider-hidden": "true" }));
  h.api.refresh();
  assert.equal(camera.classList.contains("shiki-meet-control"), true);
  assert.equal(unavailable.classList.contains("shiki-meet-control"), false);
  native.mic.remove(); native.end.remove();
  const nextMic = native.form.appendChild(new h.Element("button", { "aria-label": "Turn on microphone" }));
  const nextEnd = native.form.appendChild(new h.Element("button", { "aria-label": "End Voice" }));
  h.api.refresh(); h.tick(350);
  assert.equal(ended, 0);
  assert.equal(h.api.getState().status, "active");
  assert.equal(nextMic.classList.contains("shiki-meet-control"), true);
  assert.equal(nextEnd.classList.contains("shiki-meet-control"), true);
  assert.equal(native.stage.getAttribute("data-shiki-meet-discovering"), null);
  assert.equal(h.context.getComputedStyle(native.input).visibility, "hidden");
});

test("masked native header still discovers a replaced Voice settings action while chat is open", () => {
  const h = harness();
  const native = inlineSession(h);
  const header = native.main.children[0];
  header.setAttribute("data-app-shell-header-obstacle", "true");
  const upgrade = header.appendChild(new h.Element("button", { "aria-label": "Upgrade" }));
  h.context.getComputedStyle = (element) => {
    const masked = native.main.classList.contains("shiki-meet-root")
      && native.main.getAttribute("data-shiki-meet-discovering") === null
      && element.parentElement === header && !element.classList.contains("shiki-meet-control");
    return { display: element.hidden ? "none" : "block", visibility: masked ? "hidden" : "visible" };
  };
  h.api.start({ provider: "ChatGPT" });
  h.api.toggleChat(true);
  header.children[0].remove();
  const settings = header.appendChild(new h.Element("button", { "aria-label": "Voice settings" }));
  h.api.refresh();
  assert.equal(h.api.getState().status, "active");
  assert.equal(h.api.getState().chatOpen, true);
  assert.equal(settings.classList.contains("shiki-meet-control"), true);
  assert.equal(h.context.getComputedStyle(settings).visibility, "visible");
  assert.equal(h.context.getComputedStyle(upgrade).visibility, "hidden");
  assert.equal(native.main.getAttribute("data-shiki-meet-discovering"), null);
  h.api.stop();
  assert.equal(h.context.getComputedStyle(upgrade).visibility, "visible");
});
