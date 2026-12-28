(function (root) {
  "use strict";

  // This is a visual layer over an already-running provider session. Native
  // buttons, media elements, and permission handling stay on the provider page.
  const STYLE_ID = "shiki-meet-style";
  const CHROME_ID = "shiki-meet-chrome";
  const PREFIX = "shiki-meet-";
  const END_GRACE_MS = 350;
  const ADAPTERS = {
    ChatGPT: {
      // The current ChatGPT web voice UI is inline in main. Older separate
      // voice dialogs are also accepted, but only with both real call actions.
      roots: ['[role="dialog"]', "main"],
      end: /^(?:end|exit|close) (?:voice(?: mode| chat| conversation)?|conversation|call)$/i,
      mic: /^(?:(?:mute|unmute)(?: (?:microphone|mic|audio))?|(?:turn|switch) (?:off|on) (?:microphone|mic))$/i
    }
  };
  const CSS = `
.${PREFIX}root {
  position: fixed !important; inset: 0 !important; width: 100vw !important;
  height: 100vh !important; height: 100dvh !important;
  max-width: none !important; max-height: none !important; margin: 0 !important;
  border: 0 !important; border-radius: 0 !important;
  background: #202124 !important;
  color: #e8eaed !important; box-shadow: none !important;
  transform: none !important; translate: none !important;
  z-index: 38 !important; color-scheme: dark;
  --bg-primary: #292a2d; --bg-secondary: #33373b; --bg-tertiary: #3c4043;
  --text-primary: #e8eaed; --text-secondary: #bdc1c6; --text-tertiary: #bdc1c6;
  --main-surface-primary: #292a2d; --main-surface-secondary: #33373b;
  --main-surface-tertiary: #3c4043;
}
.${PREFIX}unclip {
  overflow: visible !important; clip: auto !important; clip-path: none !important;
  contain: none !important; transform: none !important; translate: none !important;
  filter: none !important; perspective: none !important; isolation: auto !important;
  z-index: auto !important;
}
.${PREFIX}stage {
  position: fixed !important; inset: 136px 24px 104px auto !important;
  width: 360px !important; height: auto !important; min-width: 0 !important;
  margin: 0 !important; border-radius: 0 0 16px 16px !important; overflow: clip !important;
  background: #fff !important; color: #202124 !important; color-scheme: light;
  --bg-primary: #fff; --bg-secondary: #f1f3f4; --bg-tertiary: #e8eaed;
  --text-primary: #202124; --text-secondary: #5f6368; --text-tertiary: #5f6368;
  --main-surface-primary: #fff; --main-surface-secondary: #f1f3f4;
  --main-surface-tertiary: #e8eaed;
  --color-text: #202124; --color-token-text-primary: #202124;
  --color-text-emphasis: #202124; --color-text-toolbar-action: #5f6368;
  --color-token-main-surface-primary: #fff; --color-surface-tertiary: #f1f3f4;
  --color-background-composer-action-bar: #f1f3f4;
  --app-color-background-elevated-secondary: #f1f3f4;
  --color-background-primary-soft-alpha: #f1f3f4;
}
.${PREFIX}stage [data-composer-dark][data-composer-layout] {
  background: #f1f3f4 !important; color: #202124 !important; color-scheme: light;
  --color-text: #202124; --color-token-text-primary: #202124;
  --color-text-emphasis: #202124; --color-text-toolbar-action: #5f6368;
  --color-token-main-surface-primary: #fff; --color-surface-tertiary: #f1f3f4;
  --color-background-composer-action-bar: #f1f3f4;
  --app-color-background-elevated-secondary: #f1f3f4;
  --color-background-primary-soft-alpha: #f1f3f4;
}
.${PREFIX}root:where(:not([data-shiki-meet-discovering])) [data-app-shell-header-obstacle="true"] :is(button, [role="button"]):not(.${PREFIX}control):not([role="dialog"] *, [role="menu"] *, [role="listbox"] *) { visibility: hidden !important; pointer-events: none !important; }
.${PREFIX}root [data-app-shell-header-obstacle="true"] div:is(.bg-surface, [class~="browser:bg-surface"]):not([role="dialog"], [role="menu"], [role="listbox"]):not([role="dialog"] *, [role="menu"] *, [role="listbox"] *) { background: transparent !important; }
.${PREFIX}stage [data-thread-scroll-footer="true"] div[class*="background-"][class~="bg-surface"] { background: #fff !important; }
.${PREFIX}stage div[class*="background-"][class*="fade-"][class~="from-surface"] { background-image: linear-gradient(to top, #fff 0%, transparent 100%) !important; }
.${PREFIX}stage .thread-scroll-container { overflow-x: hidden !important; overflow-y: auto !important; overscroll-behavior: contain; }
.${PREFIX}stage:not(.${PREFIX}chat-open):where(:not([data-shiki-meet-discovering])), .${PREFIX}stage:not(.${PREFIX}chat-open):where(:not([data-shiki-meet-discovering])) * { visibility: hidden !important; }
.${PREFIX}stage:not(.${PREFIX}chat-open) { pointer-events: none !important; }
.${PREFIX}stage .${PREFIX}control, .${PREFIX}stage .${PREFIX}control * { visibility: visible !important; }
.${PREFIX}orb, .${PREFIX}orb * { visibility: hidden !important; pointer-events: none !important; }
.${PREFIX}control {
  position: fixed !important; top: auto !important; right: auto !important;
  bottom: max(24px, env(safe-area-inset-bottom)) !important;
  left: calc(50% + var(--shiki-meet-offset)) !important;
  transform: translateX(-50%) !important; width: 56px !important; height: 56px !important;
  min-width: 56px !important; min-height: 56px !important; max-width: none !important;
  border: 0 !important; border-radius: 50% !important; padding: 15px !important;
  background: #3c4043 !important; color: #f1f3f4 !important; box-shadow: none !important;
  display: inline-flex !important; align-items: center !important; justify-content: center !important;
  z-index: 2147483646 !important; cursor: pointer !important; pointer-events: auto !important;
}
.${PREFIX}control:hover { background: #4b5056 !important; }
.${PREFIX}control:focus-visible { outline: 3px solid #8ab4f8 !important; outline-offset: 4px !important; }
.${PREFIX}control:disabled, .${PREFIX}control[aria-disabled="true"] { opacity: .5 !important; cursor: default !important; }
.${PREFIX}control svg { width: 24px !important; height: 24px !important; flex-shrink: 0 !important; }
.${PREFIX}end { background: #ea4335 !important; width: 72px !important; min-width: 72px !important; border-radius: 32px !important; }
.${PREFIX}end:hover { background: #d93025 !important; }
.${PREFIX}muted { background: #ea4335 !important; }
#${CHROME_ID} { position: fixed; inset: 0; pointer-events: none; z-index: 39; color: #e8eaed; font: 400 14px/1.5 Arial, sans-serif; }
#${CHROME_ID} button { font: inherit; cursor: pointer; pointer-events: auto; }
#${CHROME_ID} button:focus-visible { outline: 3px solid #8ab4f8; outline-offset: 4px; }
#${CHROME_ID} .${PREFIX}tile { position: absolute; inset: 72px 24px 104px; border: 1px solid #3c4043; border-radius: 16px; background: #292a2d; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; }
#${CHROME_ID}.${PREFIX}chat-open .${PREFIX}tile { right: 400px; }
#${CHROME_ID} .${PREFIX}profile { display: flex; flex-direction: column; align-items: center; gap: 24px; max-width: calc(100% - 48px); border: 0; border-radius: 16px; padding: 16px; background: transparent; color: #e8eaed; }
#${CHROME_ID} .${PREFIX}avatar { display: grid; place-items: center; width: 160px; height: 160px; border-radius: 50%; overflow: hidden; background: #185abc; color: #fff; font-size: 64px; line-height: 1; }
#${CHROME_ID} .${PREFIX}avatar img { width: 100%; height: 100%; object-fit: cover; }
#${CHROME_ID} .${PREFIX}name { max-width: 100%; overflow-wrap: anywhere; font-size: 26px; line-height: 1.25; font-weight: 500; text-align: center; }
#${CHROME_ID} .${PREFIX}profile-error { max-width: min(420px, 80%); margin: 0; color: #f6c7c3; text-align: center; font-size: 13px; }
#${CHROME_ID} .${PREFIX}chat-toggle { position: absolute; bottom: max(28px, env(safe-area-inset-bottom)); right: 28px; display: grid; place-items: center; width: 48px; height: 48px; border: 0; border-radius: 50%; background: #3c4043; color: #e8eaed; }
#${CHROME_ID} .${PREFIX}chat-toggle[aria-expanded="true"] { background: #d2e3fc; color: #174ea6; }
#${CHROME_ID} .${PREFIX}chat-toggle svg, #${CHROME_ID} .${PREFIX}chat-close svg { width: 24px; height: 24px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
#${CHROME_ID} .${PREFIX}chat-header { position: absolute; top: 72px; right: 24px; width: 360px; height: 64px; box-sizing: border-box; border-radius: 16px 16px 0 0; background: #fff; color: #202124; display: flex; align-items: center; justify-content: space-between; padding: 12px 14px 12px 24px; }
#${CHROME_ID} .${PREFIX}chat-header[hidden], #${CHROME_ID} .${PREFIX}chat-toggle[hidden] { display: none; }
#${CHROME_ID} .${PREFIX}chat-heading { margin: 0; font: 500 18px/1.4 Arial, sans-serif; }
#${CHROME_ID} .${PREFIX}chat-close { display: grid; place-items: center; width: 40px; height: 40px; border: 0; border-radius: 50%; background: transparent; color: #5f6368; }
#${CHROME_ID} .${PREFIX}chat-close:hover { background: #f1f3f4; }
#${CHROME_ID} .${PREFIX}heading { position: absolute; top: 24px; left: 28px; margin: 0; font-size: 16px; font-weight: 500; letter-spacing: .1px; }
@media (max-width: 600px) {
  .${PREFIX}control { bottom: max(20px, env(safe-area-inset-bottom)) !important; width: 48px !important; height: 48px !important; min-width: 48px !important; min-height: 48px !important; padding: 12px !important; }
  .${PREFIX}end { width: 64px !important; min-width: 64px !important; }
  .${PREFIX}dense { width: 44px !important; height: 44px !important; min-width: 44px !important; min-height: 44px !important; padding: 10px !important; }
  .${PREFIX}stage { inset: 136px 16px 164px !important; width: auto !important; }
  #${CHROME_ID} .${PREFIX}tile, #${CHROME_ID}.${PREFIX}chat-open .${PREFIX}tile { inset: 72px 16px 104px; }
  #${CHROME_ID} .${PREFIX}avatar { width: 128px; height: 128px; font-size: 52px; }
  #${CHROME_ID} .${PREFIX}profile { gap: 20px; }
  #${CHROME_ID} .${PREFIX}name { font-size: 22px; }
  #${CHROME_ID} .${PREFIX}chat-header { left: 16px; right: 16px; width: auto; }
  #${CHROME_ID} .${PREFIX}chat-toggle { right: 16px; bottom: max(20px, env(safe-area-inset-bottom)); width: 44px; height: 44px; }
  #${CHROME_ID}.${PREFIX}chat-open .${PREFIX}profile, #${CHROME_ID}.${PREFIX}chat-open .${PREFIX}profile-error { visibility: hidden; pointer-events: none; }
  #${CHROME_ID}.${PREFIX}chat-open .${PREFIX}tile { background: transparent; border-color: transparent; }
  #${CHROME_ID} .${PREFIX}heading { top: 20px; left: 20px; font-size: 15px; }
}
@media (prefers-reduced-motion: reduce) { .${PREFIX}control { transition: none !important; } }
`;

  let provider = "";
  let title = "Live conversation";
  let labels = {};
  let profile = { name: "", avatar: "" };
  let onEditProfile = null;
  let editingProfile = false;
  let chatOpen = false;
  let nativeStage = null;
  let chromeElements = null;
  let enabled = false;
  let status = "idle";
  let onEnded = null;
  let observer = null;
  let refreshTimer = null;
  let endTimer = null;
  let activeRoot = null;
  let controls = [];
  const marked = new Map();
  const offsets = new Map();
  const attributes = new Map();

  function label(element) {
    return String(element.getAttribute("aria-label") || element.getAttribute("title") || element.textContent || "")
      .replace(/\s+/g, " ").trim();
  }

  function visible(element) {
    if (!element || !element.isConnected || element.hidden) return false;
    const style = root.getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden") return false;
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function controlKind(element, adapter) {
    const text = label(element);
    if (adapter.end.test(text)) return "end";
    if (adapter.mic.test(text)) return "mic";
    if (/^(?:(?:turn|switch) (?:on|off) (?:camera|video)|(?:start|stop) (?:camera|video)|camera)$/i.test(text)) return "camera";
    if (/^(?:(?:turn|switch) (?:on|off) )?(?:captions|closed captions)$/i.test(text)) return "captions";
    if (/^(?:share (?:screen|your screen)|stop (?:sharing|screen sharing))$/i.test(text)) return "share";
    if (/^(?:more options|options|settings|voice settings|change voice|choose voice)$/i.test(text)) return "options";
    return "";
  }

  function findSurface() {
    const adapter = ADAPTERS[provider];
    if (!adapter) return null;
    // New/replaced native controls do not yet have our visibility override.
    // Synchronously bypass only Shiki's collapsed-chat rule while measuring;
    // provider-hidden controls still stay hidden. This attribute is intentionally
    // outside the observer filter, so the measurement cannot schedule itself.
    const measuring = [activeRoot, !chatOpen ? nativeStage : null].filter(Boolean)
      .map((element) => ({ element, previous: element.getAttribute("data-shiki-meet-discovering") }));
    measuring.forEach(({ element }) => element.setAttribute("data-shiki-meet-discovering", ""));
    try {
      const candidates = adapter.roots.flatMap((selector) => Array.from(root.document.querySelectorAll(selector))).filter(visible);
      for (const element of candidates) {
        const found = Array.from(element.querySelectorAll('button, [role="button"]')).filter(visible)
          .map((button) => ({ button, kind: controlKind(button, adapter) })).filter((entry) => entry.kind);
        // Never restyle authentication, setup, or permission dialogs. Both actual
        // call actions must coexist inside the same native surface.
        if (!found.some((entry) => entry.kind === "end") || !found.some((entry) => entry.kind === "mic")) continue;
        return { element, controls: found };
      }
      return null;
    } finally {
      measuring.forEach(({ element, previous }) => {
        if (previous === null) element.removeAttribute("data-shiki-meet-discovering");
        else element.setAttribute("data-shiki-meet-discovering", previous);
      });
    }
  }

  function mark(element, name) {
    let names = marked.get(element);
    if (!names) { names = new Set(); marked.set(element, names); }
    if (element.classList.contains(name)) return;
    element.classList.add(name);
    names.add(name);
  }

  function unclipAncestors(element, stopAt) {
    for (let parent = element.parentElement; parent && parent !== stopAt && parent !== root.document.body; parent = parent.parentElement) {
      mark(parent, `${PREFIX}unclip`);
    }
  }

  function ownedAttribute(element, name, value) {
    let previous = attributes.get(element);
    if (!previous) { previous = new Map(); attributes.set(element, previous); }
    if (!previous.has(name)) previous.set(name, element.getAttribute(name));
    if (element.getAttribute(name) !== value) element.setAttribute(name, value);
  }

  function setMarkedClass(element, name, active) {
    if (active) mark(element, name);
    else if (marked.get(element)?.delete(name)) element.classList.remove(name);
  }

  function clearMarks() {
    marked.forEach((names, element) => names.forEach((name) => element.classList.remove(name)));
    marked.clear();
    offsets.forEach((previous, element) => {
      if (previous.value) element.style.setProperty("--shiki-meet-offset", previous.value, previous.priority);
      else element.style.removeProperty("--shiki-meet-offset");
    });
    offsets.clear();
    attributes.forEach((previous, element) => previous.forEach((value, name) => {
      if (value === null) element.removeAttribute(name);
      else element.setAttribute(name, value);
    }));
    attributes.clear();
    root.document.getElementById(CHROME_ID)?.remove();
    activeRoot = null;
    controls = [];
    nativeStage = null;
    chromeElements = null;
  }

  function textLabel(key, fallback) { return typeof labels[key] === "string" && labels[key].trim() ? labels[key] : fallback; }

  function icon(button, path) {
    const span = root.document.createElement("span");
    span.setAttribute("aria-hidden", "true");
    span.innerHTML = `<svg viewBox="0 0 24 24">${path}</svg>`;
    button.appendChild(span);
  }

  function updateProfile(value = {}) {
    profile = {
      name: Array.from(String(value.name || "").replace(/\s+/g, " ").trim()).slice(0, 60).join(""),
      avatar: /^data:image\/(?:png|jpe?g|webp|gif);base64,/i.test(value.avatar || "") ? value.avatar : ""
    };
    if (!chromeElements) return getState();
    const name = profile.name || textLabel("you", "You");
    const initials = name.split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0] || "").join("").toLocaleUpperCase();
    chromeElements.name.textContent = name;
    chromeElements.profile.setAttribute("aria-label", `${textLabel("editProfile", "Edit profile")}: ${name}`);
    chromeElements.profile.title = textLabel("editProfile", "Edit profile");
    chromeElements.avatar.textContent = "";
    if (profile.avatar) {
      const image = root.document.createElement("img");
      image.src = profile.avatar;
      image.alt = "";
      image.setAttribute("aria-hidden", "true");
      image.addEventListener("error", () => {
        if (chromeElements && image.parentElement === chromeElements.avatar) chromeElements.avatar.textContent = initials;
      });
      chromeElements.avatar.appendChild(image);
    } else {
      chromeElements.avatar.textContent = initials;
    }
    return getState();
  }

  async function editProfile() {
    if (editingProfile || !onEditProfile) return;
    editingProfile = true;
    const currentChrome = chromeElements;
    currentChrome.profile.setAttribute("aria-busy", "true");
    currentChrome.error.textContent = "";
    let ok = false;
    try { ok = await onEditProfile() !== false; } catch { /* Keep the call visible on popup failure. */ }
    editingProfile = false;
    if (!enabled || chromeElements !== currentChrome) return;
    currentChrome.profile.removeAttribute("aria-busy");
    if (!ok) currentChrome.error.textContent = textLabel("openSettingsFailed", "Couldn't open settings. Try the extension toolbar icon.");
  }

  function syncChat() {
    if (!chromeElements) return;
    const open = chatOpen && !!nativeStage;
    setMarkedClass(chromeElements.chrome, `${PREFIX}chat-open`, open);
    chromeElements.chatHeader.hidden = !open;
    chromeElements.chatToggle.hidden = !nativeStage;
    chromeElements.chatToggle.setAttribute("aria-expanded", String(open));
    if (nativeStage) {
      if (!nativeStage.id) ownedAttribute(nativeStage, "id", "shiki-meet-native-chat");
      chromeElements.chatToggle.setAttribute("aria-controls", nativeStage.id);
      setMarkedClass(nativeStage, `${PREFIX}chat-open`, open);
    }
  }

  function toggleChat(next) {
    if (!enabled || !nativeStage || !chromeElements) return getState();
    chatOpen = typeof next === "boolean" ? next : !chatOpen;
    syncChat();
    (chatOpen ? chromeElements.chatClose : chromeElements.chatToggle).focus();
    return getState();
  }

  function onKeyDown(event) {
    if (event.key !== "Escape" || event.defaultPrevented || !chatOpen) return;
    // Let the provider's settings/menu handle its own Escape before ours.
    if (event.target?.closest?.('[role="dialog"], [role="menu"], [role="listbox"]')) return;
    event.preventDefault();
    toggleChat(false);
  }

  function ensureChrome() {
    if (!root.document.getElementById(STYLE_ID)) {
      const style = root.document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = CSS;
      (root.document.head || root.document.documentElement).appendChild(style);
    }
    if (root.document.getElementById(CHROME_ID)) return;
    const chrome = root.document.createElement("div");
    chrome.id = CHROME_ID;
    const heading = root.document.createElement("p");
    heading.className = `${PREFIX}heading`;
    heading.textContent = title;
    const tile = root.document.createElement("div");
    tile.className = `${PREFIX}tile`;
    const profileButton = root.document.createElement("button");
    profileButton.className = `${PREFIX}profile`;
    profileButton.type = "button";
    profileButton.disabled = !onEditProfile;
    profileButton.addEventListener("click", editProfile);
    const avatar = root.document.createElement("span");
    avatar.className = `${PREFIX}avatar`;
    avatar.setAttribute("aria-hidden", "true");
    const name = root.document.createElement("span");
    name.className = `${PREFIX}name`;
    profileButton.appendChild(avatar);
    profileButton.appendChild(name);
    const error = root.document.createElement("p");
    error.className = `${PREFIX}profile-error`;
    error.setAttribute("role", "status");
    tile.appendChild(profileButton);
    tile.appendChild(error);
    const chatToggle = root.document.createElement("button");
    chatToggle.type = "button";
    chatToggle.className = `${PREFIX}chat-toggle`;
    chatToggle.setAttribute("aria-label", textLabel("chat", "Chat"));
    chatToggle.title = textLabel("chat", "Chat");
    chatToggle.addEventListener("click", () => toggleChat());
    icon(chatToggle, '<path d="M4 4h16v12H8l-4 4Z"/><path d="M8 8h8M8 12h5"/>');
    const chatHeader = root.document.createElement("div");
    chatHeader.className = `${PREFIX}chat-header`;
    chatHeader.hidden = true;
    const chatHeading = root.document.createElement("h2");
    chatHeading.className = `${PREFIX}chat-heading`;
    chatHeading.textContent = textLabel("inCallMessages", "In-call messages");
    const chatClose = root.document.createElement("button");
    chatClose.type = "button";
    chatClose.className = `${PREFIX}chat-close`;
    chatClose.setAttribute("aria-label", textLabel("closeChat", "Close chat"));
    chatClose.addEventListener("click", () => toggleChat(false));
    icon(chatClose, '<path d="m6 6 12 12M18 6 6 18"/>');
    chatHeader.appendChild(chatHeading);
    chatHeader.appendChild(chatClose);
    chrome.appendChild(tile);
    chrome.appendChild(heading);
    chrome.appendChild(chatHeader);
    chrome.appendChild(chatToggle);
    root.document.body.appendChild(chrome);
    chromeElements = { chrome, profile: profileButton, avatar, name, error, chatHeader, chatToggle, chatClose };
    updateProfile(profile);
    syncChat();
  }

  function getState() { return { status, provider, controls: controls.map((entry) => entry.kind), chatOpen: chatOpen && !!nativeStage }; }

  function sessionStillMounted() {
    const adapter = ADAPTERS[provider];
    return activeRoot?.isConnected
      && controls.some((entry) => entry.kind === "end" && entry.button.isConnected && controlKind(entry.button, adapter) === "end")
      && controls.some((entry) => entry.kind === "mic" && entry.button.isConnected && controlKind(entry.button, adapter) === "mic");
  }

  function refresh() {
    if (!enabled) return getState();
    const surface = findSurface();
    if (!surface) {
      // A device/settings panel may temporarily hide the call while leaving its
      // controls mounted. Hiding a native session is not evidence that it ended.
      if (sessionStillMounted()) return getState();
      if (activeRoot && !endTimer) {
        // Providers can replace a portal while connecting or changing devices.
        // Give that replacement one bounded turn before declaring the call gone.
        endTimer = root.setTimeout(() => {
          endTimer = null;
          if (!enabled || findSurface() || sessionStillMounted()) { if (enabled) refresh(); return; }
          const callback = onEnded;
          stop();
          status = "ended";
          callback?.();
        }, END_GRACE_MS);
      }
      return getState();
    }
    if (endTimer) { root.clearTimeout(endTimer); endTimer = null; }
    const changed = activeRoot !== surface.element || controls.length !== surface.controls.length
      || controls.some((entry, index) => entry.button !== surface.controls[index].button || entry.kind !== surface.controls[index].kind);
    if (changed) clearMarks();
    activeRoot = surface.element;
    controls = surface.controls;
    status = "active";
    mark(activeRoot, `${PREFIX}root`);
    unclipAncestors(activeRoot, root.document.body);
    // Stable class prefix observed on ChatGPT's inline conversation area. Its
    // live transcript, generated UI, and composer remain native and interactive.
    nativeStage = Array.from(activeRoot.children).find((element) => /(?:^|\s)WorkspaceContent-/.test(element.className || "")) || null;
    if (nativeStage) mark(nativeStage, `${PREFIX}stage`);
    activeRoot.querySelectorAll('[data-realtime-voice-orb="true"][aria-hidden="true"], [data-testid="avatar-overlay-voice-orb"]').forEach((element) => mark(element, `${PREFIX}orb`));
    ensureChrome();
    syncChat();
    const order = { mic: 0, camera: 1, captions: 2, share: 3, options: 4, end: 5 };
    const sorted = controls.slice().sort((a, b) => order[a.kind] - order[b.kind]);
    const dense = root.innerWidth <= 600 && sorted.length > 4;
    const gap = dense ? 48 : root.innerWidth <= 600 ? 58 : 68;
    sorted.forEach(({ button, kind }, index) => {
      unclipAncestors(button, activeRoot);
      mark(button, `${PREFIX}control`);
      if (kind === "end") mark(button, `${PREFIX}end`);
      setMarkedClass(button, `${PREFIX}dense`, dense);
      const muted = kind === "mic" && /^(?:unmute|(?:turn|switch) on)/i.test(label(button));
      if (muted) mark(button, `${PREFIX}muted`);
      else if (marked.get(button)?.delete(`${PREFIX}muted`)) button.classList.remove(`${PREFIX}muted`);
      if (!offsets.has(button)) offsets.set(button, { value: button.style.getPropertyValue("--shiki-meet-offset"), priority: button.style.getPropertyPriority("--shiki-meet-offset") });
      const offset = `${(index - (sorted.length - 1) / 2) * gap - (dense ? 32 : 0)}px`;
      if (button.style.getPropertyValue("--shiki-meet-offset") !== offset) button.style.setProperty("--shiki-meet-offset", offset);
    });
    return getState();
  }

  function queueRefresh() {
    if (!enabled || refreshTimer) return;
    refreshTimer = root.setTimeout(() => { refreshTimer = null; refresh(); }, 80);
  }

  function stop() {
    enabled = false;
    observer?.disconnect();
    observer = null;
    if (refreshTimer) root.clearTimeout(refreshTimer);
    if (endTimer) root.clearTimeout(endTimer);
    refreshTimer = null;
    endTimer = null;
    root.removeEventListener("resize", queueRefresh);
    root.removeEventListener("keydown", onKeyDown);
    clearMarks();
    root.document.getElementById(STYLE_ID)?.remove();
    onEnded = null;
    onEditProfile = null;
    editingProfile = false;
    chatOpen = false;
    status = "idle";
    return getState();
  }

  function start(options = {}) {
    stop();
    provider = options.provider || "";
    title = typeof options.title === "string" && options.title.trim() ? options.title.trim() : "Live conversation";
    labels = options.labels || {};
    updateProfile(options.profile || {});
    onEditProfile = typeof options.onEditProfile === "function" ? options.onEditProfile : null;
    if (!ADAPTERS[provider]) return getState();
    enabled = true;
    status = "waiting";
    onEnded = typeof options.onEnded === "function" ? options.onEnded : null;
    observer = new root.MutationObserver(queueRefresh);
    observer.observe(root.document.documentElement, { childList: true, subtree: true, attributes: true,
      attributeFilter: ["aria-label", "aria-pressed", "aria-hidden", "title", "hidden", "class", "style"] });
    root.addEventListener("resize", queueRefresh);
    root.addEventListener("keydown", onKeyDown);
    return refresh();
  }

  root.ShikiMeetSkin = Object.freeze({ start, stop, refresh, getState, updateProfile, toggleChat });
})(globalThis);
