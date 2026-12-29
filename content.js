(function () {
  const FRAME_ID = "shiki-docs-skin-frame";
  const STYLE_ID = "shiki-docs-skin-style";
  const HOST_SOURCE = "shiki-host";
  const SKIN_SOURCE = "shiki-docs-skin";
  const STORAGE_KEY = "shikiDocsSkinEnabled";
  const PROFILE_KEY = "shikiProfileImage";
  const PROFILE_NAME_KEY = "shikiProfileName";
  const RICH_KEY = "shikiRichFormatting";
  const IMAGE_CONTROL_KEY = "shikiImageControl";
  const CAPABILITIES_KEY = "shikiDetectedCapabilities";
  const NATIVE_CONTROL_MASK_CLASS = "shiki-native-control-suppressed";
  const NATIVE_RETURN_ID = "shiki-native-return";
  const NATIVE_HANDOFF_KEY = "shikiNativeFeatureHandoff";
  const SYNC_INTERVAL_MS = 1500;
  const CAPABILITY_REFRESH_MS = 5 * 60 * 1000;
  const STARTUP_TIMEOUT_MS = 8000;
  const MODEL_SWITCH_TIMEOUT_MS = 12000;
  const ROUTE_WATCH_MS = 1500;
  const SKIN_ORIGIN = new URL(chrome.runtime.getURL("index.html")).origin;
  const ADAPTERS = globalThis.ShikiProviderAdapters || null;
  const EXTENSION_VERSION = chrome.runtime.getManifest().version;
  const CAPABILITY_SCHEMA_VERSION = ADAPTERS?.CAPABILITY_SCHEMA_VERSION || 1;
  // Capability snapshots are per-browser-session performance hints, so they
  // live in chrome.storage.session when available (cleared when Chrome exits;
  // the background script grants content scripts access). storage.local is the
  // fallback for older Chrome builds only.
  const capabilityStorage = chrome.storage.session || chrome.storage.local;

  // A cold service worker may not have granted content-script session access
  // yet. Cached capabilities are optional hints: denial is a cache miss, and
  // both read/write callbacks must consume lastError to avoid browser warnings.
  function readCapabilityCache(callback) {
    try {
      capabilityStorage.get({ [CAPABILITIES_KEY]: {} }, (result) => {
        const failed = !!chrome.runtime.lastError;
        const cached = !failed && result?.[CAPABILITIES_KEY];
        callback(cached && typeof cached === "object" && !Array.isArray(cached) ? cached : {});
      });
    } catch {
      callback({});
    }
  }

  function writeCapabilityCache(cached) {
    try {
      capabilityStorage.set({ [CAPABILITIES_KEY]: cached }, () => { void chrome.runtime.lastError; });
    } catch {
      // The live in-memory snapshot remains usable if persistence is denied.
    }
  }

  // Routes on supported hosts are shared with the document-start shield.
  const isSupportedRoute = globalThis.ShikiPage.supported;

  // Coarse route family used to key/invalidate capability caches: the first
  // path segment groups "/", "/c/…", "/chat/…", "/search/…" style app areas.
  function routeFamily(pathname = location.pathname) {
    const segment = String(pathname || "/").split("/").filter(Boolean)[0] || "root";
    return segment.toLowerCase();
  }

  // Development diagnostics for the capability cache (surfaced in the popup's
  // diagnostics section; in-memory only, never persisted).
  const cacheStats = { hits: 0, misses: 0, invalidations: 0, lastScanDurationMs: 0, startupHits: 0, startupValidationMs: 0 };

  // The content script now runs at document_end (not document_idle) so the
  // workspace appears as soon as the DOM exists. Provider apps hydrate their
  // controls afterwards, so early scans that find no trigger retry with
  // backoff instead of caching a false "unavailable" for the whole TTL.
  const PAGE_START = Date.now();
  let earlyScanRetries = 0;
  let routeHydrationStartedAt = PAGE_START;
  let initialCapabilityScanComplete = false;
  let startupState = { status: "waiting", reason: "" };
  let startupCacheValidated = false;
  let startupCacheCandidate = null;
  let startupValidationPromise = null;
  let startupValidationTimer = 0;
  let liveCapabilityScanStarted = false;
  let fingerprintRouteKey = "";
  let fingerprintRoutePromise = null;
  let fingerprintStateKey = "";
  let fingerprintStatePromise = null;

  const PROVIDERS = {
    "chatgpt.com": {
      name: "ChatGPT",
      defaultModel: { id: "chatgpt", label: "ChatGPT" },
      conversationPatterns: ["/c/"],
      conversationSelectors: ['a[href*="/c/"]']
    },
    "chat.openai.com": {
      name: "ChatGPT",
      defaultModel: { id: "chatgpt", label: "ChatGPT" },
      conversationPatterns: ["/c/"],
      conversationSelectors: ['a[href*="/c/"]']
    },
    "claude.ai": {
      name: "Claude",
      defaultModel: { id: "sonnet-5.6", label: "Sonnet 5.6" },
      conversationPatterns: ["/chat/"],
      conversationSelectors: ['a[href*="/chat/"]']
    },
    "gemini.google.com": {
      name: "Gemini",
      defaultModel: { id: "auto", label: "Auto" },
      conversationPatterns: ["/app/"],
      conversationSelectors: ['a[href*="/app/"]']
    },
    "grok.com": {
      name: "Grok",
      defaultModel: { id: "grok", label: "Grok" },
      conversationPatterns: ["/c/", "/chat/"],
      conversationSelectors: ['a[href*="/c/"]', 'a[href*="/chat/"]']
    },
    "chat.deepseek.com": {
      name: "DeepSeek",
      defaultModel: { id: "deepseek", label: "DeepSeek" },
      conversationPatterns: ["/a/chat/s/", "/chat/s/"],
      conversationSelectors: ['a[href*="/a/chat/s/"]', 'a[href*="/chat/s/"]']
    },
    "copilot.microsoft.com": {
      name: "Copilot",
      defaultModel: { id: "copilot", label: "Copilot" },
      conversationPatterns: ["/chats/", "/chat/"],
      conversationSelectors: ['a[href*="/chats/"]', 'a[href*="/chat/"]']
    },
    "www.perplexity.ai": {
      name: "Perplexity",
      defaultModel: { id: "best", label: "Best" },
      conversationPatterns: ["/search/", "/page/"],
      conversationSelectors: ['a[href*="/search/"]', 'a[href*="/page/"]']
    },
    "www.meta.ai": {
      name: "Meta AI",
      defaultModel: { id: "muse-spark", label: "Muse Spark" },
      conversationPatterns: ["/c/", "/chat/"],
      conversationSelectors: ['a[href*="/c/"]', 'a[href*="/chat/"]']
    },
    "meta.ai": {
      name: "Meta AI",
      defaultModel: { id: "muse-spark", label: "Muse Spark" },
      conversationPatterns: ["/c/", "/chat/"],
      conversationSelectors: ['a[href*="/c/"]', 'a[href*="/chat/"]']
    },
    "character.ai": {
      name: "Character.AI",
      defaultModel: { id: "pipsqueak-3", label: "PipSqueak 3" },
      conversationPatterns: ["/chat/"],
      conversationSelectors: ['a[href*="/chat/"]']
    },
    "poe.com": {
      name: "Poe",
      defaultModel: { id: "assistant", label: "Assistant" },
      conversationPatterns: ["/chat/"],
      conversationSelectors: ['a[href*="/chat/"]']
    },
    "pi.ai": {
      name: "Pi",
      defaultModel: { id: "pi", label: "Pi" },
      conversationPatterns: ["/talk/", "/chat/"],
      conversationSelectors: ['a[href*="/talk/"]', 'a[href*="/chat/"]']
    },
    "hey.pi.ai": {
      name: "Pi",
      defaultModel: { id: "pi", label: "Pi" },
      conversationPatterns: ["/talk/", "/chat/"],
      conversationSelectors: ['a[href*="/talk/"]', 'a[href*="/chat/"]']
    },
    "chat.mistral.ai": {
      name: "Vibe",
      defaultModel: { id: "vibe", label: "Vibe" },
      conversationPatterns: ["/chat/"],
      conversationSelectors: ['a[href*="/chat/"]']
    },
    "chat.qwen.ai": {
      name: "Qwen",
      defaultModel: { id: "qwen3.7-plus", label: "Qwen3.7-Plus" },
      conversationPatterns: ["/c/", "/chat/"],
      conversationSelectors: ['a[href*="/c/"]', 'a[href*="/chat/"]']
    },
    "www.kimi.com": {
      name: "Kimi",
      defaultModel: { id: "instant", label: "Instant" },
      conversationPatterns: ["/chat/", "/c/"],
      conversationSelectors: ['a[href*="/chat/"]', 'a[href*="/c/"]']
    }
  };

  let frame = null;
  let frameReady = false;
  // Do not probe a site until the initial preference read has enabled Shiki.
  let enabled = false;
  let voicePassthrough = false;
  let nativePassthrough = "";
  let nativeReturnHref = "";
  let nativeInteractionEpoch = 0;
  let nativeScanTrigger = null;
  let voiceHandoffPending = false;
  let voiceStartWasUnavailable = false;
  let voiceLaunchControl = null;
  let voiceLifecycleObserver = null;
  let syncTimer = 0;
  let profileImage = "";
  let profileName = "";
  // When on, assistant turns are reverse-engineered from the host's rendered
  // markdown into a structured AST (see extractBlocks) so the skin can show
  // headings/lists/code/etc. Toggled from the popup; persisted in storage.
  let richFormatting = true;
  let imageControl = "composer";
  let historyLoading = false;
  let historyHasMore = true;
  // Sidebar (conversation list) lazy loading, mirrored to the skin.
  let conversationsLoading = false;
  let conversationsHasMore = true;
  let detectedCapabilities = null;
  let livePickerScope = null;
  let capabilityScanPromise = null;
  let modelSwitchInProgress = false;
  let lastCapabilityScan = 0;
  let capabilityErrorRetries = 0;
  let lastFrameRemountAt = 0;
  let frameRemountWindowStart = 0;
  let frameRemountCount = 0;
  let frameKeeperObserver = null;
  let lastPostedState = null;
  let nativeControlMaskDepth = 0;
  let pendingSubmission = null;
  let uncertainSubmission = null;

  // Cache of converted image sources (blob:/tainted -> data: URL). The cache is
  // bounded because data URLs are base64-expanded strings and can otherwise pin a
  // lot of tab memory in image-heavy chats.
  const IMAGE_CACHE_MAX_ENTRIES = 24;
  const IMAGE_CACHE_MAX_BYTES = 24 * 1024 * 1024;
  const IMAGE_CACHE_MAX_ITEM_BYTES = 4 * 1024 * 1024;
  const IMAGE_CONVERT_MAX_SOURCE_BYTES = 8 * 1024 * 1024;
  const IMAGE_CONVERT_MAX_EDGE = 1600;
  const IMAGE_CONVERT_MAX_PIXELS = 2560000;
  const IMAGE_CONVERT_MAX_IN_FLIGHT = 6;
  const IMAGE_CONVERT_TIMEOUT_MS = 10000;
  const IMAGE_CONVERT_JPEG_QUALITY = 0.86;
  const imageDataCache = new Map();
  const imageConverting = new Map();
  let imageDataCacheTotalBytes = 0;
  let imageReferences = new WeakMap();
  let nextImageId = 0;

  function provider() {
    const local = PROVIDERS[location.hostname] || {
      name: "AI",
      defaultModel: { id: "default", label: "Default" },
      conversationPatterns: [],
      conversationSelectors: ["a[href]"]
    };
    const shared = ADAPTERS?.PROVIDERS?.[local.name];
    return shared?.defaultModel ? { ...local, defaultModel: shared.defaultModel } : local;
  }

  function cleanText(value) {
    return String(value || "")
      .replace(/\s+/g, " ")
      .replace(/\b(new chat|delete|archive|share|more|options)\b/gi, "")
      .trim();
  }

  // Menu navigation words are meaningful capability evidence (notably Claude's
  // "More models"). Keep them intact while normalizing only whitespace.
  function surfaceOptionText(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function absoluteHref(href) {
    try {
      return new URL(href, location.origin).href;
    } catch {
      return "";
    }
  }

  // Stable conversation identity: canonical path with query/hash stripped, and
  // provider-specific slug normalization (Perplexity retitles its slugs, which
  // used to create one duplicate "Perplexity" row per title change).
  function normalizeId(href, index) {
    const url = absoluteHref(href);
    if (!url) return `conversation-${index + 1}`;
    if (ADAPTERS?.canonicalConversationId) {
      return ADAPTERS.canonicalConversationId(provider().name, url) || `conversation-${index + 1}`;
    }
    return new URL(url).pathname || `conversation-${index + 1}`;
  }

  function titleFromDocument() {
    const rawTitle = (globalThis.ShikiPage?.originalTitle() ?? document.title)
      .replace(/\s*[-|]\s*(ChatGPT|Claude|Gemini|Grok|DeepSeek|Copilot|Perplexity|Meta AI|Character\.AI|Poe|Pi|Vibe|Mistral|Qwen|Kimi).*$/i, "")
      .replace(/^ChatGPT\s*[-|]\s*/i, "");

    return cleanText(rawTitle) || "Conversation Name";
  }

  function isConversationHref(href, config) {
    const normalized = absoluteHref(href);
    if (!normalized) return false;
    return config.conversationPatterns.some((pattern) => normalized.includes(pattern));
  }

  // History links usually survive every token of a streaming reply. Cache
  // only their resolved identity and still read the current title each time.
  const conversationLinks = new WeakMap();

  function extractConversations() {
    const config = provider();
    const seen = new Set();
    const anchors = config.conversationSelectors.flatMap((selector) => Array.from(document.querySelectorAll(selector)));
    const conversations = [];

    for (let index = 0; index < anchors.length && conversations.length < 200; index++) {
      const anchor = anchors[index];
      const raw = anchor.getAttribute("href");
      let link = conversationLinks.get(anchor);
      if (!link || link.raw !== raw) {
        const href = absoluteHref(raw);
        if (!href || !config.conversationPatterns.some((pattern) => href.includes(pattern))) continue;
        link = { raw, href, id: normalizeId(href, index) };
        conversationLinks.set(anchor, link);
      }
      const { href, id } = link;
      if (seen.has(id)) continue;

      const title = cleanText(anchor.textContent) || titleFromDocument();
      if (!title || title.length < 2) continue;

      seen.add(id);
      conversations.push({
        id,
        href,
        title,
        label: title
      });
    }

    if (!conversations.length) {
      conversations.push({
        id: normalizeId(location.href, 0) || "current",
        href: location.href,
        title: titleFromDocument(),
        label: "Tab 1"
      });
    }

    return conversations;
  }

  function extractActiveConversation(conversations) {
    const exact = conversations.find((conversation) => conversation.href === location.href);
    if (exact) return exact;

    // Match by canonical id so query strings and retitled slugs still resolve
    // to the already-listed row instead of a phantom duplicate.
    const currentId = normalizeId(location.href, 0);
    const idMatch = conversations.find((conversation) => conversation.id === currentId);
    if (idMatch) return idMatch;

    const currentPath = location.pathname;
    const pathMatch = conversations.find((conversation) => {
      try {
        return new URL(conversation.href).pathname === currentPath;
      } catch {
        return false;
      }
    });

    // A fresh chat can have a populated sidebar. Never attach its local notes
    // to the first historical conversation while the new link is still absent.
    if (pathMatch) return pathMatch;
    const title = titleFromDocument();
    return { id: currentId, href: location.href, title, label: title };
  }

  const chatControls = provider().name === "ChatGPT" ? globalThis.ShikiChatGPTControls.create({
    composer: findComposer, modelPicker: visibleModelTrigger,
    activeModel: () => extractModel(true)?.label || "", activeEffort: () => extractEffort()?.label || "",
    visible: isElementVisible, readState: nativeToggleState, wait: waitForDom,
    hover: hoverOpen, optionLabel: nativeOptionLabel
  }) : null;

  // Scope limited picker evidence to the originating page and account UI.
  // This binding stays in the tab and is never serialized or sent to the skin.
  function currentPickerScope() {
    const account = safeQuery('[data-testid="accounts-profile-button"], [data-testid="profile-button"], button[aria-label*="profile menu" i]');
    return { trigger: visibleModelTrigger(), href: location.href, account,
      label: account && [account.getAttribute("aria-label"), account.textContent].join("\n") };
  }

  function samePickerScope(scope) {
    if (!scope || document.hidden) return false;
    const now = currentPickerScope();
    return !!scope.trigger && scope.trigger === now.trigger && scope.account === now.account
      && scope.label === now.label && scope.href === now.href;
  }

  function expireLivePickerRows() {
    if (!livePickerScope || samePickerScope(livePickerScope)) return;
    livePickerScope = null;
    if (detectedCapabilities) detectedCapabilities = ADAPTERS.sanitizeCapabilitySnapshot("ChatGPT",
      { ...detectedCapabilities, toggles: [], toggleStates: {}, activeEffort: "" }, EXTENSION_VERSION);
    lastCapabilityScan = 0;
    window.setTimeout(() => discoverCapabilities(false), 200);
  }

  // Feature navigation is independent of model/effort menus.
  function chatGPTNavigationRoots() {
    return Array.from(document.querySelectorAll('nav, aside, [role="navigation"], #stage-slideover-sidebar, [data-testid="sidebar"]'))
      .filter((el) => !isShikiOwnedNode(el));
  }

  function nativeFeatureLabel(el) {
    return (surfaceOptionText(el.getAttribute("aria-label")) || surfaceOptionText(el.textContent) || surfaceOptionText(el.getAttribute("title")))
      .replace(/\s+(?:new|beta)$/i, "");
  }

  function nativeFeatureHref(el) {
    const raw = el.getAttribute("href");
    if (!raw) return "";
    try {
      const url = new URL(raw, location.href);
      return url.origin === location.origin && isSupportedRoute(url.pathname) ? url.href : "";
    } catch { return ""; }
  }

  function chatGPTFeatureControls(roots = chatGPTNavigationRoots()) {
    const found = Object.create(null);
    const candidates = new Set(roots.flatMap((root) => Array.from(root.querySelectorAll('a[href], button, [role="menuitem"], [role="button"]'))));
    for (const el of candidates) {
      // Most sidebar links are conversations. Skip them before triggering any
      // layout reads, even if a conversation is named after a native feature.
      const rawHref = el.getAttribute("href");
      if (/^\/(?:c|g|project|projects)\//i.test(rawHref)) continue;
      if (isShikiOwnedNode(el) || !isElementVisible(el) || el.disabled || (el.form && el.type === "submit")
        || el.closest('[aria-disabled="true"], [disabled], [data-disabled]:not([data-disabled="false"]), [hidden], [inert], [data-message-author-role], [data-content-search-unit-key], article')) continue;
      const label = nativeFeatureLabel(el);
      const href = nativeFeatureHref(el);
      if (rawHref && !href) continue;
      const path = href ? new URL(href).pathname : "";
      // A chat or a legacy project named Health is not the Health dashboard.
      if (/\/(?:c|g|project|projects)\//i.test(path)) continue;
      if (/^health$/i.test(label)) found.health ||= el;
      if ((!href || /^\/skydive(?:\/|$)/i.test(path))
        && (/^(?:(?:open|start) )?skydive$/i.test(label) || /^(?:open-)?skydive-button$/i.test(el.getAttribute("data-testid")))) found.skydive ||= el;
      // The dot can be renamed; its observed /dots link is stronger evidence
      // than its user-defined display name. Never match arbitrary chat text.
      if (/^\/dots(?:\/|$)/i.test(path) || /^(?:your\s+dot|dots?)$/i.test(label)) found.dot ||= el;
      if (/^(?:more|more tools|more apps)$/i.test(label)) found.more ||= el;
    }
    return found;
  }

  function findChatGPTFeatureControl(feature, roots) {
    return chatGPTFeatureControls(roots)[feature] || null;
  }

  function nativeInteractiveElements(nodes = messageNodes()) {
    if (provider().name !== "ChatGPT") return [];
    const found = new Set();
    const selector = 'iframe, canvas, form, input:not([type="hidden"]), select, textarea, button, [role="button"], [role="checkbox"], [role="slider"], [role="switch"], details';
    nodes.forEach((node, index) => {
      if (detectAuthor(node, index) !== "assistant") return;
      node.querySelectorAll(selector).forEach((el) => {
        // Normal transcript actions are not generated interactive experiences.
        const action = el.closest('[role="toolbar"], [data-testid*="copy" i], [data-testid*="feedback" i], [data-testid*="message-actions" i], [data-testid*="conversation-actions" i], [data-testid*="regenerate" i], [data-testid*="thumb" i]');
        if (action || el.closest('[aria-hidden="true"]')) return;
        const label = cleanText(el.getAttribute("aria-label") || el.getAttribute("title") || el.textContent || "");
        if (/^(?:copy(?:\s+code|\s+response|\s+message)?|good response|bad response|rate response|thumbs?(?:[ -]+)(?:up|down)|read aloud|regenerate(?: response)?|retry|edit(?: message)?|share|more actions|branch(?: in new chat)?)(?:\s|$)/i.test(label)) return;
        if (!isShikiOwnedNode(el) && isElementVisible(el)) found.add(el);
      });
    });
    // Count live response components, not each input nested inside one form.
    return Array.from(found).filter((el) => {
      for (let parent = el.parentElement; parent; parent = parent.parentElement) {
        if (found.has(parent)) return false;
      }
      return true;
    });
  }

  function isMobileChatGPTWeb() {
    return navigator.userAgentData?.mobile === true || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
  }

  function nativeFeaturesFromPage(nodes) {
    if (provider().name !== "ChatGPT") return null;
    const { health, dot, more } = chatGPTFeatureControls();
    const interactiveCount = nativeInteractiveElements(nodes).length;
    return {
      items: [
        { id: "health", label: "Health", available: !!health || !!more },
        { id: "dot", label: dot ? nativeFeatureLabel(dot) || "Dots" : "Dots", available: !!dot || !isMobileChatGPTWeb() },
        { id: "interactive", label: "Interactive content", available: interactiveCount > 0 },
        { id: "skydive", label: "Skydive", available: true },
        { id: "persistent", label: "Persistent mode", available: true }
      ],
      interactiveCount
    };
  }

  // Epoch checks stop a probe that was already awaiting native hydration when
  // the user handed control to Health, Dots, or voice. Cancellation is not a
  // failed capability scan and must not replace the last verified snapshot.
  function nativeProbeAllowed(epoch = nativeInteractionEpoch) {
    return enabled && !voicePassthrough && !nativePassthrough && epoch === nativeInteractionEpoch;
  }

  async function prepareNativeHandoff() {
    nativePassthrough = "pending";
    nativeInteractionEpoch += 1;
    const epoch = nativeInteractionEpoch;
    const trigger = nativeScanTrigger;
    if (capabilityScanPromise) await capabilityScanPromise;
    if (!enabled || nativePassthrough !== "pending" || epoch !== nativeInteractionEpoch) return;
    // Close only the picker this probe owned, before exposing native content.
    // Escape after voice starts could dismiss the voice/permissions surface.
    if (trigger?.isConnected) {
      await closeCapabilitySurface(trigger, () => enabled && nativePassthrough === "pending" && epoch === nativeInteractionEpoch);
      if (!enabled || nativePassthrough !== "pending" || epoch !== nativeInteractionEpoch) return;
    }
    nativeControlMaskDepth = 0;
    document.documentElement.classList.remove(NATIVE_CONTROL_MASK_CLASS);
    return epoch;
  }

  async function openNativeFeature(feature) {
    if (provider().name !== "ChatGPT" || !["health", "dot", "interactive", "skydive", "persistent"].includes(feature)) return;
    if (modelSwitchInProgress || nativePassthrough) {
      notifySkin("native-feature-result", { feature, ok: false, reason: "busy" });
      return;
    }
    if (feature === "persistent") return selectChatGPTSetting("Persistent mode");
    const interactive = feature === "interactive" ? nativeInteractiveElements()[0] : null;
    if (feature === "interactive" && !interactive) {
      notifySkin("native-feature-result", { feature, ok: false, reason: "not-available" });
      return;
    }
    const handoffEpoch = await prepareNativeHandoff();
    if (!enabled || nativePassthrough !== "pending" || handoffEpoch !== nativeInteractionEpoch) return;
    let control = feature === "interactive" ? null : findChatGPTFeatureControl(feature);
    let more = null;
    if (!control && feature === "skydive") {
      control = findChatGPTFeatureControl(feature, Array.from(document.querySelectorAll('header, [role="banner"], #ds-sidebar')));
    }
    if (!control && (feature === "health" || feature === "skydive")) {
      more = findChatGPTFeatureControl("more");
      if (more) {
        const selector = '[role="menu"], [role="dialog"], [data-radix-popper-content-wrapper]';
        const before = new Set(document.querySelectorAll(selector));
        more.click();
        const deadline = Date.now() + 1200;
        do {
          await waitForDom(80);
          if (!enabled || nativePassthrough !== "pending" || handoffEpoch !== nativeInteractionEpoch) return;
          const controlled = more.getAttribute("aria-controls");
          const roots = Array.from(document.querySelectorAll(selector)).filter((root) => !before.has(root) || (controlled && root.id === controlled));
          control = findChatGPTFeatureControl(feature, [...chatGPTNavigationRoots(), ...roots]);
        } while (!control && Date.now() < deadline);
      }
    }
    if (!control && feature === "skydive") {
      if (more?.getAttribute("aria-expanded") === "true") more.click();
      more = null;
      const pending = () => enabled && nativePassthrough === "pending" && handoffEpoch === nativeInteractionEpoch;
      const target = await chatControls.select("Skydive", null, pending).catch(() => null);
      if (!pending()) return;
      control = target?.handoff;
    }
    const dotFallback = feature === "dot" && !control && !isMobileChatGPTWeb();
    if (!control && !interactive && !dotFallback) {
      if (more?.getAttribute("aria-expanded") === "true") more.click();
      nativePassthrough = "";
      notifySkin("native-feature-result", { feature, ok: false, reason: "not-available" });
      postState(true);
      return;
    }
    nativeReturnHref = location.href;
    notifySkin("native-feature-result", { feature, ok: true });
    suspendForNativeFeature(feature);
    if (interactive) {
      interactive.scrollIntoView({ block: "center", behavior: "instant" });
    } else if (control) {
      spaClick(control);
    } else {
      // Official documented Dots entrypoint; Health deliberately has no guess.
      location.assign(`${location.origin}/dots`);
    }
  }

  function modelSelectors() {
    const host = location.hostname;
    if (host.includes("chatgpt") || host.includes("openai")) {
      // ChatGPT folds the model picker into the composer's effort pill: opening it
      // shows the reasoning levels plus a current-model row that expands the model
      // list. The pill carries no testid/aria-label, but its class is stable. Older
      // top-bar switcher selectors are kept as fallbacks.
      return ['button.__composer-pill', '[data-testid="model-switcher-dropdown-button"]', 'button[data-testid*="model-switcher" i]', '[role="button"][data-testid*="model-switcher" i][aria-haspopup]', 'button[aria-haspopup][aria-label*="model picker" i]', 'button[aria-haspopup][aria-label*="select model" i]', 'form button[aria-haspopup][aria-label*="reasoning" i]', 'form button[aria-haspopup][aria-label*="thinking level" i]'];
    }
    if (host.includes("claude")) {
      return ['[data-testid="model-selector-dropdown"]', 'button[aria-haspopup="listbox"]', 'button[aria-label*="model" i]'];
    }
    if (host.includes("gemini")) {
      // Gemini's "mode picker" button (Material) is the trigger; its visible pill
      // only shows an abbreviated name ("Flash-Lite"). The aria-label-based
      // selectors target the real button; the pill div is a last-resort fallback.
      return ['button[aria-label*="mode picker" i]', 'button[aria-label*="currently" i]', '.logo-pill-label-container'];
    }
    if (host.includes("grok")) {
      return [
        'button[aria-label*="model" i]:not([aria-label*="voice" i])',
        'button[aria-label*="mode" i]:not([aria-label*="voice" i])',
        'button[data-testid*="model" i]',
        'button[data-testid*="mode" i]:not([data-testid*="voice" i])'
      ];
    }
    if (host.includes("deepseek")) {
      return [
        'button[aria-label*="model" i]:not([aria-label*="deepthink" i]):not([aria-label*="thinking" i])',
        'button[aria-label*="mode" i]:not([aria-label*="deepthink" i]):not([aria-label*="thinking" i])',
        'button[data-testid*="model" i]',
        'button[data-testid*="mode" i]:not([data-testid*="deepthink" i]):not([data-testid*="thinking" i])',
        '[class*="model" i] button',
        '[class*="mode" i] button:not([aria-label*="deepthink" i]):not([aria-label*="thinking" i])'
      ];
    }
    if (host.includes("perplexity")) {
      return [
        'button[aria-label*="model" i]:not([aria-label*="voice" i])',
        'button[aria-label*="mode" i]:not([aria-label*="voice" i])',
        'button[data-testid*="model" i]',
        'button[data-testid*="mode" i]:not([data-testid*="voice" i])'
      ];
    }
    if (host.includes("poe")) {
      return ['button[aria-label*="bot" i]', 'button[aria-label*="model" i]', 'button[data-testid*="bot" i]', 'button[data-testid*="model" i]'];
    }
    if (host.includes("character")) {
      return ['button[aria-label*="chat style" i]', 'button[aria-label*="model" i]', 'button[data-testid*="chat-style" i]', 'button[data-testid*="model" i]', '[class*="chat-style" i] button'];
    }
    if (host.includes("kimi")) {
      // Kimi's .current-model contains the model name and its effort.
      return [
        '[role="button"][aria-label*="model" i]:not([aria-label*="voice" i])',
        'button[aria-label*="model" i]:not([aria-label*="voice" i])',
        'button[data-testid*="model" i]',
        '.current-model',
        '.chat-editor-action'
      ];
    }
    if (host.includes("mistral")) {
      // Vibe's current Fast/Think/Research trigger has no aria-label or model/
      // mode class. Its composer-row ancestor is the stable discriminator from
      // settings and voice menus elsewhere on the page.
      return [
        '[class*="chat-input-row"] button[aria-haspopup="menu"]:not([aria-label*="voice" i])',
        'button[aria-label*="mode" i]:not([aria-label*="voice" i]):not([aria-label*="live" i])',
        'button[data-testid*="mode" i]:not([data-testid*="voice" i])'
      ];
    }
    if (host.includes("copilot") || host.includes("meta.ai") || host.includes("qwen")) {
      // Voice/live controls also carry "mode" in their labels ("Voice Mode" on
      // Vibe); they must never be treated as the model/mode picker. Custom
      // comboboxes are often DIVs with button/combobox roles (Qwen's "Select
      // Model" is one), so role-based selectors come before tag-based ones.
      return [
        '[role="button"][aria-label*="model" i]:not([aria-label*="voice" i])',
        '[role="combobox"][aria-label*="model" i]',
        '[aria-haspopup="listbox"][aria-label*="model" i]:not([aria-label*="voice" i])',
        'button[aria-label*="model" i]:not([aria-label*="voice" i])',
        'button[aria-label*="mode" i]:not([aria-label*="voice" i]):not([aria-label*="live" i])',
        'button[data-testid*="model" i]',
        'button[data-testid*="mode" i]:not([data-testid*="voice" i])',
        '[class*="model" i] button:not([aria-label*="voice" i])',
        '[class*="mode" i] button:not([aria-label*="voice" i])'
      ];
    }
    // Pi is a single-assistant experience without a consumer model picker.
    return [];
  }

  // Providers with reasoning/mode choices generally expose them from the same
  // picker as the model. The provider-specific navigation in switchEffort opens the right
  // nested row before selecting a leaf, avoiding the old broad "thinking" click
  // that could flip a toggle instead of selecting an effort.
  function effortSelectors() {
    const host = location.hostname;
    if (host.includes("qwen")) {
      // "Select Mode" opens Qwen's tools menu. The reasoning effort is a
      // separate Ant combobox whose visible label contains the active value.
      return ['.qwen-select-thinking-label', 'input[role="combobox"][aria-label="Thinking"]'];
    }
    if (host.includes("perplexity")) {
      // Search workflows live in a second composer menu, separate from Model.
      return ['button[aria-haspopup="menu"][aria-pressed]'];
    }
    return modelSelectors();
  }

  function inlinePrimaryControl() {
    if (!location.hostname.includes("deepseek")) return null;
    return Array.from(document.querySelectorAll('[role="radio"][data-model-type], [role="radio"][aria-checked]'))
      .find((el) => isElementVisible(el)) || null;
  }

  function voiceSelectors() {
    const host = location.hostname;
    if (host.includes("chatgpt") || host.includes("openai")) {
      return ['button[data-testid*="voice" i]', 'button[aria-label*="voice mode" i]', 'button[aria-label*="voice" i]'];
    }
    if (host.includes("claude")) {
      return ['button[data-testid*="voice" i]', 'button[aria-label*="voice" i]', 'button[aria-label*="microphone" i]'];
    }
    if (host.includes("gemini")) {
      // Web dictation is not Gemini Live. Chrome's Ask Gemini panel is outside
      // this page; only an actual in-page Live entry can be handed through.
      return ['button[aria-label*="Gemini Live" i]', 'button[aria-label="Start Live" i]', 'button[aria-label="Open Live" i]', 'button[data-testid="gemini-live-button"]'];
    }
    if (host.includes("grok")) {
      return ['button[data-testid*="voice" i]', 'button[aria-label*="voice" i]', 'button[aria-label*="talk" i]'];
    }
    if (host.includes("deepseek")) return [];
    if (host.includes("meta.ai")) {
      return ['button[aria-label*="voice" i]', 'button[aria-label*="talk" i]', 'button[data-testid*="voice" i]'];
    }
    if (host.includes("character")) {
      return ['button[aria-label*="call" i]', 'button[aria-label*="voice" i]', 'button[data-testid*="call" i]'];
    }
    if (host === "pi.ai" || host === "hey.pi.ai") {
      return ['button[aria-label*="voice" i]', 'button[aria-label*="talk" i]', 'button[aria-label*="microphone" i]'];
    }
    if (host.includes("copilot") || host.includes("poe") || host.includes("mistral") || host.includes("qwen") || host.includes("kimi")) {
      return ['button[aria-label*="voice" i]', 'button[aria-label*="microphone" i]', 'button[data-testid*="voice" i]'];
    }
    return [];
  }

  function findVoiceControl() {
    return voiceSelectors().map(safeQuery).find((el) => isElementVisible(el)) || null;
  }

  function controlModelLabel(element, providerName) {
    const texts = [element.getAttribute("aria-label") || "", element.innerText || element.textContent || ""]
      .flatMap((text) => text.split(/\r?\n/)).map(surfaceOptionText).filter(Boolean);
    // A structured label learned from the actual menu has priority over regex
    // prefixes (GPT-7 Nebula must never become GPT-7 on the next sync).
    const learned = detectedCapabilities?.models || [];
    if (providerName === "ChatGPT") {
      const badge = texts.map(ADAPTERS.chatGPTBadge).find(Boolean);
      if (badge) return badge.model;
    }
    for (const text of texts) {
      const cleaned = text.replace(/^(?:(?:select|choose|change|current) (?:model|bot|style)|model|currently)\s*[:,]?\s*/i, "");
      const exact = learned.find((label) => ADAPTERS?.modelIdentityMatches(label, cleaned));
      if (exact) return exact;
    }
    // Unknown names are accepted only from a short, isolated native label.
    // The provider's generic placeholder is not an observed model.
    for (const text of texts) {
      const label = ADAPTERS?.nativeModelLabel(providerName, text);
      if (label && !/\b(?:currently|model picker|select model|change bot)\b/i.test(label)) {
        const config = ADAPTERS.PROVIDERS[providerName] || {};
        const known = [...learned, ...(config.models || []).map((model) => model.label)].sort((a, b) => b.length - a.length);
        // Closed controls may append the selected reasoning value. Exact
        // identities (including newly learned Max/Pro variants) always win.
        if (!known.some((model) => ADAPTERS.modelIdentityMatches(model, label))) {
          for (const model of known) {
            const index = label.toLowerCase().indexOf(model.toLowerCase());
            if (index < 0) continue;
            const suffix = label.slice(index + model.length).trim();
            // Claude abbreviates Extra High to "Extra" in its closed picker.
            // This is an effort suffix only after a known model; an exact
            // observed variant above still keeps its full native identity.
            const effortSuffix = providerName === "Claude" && /^extra$/i.test(suffix) ? "Extra High" : suffix;
            if ((config.effortLabels || []).some((effort) => effort.toLowerCase() === effortSuffix.toLowerCase())) return model;
          }
        }
        return label;
      }
    }
    return ADAPTERS?.recognizeModels(providerName, texts)[0] || "";
  }

  function extractModel(observedOnly = false) {
    const config = provider();
    const host = location.hostname;

    // Pills can split a short model badge and an effort into adjacent spans.
    if (host.includes("chatgpt") || host.includes("openai")) {
      const pill = document.querySelector("button.__composer-pill");
      if (pill && isElementVisible(pill) && !pill.closest?.('[data-message-author-role], [data-content-search-unit-key], article, [hidden], [inert]')) {
        const spans = Array.from(pill.querySelectorAll("span")).map((span) => cleanText(span.textContent || "").trim());
        const texts = [pill.getAttribute("aria-label") || "", pill.textContent || "", ...spans];
        const structured = spans.some(ADAPTERS.chatGPTEffort) && spans.map(ADAPTERS.chatGPTBadge).find(Boolean);
        let label = structured?.model || texts.map(ADAPTERS.chatGPTBadge).find(Boolean)?.model;
        if (!label) label = texts.map((text) => detectedCapabilities?.models?.find((model) => ADAPTERS?.modelIdentityMatches(model, text))).find(Boolean);
        if (!label && /^(?:GPT[-\s]?\d|o\d|Default\b)/i.test(pill.innerText || pill.textContent || "")) {
          label = controlModelLabel(pill, config.name);
        }
        if (!label) label = ADAPTERS?.recognizeModels(config.name, texts)[0];
        if (!label) {
          const badge = texts.find((text) => /^(?:\d+\.\d+|\d+(?:\.\d+)*\s+(?:Sol(?:\s+Work)?|Terra|Luna|Astra|Pro))$/i.test(text));
          if (badge) label = ADAPTERS?.recognizeModels(config.name, [`GPT-${badge}`])[0];
        }
        if (!label) label = (texts.length > 2 ? texts.slice(2) : texts)
          .map((text) => ADAPTERS?.nativeModelLabel(config.name, text)).find(Boolean);
        if (label) return { id: label.toLowerCase().replace(/[^a-z0-9.]+/g, "-"), label };
        return observedOnly ? null : config.defaultModel;
      }
    }

    // Resolve short Gemini badges only when the native menu disambiguates
    // the version. The same "Flash" pill has represented several releases.
    if (host.includes("gemini")) {
      const btn = document.querySelector('button[aria-label*="mode picker" i]')
        || document.querySelector('button[aria-label*="currently" i]');
      const m = btn && (btn.getAttribute("aria-label") || "").match(/currently\s+(.+)$/i);
      if (m) {
        const short = m[1].trim().replace(/[,\s]+(?:Low|Medium|High|Standard|Extended|Deep Think)(?: thinking)?$/i, "");
        const learned = (detectedCapabilities?.models || []).filter((label) =>
          label.replace(/^Gemini\s+/i, "").replace(/^\d+(?:\.\d+)*\s+/, "").toLowerCase() === short.toLowerCase());
        const label = learned.length === 1 ? learned[0] : ADAPTERS?.nativeModelLabel("Gemini", short) || short;
        return { id: label.toLowerCase().replace(/[^a-z0-9.]+/g, "-"), label };
      }
    }

    // Read only native selector controls. Share the catalog recognizer with
    // discovery so new versions, hyphenated bot IDs and style names survive
    // both a closed-menu refresh and post-selection verification.
    for (const selector of modelSelectors()) {
      const el = document.querySelector(selector);
      if (!el) continue;
      if (!isElementVisible(el)) continue;
      if (config.name === "ChatGPT" && el.closest?.('[data-message-author-role], [data-content-search-unit-key], article, [hidden], [inert]')) continue;
      const label = controlModelLabel(el, config.name);
      if (label) return { id: label.toLowerCase().replace(/[^a-z0-9.]+/g, "-"), label };
    }

    return observedOnly ? null : config.defaultModel;
  }

  // Read reasoning/mode only from the closed provider picker. This avoids the
  // old full-page text scan, which confused ordinary conversation words such as
  // "high quality" for an active effort level. Operating modes (Grok, DeepSeek,
  // Vibe, Copilot) are recognized separately from reasoning levels but share
  // the same collapsed control.
  function extractEffort() {
    if (!ADAPTERS) return null;
    const texts = [];
    [...modelSelectors(), ...effortSelectors()].forEach((selector) => {
      const el = safeQuery(selector);
      if (!el || !isElementVisible(el)) return;
      if (provider().name === "ChatGPT") {
        if (el.closest?.('[data-message-author-role], [data-content-search-unit-key], article, [hidden], [inert]')) return;
        const parts = [el.getAttribute("aria-label"), el.innerText || el.textContent,
          ...Array.from(el.querySelectorAll("span"), (span) => span.textContent)];
        const effort = parts.map((part) => ADAPTERS.chatGPTBadge(part)?.effort || ADAPTERS.chatGPTEffort(part)).find(Boolean);
        if (effort) texts.push(effort);
        return;
      }
      const text = cleanText(`${el.getAttribute("aria-label") || ""} ${el.textContent || ""}`).slice(0, 180);
      if (text) texts.push(text);
    });
    if (location.hostname.includes("deepseek")) {
      document.querySelectorAll('[role="radio"][aria-checked="true"]').forEach((el) => {
        const text = cleanText(el.textContent || "").slice(0, 80);
        if (text) texts.unshift(text);
      });
    }
    const providerName = provider().name;
    const activeModel = extractModel(true)?.label || "";
    const effortTexts = activeModel ? texts.map((text) => {
      const escaped = activeModel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*");
      return text.replace(new RegExp(escaped, "gi"), "");
    }) : texts;
    // Normalize the abbreviated Claude badge only after removing the complete
    // model identity. ARIA and textContent can repeat the badge in one control.
    const normalizedEffortTexts = providerName === "Claude"
      ? effortTexts.map((text) => text.replace(/\bExtra\b(?!\s+High)/gi, "Extra High"))
      : effortTexts;
    const efforts = ADAPTERS.recognizeEfforts(providerName, normalizedEffortTexts);
    if (efforts.length) return { label: efforts[0], level: normOption(efforts[0]) };
    const modes = ADAPTERS.recognizeModes ? ADAPTERS.recognizeModes(providerName, texts) : [];
    return modes.length ? { label: modes[0], level: normOption(modes[0]), kind: "mode" } : null;
  }

  // While the model is replying, each host swaps its send button for a "stop"
  // control. That's the most reliable cross-provider "is generating" signal, so
  // we surface it to the skin to drive the thinking animation. Specific selectors
  // first, then a guarded generic fallback for when a provider's DOM shifts.
  function generatingSelectors() {
    const host = location.hostname;
    if (host.includes("chatgpt") || host.includes("openai")) {
      return ['button[data-testid="stop-button"]', 'button[aria-label="Stop streaming"]', 'button[aria-label*="stop" i]'];
    }
    if (host.includes("claude")) {
      return ['button[aria-label="Stop response"]', 'button[data-testid="stop-button"]', 'button[aria-label*="stop" i]'];
    }
    if (host.includes("gemini")) {
      return ['button[aria-label*="stop" i]', 'button.stop', 'button.send-button.stop'];
    }
    if (host.includes("grok")) {
      return ['button[aria-label*="stop" i]', 'button[data-testid*="stop" i]'];
    }
    if (host.includes("deepseek")) {
      return ['button[aria-label*="stop" i]', 'button[data-testid*="stop" i]', 'button[class*="stop" i]'];
    }
    if (host.includes("copilot") || host.includes("perplexity") || host.includes("meta.ai")
      || host.includes("character") || host.includes("poe") || host === "pi.ai" || host === "hey.pi.ai"
      || host.includes("mistral") || host.includes("qwen") || host.includes("kimi")) {
      return ['button[aria-label*="stop" i]', 'button[data-testid*="stop" i]', 'button[class*="stop" i]'];
    }
    return ['button[aria-label*="stop" i]'];
  }

  function isElementVisible(el) {
    if (!el || el.disabled || el.getAttribute("aria-disabled") === "true") return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function detectGenerating() {
    for (const selector of generatingSelectors()) {
      if (isElementVisible(safeQuery(selector))) return true;
    }
    return false;
  }

  function messageNodeSelectors() {
    const host = location.hostname;
    if (host.includes("chatgpt") || host.includes("openai")) {
      return ['[data-message-author-role]', '[data-content-search-unit-key$=":user"]', '[data-content-search-unit-key$=":assistant"]'];
    }
    if (host.includes("claude")) {
      return ['[data-testid="user-message"]', '[data-testid="assistant-message"]', ".font-claude-message"];
    }
    if (host.includes("gemini")) {
      return ["user-query", "model-response"];
    }
    if (host.includes("grok")) {
      return ['[data-message-author-role]', '[data-testid*="user-message" i]', '[data-testid*="assistant-message" i]'];
    }
    if (host.includes("deepseek")) {
      return ['[data-message-author-role]', '[data-role="user"]', '[data-role="assistant"]', '[data-testid*="user-message" i]', '[data-testid*="assistant-message" i]'];
    }
    if (host.includes("perplexity")) {
      // Perplexity renders question/answer pairs, not chat-role nodes. The
      // generic role selectors matched nothing here, which left existing
      // threads as a blank document in Shiki.
      return [
        '[data-testid="user-query"]',
        'div[class*="group/query"]',
        'h1[class*="query" i]',
        'div[id^="markdown-content-"]',
        '[data-testid="answer"]',
        '[data-message-author-role]'
      ];
    }
    if (host.includes("copilot") || host.includes("meta.ai")
      || host.includes("character") || host.includes("poe") || host === "pi.ai" || host === "hey.pi.ai"
      || host.includes("mistral") || host.includes("qwen") || host.includes("kimi")) {
      return ['[data-message-author-role]', '[data-role="user"]', '[data-role="assistant"]', '[data-testid*="user-message" i]', '[data-testid*="assistant-message" i]'];
    }
    return [];
  }

  function messageNodes() {
    if (provider().name === "ChatGPT") {
      // A single query preserves mixed old/new turns in document order. Prefer
      // the content unit when old author markers remain nested inside it.
      const nodes = Array.from(document.querySelectorAll(messageNodeSelectors().join(", ")));
      // querySelectorAll returns parents before their children. Only ancestors
      // can duplicate this turn, so never compare unrelated sibling messages.
      const seen = new Map();
      const redundant = new Set();
      for (const node of nodes) {
        const author = detectAuthor(node, 0);
        const unit = node.hasAttribute("data-content-search-unit-key");
        for (let parent = node.parentElement; parent; parent = parent.parentElement) {
          const outer = seen.get(parent);
          if (!outer || outer.author !== author) continue;
          // Prefer the content unit, then the innermost node of the same kind.
          redundant.add(outer.unit && !unit ? node : parent);
        }
        seen.set(node, { author, unit });
      }
      return nodes.filter((node) => !redundant.has(node));
    }
    let nodes = [];
    const seen = new Set();
    messageNodeSelectors().forEach((selector) => {
      try {
        Array.from(document.querySelectorAll(selector)).forEach((node) => {
          if (!seen.has(node)) {
            seen.add(node);
            nodes.push(node);
          }
        });
      } catch {
        /* ignore selector drift */
      }
    });
    if (!nodes.length) {
      nodes = Array.from(document.querySelectorAll(
        '[data-message-author-role], [data-testid="user-message"], [data-testid="assistant-message"], user-query, model-response'
      ));
    }

    return nodes;
  }

  function closestMessageNode(value) {
    const selectors = messageNodeSelectors();
    if (!selectors.length || !value) return null;
    const selector = selectors.join(", ");
    let node = value.nodeType === 1 ? value : value.parentElement;
    let legacyNode = null;
    while (node && node.nodeType === 1) {
      try {
        if (node.matches(selector)) {
          if (provider().name !== "ChatGPT" || node.hasAttribute("data-content-search-unit-key")) return node;
          if (!legacyNode) legacyNode = node;
        }
      } catch {
        return null;
      }
      node = node.parentElement;
    }
    return legacyNode;
  }

  function markMessageDirtyForNode(value) {
    const node = closestMessageNode(value);
    if (node) dirtyMessageNodes.add(node);
    else forceFullMessageScan = true;
  }

  function detectAuthor(node, index) {
    const role = (node.getAttribute && (
      node.getAttribute("data-message-author-role")
      || node.getAttribute("data-role")
      || node.getAttribute("data-author")
    )) || "";
    if (/user|human/i.test(role)) return "user";
    if (/assistant|bot|model|ai/i.test(role)) return "assistant";
    const unitRole = (node.getAttribute?.("data-content-search-unit-key") || "").match(/:(user|assistant)$/);
    if (unitRole) return unitRole[1];

    const tag = (node.tagName || "").toLowerCase();
    if (tag === "user-query") return "user";
    if (tag === "model-response") return "assistant";

    const hint = (node.getAttribute && (
      `${node.getAttribute("data-testid") || ""} ${node.getAttribute("id") || ""} ${node.getAttribute("class") || ""}`
    )) || "";
    if (/(^|[^a-z])(user|human|query|question)([^a-z]|$)/i.test(hint)) return "user";
    if (/assistant|model|response|answer|markdown-content|claude|gemini|bot/i.test(hint)) return "assistant";

    // Fallback: turns alternate, conventionally starting with the user.
    return index % 2 === 0 ? "user" : "assistant";
  }

  // ---- Reverse-engineer the host's rendered markdown -------------------------
  // ChatGPT/Claude/Gemini render the model's markdown into semantic HTML
  // (h1-6, p, ul/ol/li, pre/code, strong/em, a, blockquote, table, hr). We walk
  // that DOM back into a tiny, safe block/inline AST so the skin can re-render it
  // as a formatted document. The skin only ever receives this structured data and
  // builds DOM from it via textContent — raw host HTML is never forwarded.
  const BLOCK_CAP = 600; // max blocks per message (defensive)
  const RUN_CAP = 6000; // max inline runs per block (defensive)
  const MESSAGE_SCAN_TAIL_COUNT = 8;
  const MESSAGE_FULL_RECONCILE_MS = 15000;
  let blockCache = new WeakMap(); // node -> { text, sig, blocks }
  // Keep individual user turns distinct even when someone asks the same question twice.
  // Some providers re-create their DOM nodes but retain the native message ID.
  const localTurnIds = new WeakMap();
  // DOM node counters restart on navigation. Scope them to this page so a
  // restored frame cannot mistake a later row for the earlier question.
  const rowNamespace = globalThis.crypto?.randomUUID?.() || "page";
  let nextTurnId = 0;
  function userTurnId(node) {
    const id = node.getAttribute("data-message-id");
    if (id) return "native:" + id;
    if (!localTurnIds.has(node)) localTurnIds.set(node, "row:" + rowNamespace + ":" + ++nextTurnId);
    return localTurnIds.get(node);
  }

  let messageCache = new WeakMap(); // node -> { author, richFormatting, message }
  let dirtyMessageNodes = new WeakSet();
  let forceFullMessageScan = true;
  let lastFullMessageScan = 0;
  let lastStateConversationKey = "";

  // Search inside shadow roots (Gemini and other web components often hide the
  // rendered markdown there; a flat querySelector misses it).
  function queryInTree(root, selector) {
    if (!root || !root.querySelector) return null;
    try {
      const direct = root.querySelector(selector);
      if (direct) return direct;
    } catch {
      return null;
    }
    const elements = root.querySelectorAll ? root.querySelectorAll("*") : [];
    for (const el of elements) {
      if (el.shadowRoot) {
        const found = queryInTree(el.shadowRoot, selector);
        if (found) return found;
      }
    }
    return null;
  }

  // The element holding the rendered answer, skipping surrounding host chrome.
  // Ordered most-specific → generic; matches ChatGPT's .markdown.prose, Claude's
  // message body, and Gemini's model-response content.
  const CONTENT_ROOT_SELECTORS = [
    "[data-message-content]",
    ".markdown.prose",
    ".markdown",
    ".prose",
    "[class*='markdown']",
    ".font-claude-message",
    "message-content",
    ".model-response-text",
    ".response-content",
    "article"
  ];

  function contentRoot(node) {
    for (const selector of CONTENT_ROOT_SELECTORS) {
      const found = queryInTree(node, selector);
      if (found) return found;
    }
    // ChatGPT's newer transcript units wrap a screen-reader author heading
    // and the response in sibling elements, without a markdown class.
    if (/:assistant$/.test(node.getAttribute?.("data-content-search-unit-key") || "")) {
      const children = Array.from(node.children || []);
      if (children.length === 2 && isChatGPTAuthorHeading(children[0]) && children[1].tagName === "DIV") return children[1];
    }
    return node;
  }

  // Cheap structural signature so we re-parse when the host adds headings/lists/
  // code blocks during streaming even if total text length is unchanged.
  function structureFingerprint(root) {
    const tags = root.querySelectorAll("h1,h2,h3,h4,h5,h6,p,ul,ol,pre,blockquote,table,hr,code,img,strong,b,em,i,a,br");
    return Array.from(tags, (el) => el.tagName).join(",");
  }

  function isChatGPTAuthorHeading(el) {
    return el.tagName === "H4" && el.getAttribute("data-conversation-role") === "assistant"
      && /(?:^|\s)sr-only(?:\s|$)/.test(el.getAttribute("class") || "");
  }

  function isSkippable(el) {
    const tag = el.tagName;
    if (tag === "SVG" || tag === "BUTTON" || tag === "STYLE" || tag === "SCRIPT" || tag === "NOSCRIPT") return true;
    if (isChatGPTAuthorHeading(el)) return true;
    if (el.getAttribute("aria-hidden") === "true") return true;
    const testId = el.getAttribute("data-testid") || "";
    if (/copy|feedback|regenerate|thumb|message-actions|conversation-actions|toolbar|edit-message|branch/i.test(testId)) return true;
    const aria = el.getAttribute("aria-label") || "";
    if (/copy|regenerate|good response|bad response|edit message|read aloud/i.test(aria)) return true;
    const role = el.getAttribute("role") || "";
    if (role === "toolbar" || role === "menu") return true;
    return false;
  }

  // ---- Images ---------------------------------------------------------------
  const MIN_CONTENT_IMAGE = 48; // px; below this an <img> is treated as an icon/avatar

  // Is this <img> worth surfacing — a real content/generated image, not an icon,
  // avatar, or tiny inline glyph?
  function isContentImage(img) {
    if (!img || img.tagName !== "IMG") return false;
    const src = img.getAttribute("src") || img.currentSrc || "";
    if (!src) return false;
    if (/^data:image\/svg/i.test(src)) return false; // inline SVGs are almost always icons
    // Citation/source logos are wrapped in an <a href> to the source. They're never
    // real content (and the host renders them as tiny favicons), so drop them.
    if (img.closest("a[href]")) return false;
    const w = img.naturalWidth || img.width || parseInt(img.getAttribute("width") || "0", 10) || 0;
    const h = img.naturalHeight || img.height || parseInt(img.getAttribute("height") || "0", 10) || 0;
    if (w && h && w < MIN_CONTENT_IMAGE && h < MIN_CONTENT_IMAGE) return false;
    // Some source logos have a large natural size but the host displays them tiny
    // (e.g. a 128px publisher logo shown at 12px beside a citation). Trust the
    // on-page render size so they aren't surfaced as full-width content images.
    const rect = img.getBoundingClientRect();
    if (rect.width && rect.height && rect.width < MIN_CONTENT_IMAGE && rect.height < MIN_CONTENT_IMAGE) return false;
    if (img.closest('button, [data-testid*="avatar" i], [class*="avatar" i]')) return false;
    return true;
  }

  function dataUrlBytes(dataUrl) {
    return String(dataUrl || "").length;
  }

  function cacheImageDataUrl(src, dataUrl) {
    const bytes = dataUrlBytes(dataUrl);
    if (!src || !/^data:image\//i.test(dataUrl) || bytes > IMAGE_CACHE_MAX_ITEM_BYTES) return "";
    imageDataCacheTotalBytes -= imageDataCache.get(src)?.length || 0;
    imageDataCache.delete(src);
    imageDataCache.set(src, dataUrl);
    imageDataCacheTotalBytes += bytes;
    while (imageDataCache.size > IMAGE_CACHE_MAX_ENTRIES || imageDataCacheTotalBytes > IMAGE_CACHE_MAX_BYTES) {
      const oldest = imageDataCache.keys().next().value;
      imageDataCacheTotalBytes -= imageDataCache.get(oldest).length;
      imageDataCache.delete(oldest);
    }
    return dataUrl;
  }

  function clearImageDataCache() {
    imageDataCache.clear();
    imageReferences = new WeakMap();
    imageConverting.clear();
    imageDataCacheTotalBytes = 0;
  }

  function scaledImageDimensions(width, height) {
    if (!width || !height) return { width: 0, height: 0 };
    const edgeScale = Math.min(1, IMAGE_CONVERT_MAX_EDGE / Math.max(width, height));
    const pixelScale = Math.min(1, Math.sqrt(IMAGE_CONVERT_MAX_PIXELS / (width * height)));
    const scale = Math.min(edgeScale, pixelScale);
    return {
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale))
    };
  }

  // Keep local image payloads out of recurring transcript snapshots. Only the
  // content script can resolve these short-lived, conversation-local handles.
  function messageImage(img) {
    if (!isContentImage(img)) return null;
    const raw = (img.getAttribute("src") || img.currentSrc || "").trim();
    const local = /^(blob:|data:image\/)/i.test(raw);
    if (!local && !/^https:\/\//i.test(raw)) return null;
    if (/^data:/i.test(raw) && raw.length > IMAGE_CACHE_MAX_ITEM_BYTES) return null;
    let src = raw;
    if (local) {
      let reference = imageReferences.get(img);
      if (reference?.raw !== raw) {
        reference = { raw, id: "shiki-image:" + (++nextImageId) };
        imageReferences.set(img, reference);
      }
      src = reference.id;
    }
    const image = { src, alt: cleanText(img.getAttribute("alt") || "").slice(0, 200) };
    const width = img.naturalWidth || Number(img.getAttribute("width")) || img.width;
    const height = img.naturalHeight || Number(img.getAttribute("height")) || img.height;
    if (width > 0 && height > 0 && width <= 65535 && height <= 65535) {
      image.width = width;
      image.height = height;
    }
    // Reuse only explicit same-origin HTTPS renditions supplied by this
    // image. Signed URLs and unsupported descriptors keep their original src.
    const candidates = !local && img.getAttribute("srcset");
    if (candidates && candidates.length <= 8192) {
      try {
        const origin = new URL(raw).origin;
        const sizes = new Set();
        const entries = candidates.split(",");
        if (entries.length <= 12 && entries.every((candidate) => {
          const match = candidate.trim().match(/^(https:\/\/[^\s,]+)\s+([1-9]\d{0,4})w$/i);
          if (!match || sizes.has(match[2])) return false;
          sizes.add(match[2]);
          const url = new URL(match[1]);
          return url.origin === origin && !url.username && !url.password;
        })) image.srcset = candidates;
      } catch { /* malformed candidate, keep the original */ }
    }
    return image;
  }

  async function convertImageToDataUrl(img, src) {
    if (/^data:image\//i.test(src)) return src;
    if (!/^blob:/i.test(src)) return "";
    try {
      if (img.naturalWidth && img.naturalHeight) {
        const size = scaledImageDimensions(img.naturalWidth, img.naturalHeight);
        const canvas = document.createElement("canvas");
        canvas.width = size.width;
        canvas.height = size.height;
        const context = canvas.getContext("2d");
        context.drawImage(img, 0, 0, size.width, size.height);
        const url = canvas.toDataURL("image/jpeg", IMAGE_CONVERT_JPEG_QUALITY);
        if (url?.length > 64) return url;
      }
    } catch { /* unreadable canvas, try the existing local blob */ }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), IMAGE_CONVERT_TIMEOUT_MS);
    try {
      const response = await fetch(src, { signal: controller.signal });
      if (!response.ok || Number(response.headers.get("content-length")) > IMAGE_CONVERT_MAX_SOURCE_BYTES) return "";
      const blob = await response.blob();
      if (!/^image\//i.test(blob.type) || blob.size > IMAGE_CONVERT_MAX_SOURCE_BYTES) return "";
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = reader.onabort = () => resolve("");
        reader.readAsDataURL(blob);
      });
    } finally {
      window.clearTimeout(timeout);
    }
  }

  function localImageData(img, raw) {
    const cached = imageDataCache.get(raw);
    if (cached) {
      imageDataCache.delete(raw);
      imageDataCache.set(raw, cached);
      return cached;
    }
    if (imageConverting.has(raw)) return imageConverting.get(raw);
    if (imageConverting.size >= IMAGE_CONVERT_MAX_IN_FLIGHT) return "";
    const scope = imageReferences;
    const pending = convertImageToDataUrl(img, raw)
      .then((data) => scope === imageReferences ? cacheImageDataUrl(raw, data) : "")
      .catch(() => "")
      .finally(() => { if (scope === imageReferences) imageConverting.delete(raw); });
    imageConverting.set(raw, pending);
    return pending;
  }

  async function requestVisibleImages(ids) {
    if (!Array.isArray(ids) || !ids.length || ids.length > IMAGE_CONVERT_MAX_IN_FLIGHT) return;
    const scope = imageReferences;
    const requested = new Set(ids);
    const images = [];
    // One lookup pass per visible batch. Never accept URLs from the frame.
    for (const img of document.querySelectorAll("img")) {
      const ref = scope.get(img);
      if (!ref || !requested.has(ref.id) || ref.raw !== (img.getAttribute("src") || img.currentSrc || "").trim()) continue;
      images.push({ img, ref, data: localImageData(img, ref.raw) });
      if (images.length === requested.size) break;
    }
    const results = await Promise.all(images.map(async ({ img, ref, data }) => {
      const src = await data;
      return { id: ref.id, src: img.isConnected && scope.get(img) === ref
        && ref.raw === (img.getAttribute("src") || img.currentSrc || "").trim() ? src : "" };
    }));
    notifySkin("images-result", { ids, images: scope === imageReferences ? results : [] });
  }

  // Content images within a message (generated images, user-uploaded photos),
  // de-duplicated and resolved to renderable sources.
  function collectMessageImages(root) {
    let imgs = [];
    try {
      imgs = Array.from(root.querySelectorAll("img"));
    } catch {
      imgs = [];
    }
    const seen = new Set();
    const out = [];
    imgs.forEach((img) => {
      if (out.length >= 12) return;
      const image = messageImage(img);
      if (!image) return;
      const source = image.src.startsWith("shiki-image:") ? imageReferences.get(img).raw : image.src;
      if (seen.has(source)) return;
      seen.add(source);
      out.push(image);
    });
    return out.slice(0, 12);
  }

  // Preserve line breaks for transcript text; unlike cleanText() which collapses
  // whitespace (fine for titles, wrong for message bodies).
  function messageBodyText(node, author, assistantRoot = null) {
    const root = author === "assistant" ? assistantRoot || contentRoot(node)
      : queryInTree(node, "[data-message-content], .whitespace-pre-wrap, .user-message") || node;
    return String(root.innerText || root.textContent || "")
      .replace(/\u200B/g, "")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  // Block-level tags we don't descend into while gathering a block's inline text.
  const INLINE_STOP = new Set(["UL", "OL", "PRE", "BLOCKQUOTE", "TABLE", "P", "H1", "H2", "H3", "H4", "H5", "H6", "LI"]);

  function pushInline(el, runs, marks) {
    el.childNodes.forEach((child) => {
      if (runs.length >= RUN_CAP) return;
      if (child.nodeType === 3) {
        if (child.textContent) runs.push({ ...marks, text: child.textContent });
        return;
      }
      if (child.nodeType !== 1) return;
      const tag = child.tagName;
      if (tag === "BR") { runs.push({ ...marks, text: "\n" }); return; }
      if (isSkippable(child)) return;
      // DIV/SPAN are transparent wrappers on ChatGPT/Claude (not hard stops).
      if (tag === "DIV" || tag === "SPAN") {
        pushInline(child, runs, marks);
        return;
      }
      if (INLINE_STOP.has(tag)) return;
      const next = { ...marks };
      if (tag === "STRONG" || tag === "B") next.bold = true;
      if (tag === "EM" || tag === "I") next.italic = true;
      if (tag === "CODE" || tag === "KBD" || tag === "SAMP") next.code = true;
      if (tag === "DEL" || tag === "S" || tag === "STRIKE") next.strike = true;
      if (tag === "A") {
        const href = child.getAttribute("href") || "";
        if (href) next.href = href;
      }
      pushInline(child, runs, next);
    });
  }

  // Merge adjacent runs that share the same marks.
  function mergeRuns(raw) {
    const merged = [];
    raw.forEach((run) => {
      const last = merged[merged.length - 1];
      if (last
        && !!last.bold === !!run.bold && !!last.italic === !!run.italic
        && !!last.code === !!run.code && !!last.strike === !!run.strike
        && (last.href || "") === (run.href || "")) {
        last.text += run.text;
      } else {
        merged.push({ ...run });
      }
    });
    return merged.filter((run) => run.text !== "");
  }

  // Inline runs for an element, with adjacent same-mark runs merged to stay small.
  function inlineRuns(el) {
    const raw = [];
    pushInline(el, raw, {});
    return mergeRuns(raw);
  }

  // List-item text: hosts wrap each line in <p>/<div>. Collect those as segments
  // (title line, body line) joined with a single newline; skip whitespace-only
  // text nodes that would orphan the list marker on its own line.
  function listItemRuns(li) {
    const segments = [];

    function inlineFrom(el) {
      const raw = [];
      function walkInline(node, marks) {
        node.childNodes.forEach((child) => {
          if (raw.length >= RUN_CAP) return;
          if (child.nodeType === 3) {
            const text = child.textContent.replace(/\s+/g, " ");
            if (text.trim()) raw.push({ ...marks, text });
            return;
          }
          if (child.nodeType !== 1) return;
          const tag = child.tagName;
          if (tag === "UL" || tag === "OL") return;
          if (isSkippable(child)) return;
          if (tag === "P" || tag === "DIV" || tag === "SPAN") {
            walkInline(child, marks);
            return;
          }
          const next = { ...marks };
          if (tag === "STRONG" || tag === "B") next.bold = true;
          if (tag === "EM" || tag === "I") next.italic = true;
          if (tag === "CODE" || tag === "KBD" || tag === "SAMP") next.code = true;
          if (tag === "DEL" || tag === "S" || tag === "STRIKE") next.strike = true;
          if (tag === "BR") { raw.push({ ...marks, text: "\n" }); return; }
          if (tag === "A") {
            const href = child.getAttribute("href") || "";
            if (href) next.href = href;
          }
          walkInline(child, next);
        });
      }
      walkInline(el, {});
      return mergeRuns(raw);
    }

    Array.from(li.childNodes).forEach((child) => {
      if (child.nodeType === 3) {
        const text = child.textContent.replace(/\s+/g, " ").trim();
        if (text) segments.push(mergeRuns([{ text }]));
        return;
      }
      if (child.nodeType !== 1) return;
      const tag = child.tagName;
      if (tag === "UL" || tag === "OL") return;
      if (isSkippable(child)) return;
      const runs = inlineFrom(child);
      if (runs.length) segments.push(runs);
    });

    if (!segments.length) return [];

    const raw = [];
    segments.forEach((runs, index) => {
      if (index > 0) raw.push({ text: "\n" });
      raw.push(...runs);
    });
    return mergeRuns(raw);
  }

  function listItems(listEl, depth) {
    const items = [];
    Array.from(listEl.children).forEach((li) => {
      if (li.tagName !== "LI") return;
      const runs = listItemRuns(li);
      const sublists = [];
      if (depth < 4) {
        Array.from(li.children).forEach((child) => {
          if (child.tagName === "UL" || child.tagName === "OL") {
            sublists.push({ ordered: child.tagName === "OL", items: listItems(child, depth + 1) });
          }
        });
      }
      if (runs.length || sublists.length) {
        items.push(sublists.length ? { runs, sublists } : { runs });
      }
    });
    return items;
  }

  function extractTable(tableEl) {
    const trs = Array.from(tableEl.querySelectorAll("tr")).slice(0, 80);
    if (!trs.length) return null;
    let header = null;
    const rows = [];
    trs.forEach((tr) => {
      const cells = Array.from(tr.children)
        .filter((cell) => cell.tagName === "TD" || cell.tagName === "TH")
        .slice(0, 24)
        .map((cell) => inlineRuns(cell));
      if (!cells.length) return;
      if (!header && tr.querySelector("th")) header = cells;
      else rows.push(cells);
    });
    if (!header && !rows.length) return null;
    return { type: "table", header, rows };
  }

  function collectBlocks(container, blocks, depth) {
    Array.from(container.childNodes).forEach((node) => {
      if (blocks.length >= BLOCK_CAP) return;
      if (node.nodeType === 3) {
        const text = node.textContent.replace(/\s+/g, " ").trim();
        if (text) blocks.push({ type: "p", runs: [{ text }] });
        return;
      }
      if (node.nodeType !== 1 || isSkippable(node)) return;
      const tag = node.tagName;
      if (/^H[1-6]$/.test(tag)) {
        const runs = inlineRuns(node);
        if (runs.length) blocks.push({ type: "h", level: Number(tag[1]), runs });
      } else if (tag === "P") {
        const runs = inlineRuns(node);
        if (runs.length) blocks.push({ type: "p", runs });
        // Images embedded in a paragraph (markdown ![]() output, etc.).
        Array.from(node.querySelectorAll("img")).forEach((img) => {
          const image = messageImage(img);
          if (image) blocks.push({ type: "image", ...image });
        });
      } else if (tag === "UL" || tag === "OL") {
        const items = listItems(node, 0);
        if (items.length) blocks.push({ type: "list", ordered: tag === "OL", items });
      } else if (tag === "PRE" || (tag === "DIV" && /code-block|codeblock/i.test(String(node.className)))) {
        const codeEl = node.querySelector("code") || node;
        const lang = (String(codeEl.className).match(/language-([\w+#.-]+)/) || [])[1] || "";
        const text = (codeEl.innerText || codeEl.textContent || "").replace(/\n$/, "");
        if (text) blocks.push({ type: "code", lang, text });
      } else if (tag === "BLOCKQUOTE") {
        const inner = [];
        collectBlocks(node, inner, depth + 1);
        if (inner.length) blocks.push({ type: "quote", blocks: inner });
      } else if (tag === "TABLE") {
        const table = extractTable(node);
        if (table) blocks.push(table);
      } else if (tag === "HR") {
        blocks.push({ type: "hr" });
      } else if (tag === "IMG") {
        const image = messageImage(node);
        if (image) blocks.push({ type: "image", ...image });
      } else if (tag === "DIV" && !/code-block|codeblock/i.test(String(node.className))) {
        // Leaf paragraph divs (common on ChatGPT) — render as a single <p> instead
        // of recursing into duplicate text + wrapper blocks.
        const hasBlockChild = Array.from(node.children).some((child) =>
          child.nodeType === 1 && !isSkippable(child)
          && /^(P|UL|OL|PRE|BLOCKQUOTE|TABLE|H[1-6]|DIV|HR|IMG|FIGURE|PICTURE)$/i.test(child.tagName));
        if (!hasBlockChild) {
          const runs = inlineRuns(node);
          if (runs.length) blocks.push({ type: "p", runs });
        } else if (depth < 8) {
          collectBlocks(node, blocks, depth + 1);
        }
      } else if (depth < 8) {
        // Wrapper element (div/span/article/custom tag) — recurse for real blocks.
        collectBlocks(node, blocks, depth + 1);
      }
    });
  }

  function extractBlocks(root) {
    const blocks = [];
    collectBlocks(root, blocks, 0);
    if (!blocks.length) {
      // No semantic structure (a plain reply): split on blank lines into
      // paragraphs, keeping single newlines as soft breaks.
      String(root.innerText || root.textContent || "")
        .split(/\n{2,}/)
        .forEach((para) => {
          const text = para.replace(/^\n+|\n+$/g, "");
          if (text.trim()) blocks.push({ type: "p", runs: [{ text }] });
        });
    }
    return blocks;
  }

  // Reuse the text already read for the message. Equal-length edits and
  // markup-only mutations can both change the formatted reply.
  function blocksForNode(node, text, root) {
    const cached = blockCache.get(node);
    const sig = structureFingerprint(root);
    if (cached && cached.text === text && cached.sig === sig && !dirtyMessageNodes.has(node)) return cached.blocks;
    const blocks = extractBlocks(root);
    blockCache.set(node, { text, sig, blocks });
    return blocks;
  }

  function extractMessageFromNode(node, index, knownAuthor) {
    const author = knownAuthor || detectAuthor(node, index);
    const root = author === "assistant" ? contentRoot(node) : node;
    const text = messageBodyText(node, author, root);
    const images = collectMessageImages(root);
    if (!text && !images.length) return { author, message: null };
    const message = { author, text };
    if (author === "user") message.turnId = userTurnId(node);
    if (images.length) message.images = images;
    // Only reverse-engineer assistant turns: the hosts show user text verbatim,
    // so plain rendering preserves it (and its line breaks) best.
    if (richFormatting && author === "assistant") {
      const blocks = blocksForNode(node, text, root);
      if (blocks.length) message.blocks = blocks;
    }
    return { author, message };
  }

  function extractMessages(turns = messageNodes()) {
    const nodes = turns.slice(-200);
    const messages = [];
    const now = Date.now();
    const fullScan = forceFullMessageScan || now - lastFullMessageScan > MESSAGE_FULL_RECONCILE_MS;
    if (fullScan) lastFullMessageScan = now;

    nodes.forEach((node, index) => {
      const author = detectAuthor(node, index);
      const tail = nodes.length - index <= MESSAGE_SCAN_TAIL_COUNT;
      const cached = messageCache.get(node);
      if (cached && !fullScan && !tail && !dirtyMessageNodes.has(node)
        && cached.author === author && cached.richFormatting === richFormatting) {
        if (cached.message) messages.push(cached.message);
        return;
      }

      const extracted = extractMessageFromNode(node, index, author);
      messageCache.set(node, {
        author: extracted.author,
        richFormatting,
        message: extracted.message
      });
      if (extracted.message) messages.push(extracted.message);
    });

    forceFullMessageScan = false;
    dirtyMessageNodes = new WeakSet();
    return messages;
  }

  function setNativeValue(element, value) {
    const prototype = element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(prototype, "value");

    if (descriptor?.set && "value" in element) {
      descriptor.set.call(element, value);
    } else if (element.isContentEditable) {
      element.textContent = value;
    }

    element.dispatchEvent(new InputEvent("input", {
      bubbles: true,
      cancelable: true,
      data: value,
      inputType: "insertText"
    }));
  }

  // Provider-specific selectors for the composer (input) and the send button,
  // ordered most-specific → most-generic. When testers report a provider where
  // injection misses, paste the exact selector(s) from DevTools into the matching
  // host block below — putting the new one first gives it priority. The generic
  // fallbacks in findComposer()/findSendButton() still run if none of these match.
  // Last reviewed 2026-06; provider DOMs change often, so order matters more than
  // any single entry.
  function composerSelectors() {
    const host = location.hostname;
    if (host.includes("chatgpt") || host.includes("openai")) {
      return [
        "#prompt-textarea",
        "#mobile-composer-prompt",
        'textarea[aria-label="Chat with ChatGPT"]',
        '[data-testid="prompt-textarea"]',
        'div.ProseMirror[contenteditable="true"]',
        'div[contenteditable="true"][role="textbox"]'
      ];
    }
    if (host.includes("copilot") || host.includes("perplexity") || host.includes("meta.ai")
      || host.includes("character") || host.includes("poe") || host === "pi.ai" || host === "hey.pi.ai"
      || host.includes("mistral") || host.includes("qwen") || host.includes("kimi")) {
      return [
        'textarea[placeholder*="message" i]',
        'textarea[placeholder*="ask" i]',
        'textarea[placeholder*="chat" i]',
        'div[contenteditable="true"][role="textbox"]',
        '[contenteditable="true"][aria-label*="message" i]',
        'textarea'
      ];
    }
    if (host.includes("claude")) {
      return [
        'div.ProseMirror[contenteditable="true"]',
        '[contenteditable="true"][aria-label*="Claude" i]',
        'div[role="textbox"][contenteditable="true"]'
      ];
    }
    if (host.includes("gemini")) {
      return [
        'rich-textarea .ql-editor[contenteditable="true"]',
        'div.ql-editor[contenteditable="true"]',
        ".ql-editor"
      ];
    }
    if (host.includes("grok")) {
      return [
        'textarea[placeholder*="ask" i]',
        'textarea[placeholder*="message" i]',
        'div[contenteditable="true"][role="textbox"]',
        'textarea'
      ];
    }
    if (host.includes("deepseek")) {
      return [
        'textarea#chat-input',
        'textarea[placeholder*="DeepSeek" i]',
        'textarea[placeholder*="message" i]',
        'div[contenteditable="true"][role="textbox"]',
        'textarea'
      ];
    }
    return [];
  }

  function sendButtonSelectors() {
    const host = location.hostname;
    if (host.includes("chatgpt") || host.includes("openai")) {
      return [
        'button[data-testid="send-button"]',
        'button[aria-label="Send prompt"]',
        'button[aria-label*="send" i]:not([disabled])',
        'form button[type="submit"]:not([disabled])'
      ];
    }
    if (host.includes("claude")) {
      return [
        'button[aria-label="Send message" i]',
        'button[data-testid="send-button"]',
        'button[aria-label*="send" i]:not([disabled])',
        'button[type="submit"]:not([disabled])'
      ];
    }
    if (host.includes("gemini")) {
      return [
        'button.send-button',
        'button[aria-label="Send message" i]',
        'button[aria-label*="send" i]:not([disabled])',
        'button[mattooltip*="Send" i]'
      ];
    }
    if (host.includes("grok")) {
      return [
        'button[data-testid*="send" i]',
        'button[aria-label*="send" i]:not([disabled])',
        'button[type="submit"]:not([disabled])'
      ];
    }
    if (host.includes("deepseek")) {
      return [
        'button[data-testid*="send" i]',
        'button[aria-label*="send" i]:not([disabled])',
        'button[type="submit"]:not([disabled])'
      ];
    }
    if (host.includes("copilot") || host.includes("perplexity") || host.includes("meta.ai")
      || host.includes("character") || host.includes("poe") || host === "pi.ai" || host === "hey.pi.ai"
      || host.includes("mistral") || host.includes("qwen") || host.includes("kimi")) {
      return [
        'button[data-testid*="send" i]',
        'button[aria-label*="send" i]:not([disabled])',
        'button[type="submit"]:not([disabled])'
      ];
    }
    return [];
  }

  // Tolerant querySelector: a malformed tester-pasted selector returns null
  // instead of throwing and aborting the whole lookup.
  function safeQuery(selector) {
    try {
      return document.querySelector(selector);
    } catch {
      return null;
    }
  }

  function findComposer() {
    // Provider-specific first, then generic fallbacks that work across hosts.
    for (const selector of composerSelectors()) {
      const el = safeQuery(selector);
      if (el) return el;
    }
    return safeQuery("textarea")
      || safeQuery('[contenteditable="true"]')
      || safeQuery('[role="textbox"]');
  }

  // A button is clickable only if it's neither natively disabled nor marked
  // aria-disabled (some hosts gray out send with aria-disabled rather than the
  // disabled property). Returning only clickable buttons lets submitPrompt poll
  // cleanly until the host actually enables send.
  function isClickable(el) {
    return !!el && !el.disabled && el.getAttribute("aria-disabled") !== "true";
  }

  function findSendButton() {
    // Provider-specific first; only return an *enabled* button so submitPrompt
    // keeps polling (rather than clicking a dead button) until send is ready.
    for (const selector of sendButtonSelectors()) {
      const el = safeQuery(selector);
      if (isClickable(el)) return el;
    }
    const generic = safeQuery('[data-testid="send-button"]');
    if (isClickable(generic)) return generic;
    const labelled = safeQuery('button[aria-label*="send" i]');
    if (isClickable(labelled)) return labelled;
    return Array.from(document.querySelectorAll("button")).find((button) =>
      /send|submit/i.test(button.getAttribute("aria-label") || button.textContent || "") && isClickable(button)) || null;
  }

  // Current text held by a composer, normalized for comparison. Works for both
  // <textarea>/<input> (value) and contenteditable editors (textContent).
  function composerText(input) {
    if (!input) return "";
    const raw = input.value != null ? input.value : (input.textContent || "");
    return String(raw).replace(/\u200B/g, "").trim();
  }

  function pressEnter(input) {
    // A full keydown→keypress→keyup sequence is more likely to be honored by
    // editors that submit on Enter than a lone keydown.
    ["keydown", "keypress", "keyup"].forEach((type) => {
      input.dispatchEvent(new KeyboardEvent(type, {
        key: "Enter",
        code: "Enter",
        keyCode: 13,
        which: 13,
        bubbles: true,
        cancelable: true
      }));
    });
  }

  function insertComposerText(input, text) {
    input.focus();

    if (input.isContentEditable) {
      // Provider editors (ProseMirror, Lexical, Quill, and textarea variants) track their
      // own document model, so plain textContent assignment is ignored.
      // execCommand dispatches real beforeinput/input events the editor listens
      // for, which is also what flips the send button from disabled → enabled.
      const selection = window.getSelection();
      selection.removeAllRanges();
      const range = document.createRange();
      range.selectNodeContents(input);
      selection.addRange(range);
      if (range.toString()) document.execCommand("delete", false);
      const inserted = document.execCommand("insertText", false, text);
      // Some editors reject execCommand; fall back to a manual input event.
      if (!inserted || !composerText(input)) {
        input.textContent = text;
        input.dispatchEvent(new InputEvent("input", {
          bubbles: true,
          cancelable: true,
          data: text,
          inputType: "insertText"
        }));
      }
    } else {
      setNativeValue(input, text);
    }
  }

  // Only a new user turn can confirm a handoff when the editor is replaced.
  // Older matches and unrelated assistant updates aren't confirmations.
  function submittedTurn(attempt, nodes = messageNodes()) {
    if (nodes.length <= attempt.baseline) return false;
    // Treat the prompt as message content. Menu cleanup would strip words
    // like "share" and let an unrelated turn confirm an empty substring.
    const normalize = text => text.replace(/\u200B/g, "").replace(/\s+/g, " ").trim();
    const wanted = normalize(attempt.text);
    return nodes.slice(attempt.baseline).some((node, index) => {
      if (detectAuthor(node, index + attempt.baseline) !== "user") return false;
      if (!attempt.text) return !!node.querySelector("img");
      return !!wanted && normalize(messageBodyText(node, "user")) === wanted;
    });
  }

  function reconcileLateSubmission(turns) {
    const attempt = uncertainSubmission;
    if (!attempt || attempt.confirmed || attempt.hasImages || attempt.href !== location.href) return;
    if (!submittedTurn(attempt, turns)) return;
    // Keep blocking a retry already in flight until the frame has retired
    // the restored draft. A new, intentional repeat can then go through.
    attempt.confirmed = true;
    notifySkin("submit-result", { requestId: attempt.requestId, ok: true, reconciled: true });
  }

  // ---- Outbound photo attachments -------------------------------------------
  // Rebuild a File from the data: URL the skin sent so we can hand it to the host.
  function dataUrlToFile(dataUrl, name, type) {
    try {
      const comma = String(dataUrl).indexOf(",");
      if (comma < 0) return null;
      const meta = dataUrl.slice(0, comma);
      const b64 = dataUrl.slice(comma + 1);
      const mime = type || (meta.match(/data:([^;]+)/) || [])[1] || "image/png";
      const binary = atob(b64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return new File([bytes], name || "image.png", { type: mime });
    } catch {
      return null;
    }
  }

  // Host file-input selectors, most-specific → generic. Paste verified ones here.
  function hostFileInputSelectors() {
    const host = location.hostname;
    if (host.includes("chatgpt") || host.includes("openai")) {
      return ['input[type="file"][accept*="image" i]', 'input[type="file"][multiple]', 'input[type="file"]'];
    }
    if (host.includes("claude")) {
      return ['input[data-testid="file-upload-input"]', 'input[type="file"][accept*="image" i]', 'input[type="file"]'];
    }
    if (host.includes("gemini")) {
      return ['input[type="file"][accept*="image" i]', 'input[type="file"]'];
    }
    if (host.includes("grok")) {
      return ['input[type="file"][accept*="image" i]', 'input[type="file"]'];
    }
    if (host.includes("deepseek")) {
      return ['input[type="file"][accept*="image" i]', 'input[type="file"][accept*="pdf" i]', 'input[type="file"]'];
    }
    return ['input[type="file"]'];
  }

  function attachViaFileInput(files) {
    for (const selector of hostFileInputSelectors()) {
      let input = null;
      try {
        input = document.querySelector(selector);
      } catch {
        input = null;
      }
      if (!input) continue;
      try {
        const data = new DataTransfer();
        files.forEach((file) => data.items.add(file));
        input.files = data.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
        input.dispatchEvent(new Event("input", { bubbles: true }));
        return true;
      } catch {
        /* malformed selector / read-only files — try the next one */
      }
    }
    return false;
  }

  function attachViaDrop(files) {
    const target = findComposer();
    if (!target) return false;
    try {
      const data = new DataTransfer();
      files.forEach((file) => data.items.add(file));
      ["dragenter", "dragover", "drop"].forEach((type) => {
        target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }));
      });
      return true;
    } catch {
      return false;
    }
  }

  // Inject staged photos into the host composer: try the host's file input first
  // (most reliable), then fall back to a synthetic drag-and-drop onto the editor.
  function attachImagesToComposer(images) {
    const files = (images || [])
      .map((image) => dataUrlToFile(image.dataUrl, image.name, image.type))
      .filter(Boolean);
    if (!files.length) return false;
    if (attachViaFileInput(files)) return true;
    return attachViaDrop(files);
  }

  function submitPrompt(text, images, requestId) {
    const input = findComposer();
    const target = String(text || "").trim();
    const hasImages = Array.isArray(images) && images.length > 0;
    if (!input || (!target && !hasImages)) return false;
    if (pendingSubmission) {
      notifySkin("submit-result", { requestId, ok: false, reason: "send-pending" });
      return true;
    }

    // Recheck a previous timeout before accepting a deliberate retry. Never
    // replay an attachment after an uncertain upload or dispatch.
    if (uncertainSubmission && uncertainSubmission.href === location.href && uncertainSubmission.text === target) {
      if (uncertainSubmission.confirmed || submittedTurn(uncertainSubmission)) {
        uncertainSubmission = null;
        notifySkin("submit-result", { requestId, ok: true, reconciled: true });
        postState(true);
        return true;
      }
      if (uncertainSubmission.hasImages) {
        notifySkin("submit-result", { requestId, ok: false, reason: "send-failed" });
        return true;
      }
    }
    uncertainSubmission = null;
    const attempt = { requestId, href: location.href, text: target, hasImages, baseline: messageNodes().length };
    pendingSubmission = attempt;
    const start = Date.now();
    const deadline = start + (hasImages ? 15000 : 3000);
    let dispatched = false;

    function finish(ok, reason) {
      if (pendingSubmission !== attempt) return;
      pendingSubmission = null;
      if (!ok && (dispatched || hasImages) && attempt.href === location.href) uncertainSubmission = attempt;
      notifySkin("submit-result", { requestId, ok, reason });
      postState(true);
    }

    function confirmSend() {
      const sentAt = Date.now();
      const until = sentAt + (hasImages ? 16000 : 3500);
      (function poll() {
        if (pendingSubmission !== attempt) return;
        // An enabled button can stay enabled for seconds after acceptance.
        // Read native state again, but never click twice or synthesize a retry.
        if ((target && input.isConnected && findComposer() === input && !composerText(input))
          || submittedTurn(attempt)) return finish(true);
        if (Date.now() >= until) return finish(false, "send-failed");
        window.setTimeout(poll, Date.now() - sentAt < 120 ? 24 : 180);
      })();
    }

    function tryClickOrRetry(early = false) {
      if (pendingSubmission !== attempt || dispatched) return;
      if (location.href !== attempt.href || !nativeProbeAllowed()) return finish(false, "cancelled");
      const live = findComposer();
      const draft = composerText(live);
      // Contenteditable editors may flatten line breaks into spaces or remove
      // them. Require the same text before handing a draft to the provider.
      const matches = live?.isConnected && (draft === target || (!early
        && draft.replace(/\s/g, "") === target.replace(/\s/g, "")));
      const button = matches && findSendButton();
      if (isClickable(button)) {
        dispatched = true;
        button.click();
        confirmSend();
        return;
      }
      if (Date.now() < deadline) {
        if (!early && target && live?.isConnected && !draft) insertComposerText(live, text);
        window.setTimeout(tryClickOrRetry, early ? 34 : !hasImages && Date.now() - start < 150 ? 40 : 120);
        return;
      }
      // A text-only host without a Send button may submit via Enter. Never
      // bypass a disabled upload button or submit another draft.
      if (!matches || hasImages) return finish(false, "send-failed");
      dispatched = true;
      pressEnter(live);
      confirmSend();
    }

    if (hasImages && !attachImagesToComposer(images)) {
      pendingSubmission = null;
      return false;
    }
    if (target) insertComposerText(input, text);
    window.setTimeout(() => tryClickOrRetry(!hasImages), hasImages ? 50 : 16);
    return true;
  }

  function conversationCacheKey(conversation) {
    return [
      location.origin,
      location.pathname,
      conversation?.id || "",
      conversation?.href || ""
    ].join("|");
  }

  function clearMessageExtractionCache() {
    blockCache = new WeakMap();
    messageCache = new WeakMap();
    dirtyMessageNodes = new WeakSet();
    forceFullMessageScan = true;
    lastFullMessageScan = 0;
  }

  function resetCachesForConversation(conversation) {
    const key = conversationCacheKey(conversation);
    if (key === lastStateConversationKey) return;
    lastStateConversationKey = key;
    clearImageDataCache();
    clearMessageExtractionCache();
  }

  function capabilityHintTexts() {
    const selectors = [
      '[data-testid*="account" i]',
      '[data-testid*="profile" i]',
      'button[aria-label*="account" i]',
      'button[aria-label*="profile" i]',
      'button[aria-label*="settings" i]',
      'button[aria-label*="deepthink" i]',
      'button[data-testid*="deepthink" i]',
      'a[href*="subscription" i]',
      'a[href*="billing" i]'
    ];
    const values = [];
    const explicitPlans = [];
    selectors.forEach((selector) => {
      try {
        document.querySelectorAll(selector).forEach((el) => {
          const text = cleanText(`${el.getAttribute("aria-label") || ""} ${el.textContent || ""}`).slice(0, 160);
          if (text) values.push(text);
        });
      } catch {
        /* selector drift */
      }
    });

    // Some providers (currently Claude) render the subscription label inside a
    // profile button without a stable account/profile attribute. Read only
    // short, visible controls that explicitly contain "… plan" so effort rows
    // such as plain "Max" cannot be mistaken for an account tier. These raw
    // strings are used in-memory for inference and are never persisted.
    const explicitPlanPattern = /\b(?:free|go|plus|pro|max|ultra|ai\s+plus|ai\s+pro|ai\s+ultra|supergrok(?:\s+(?:lite|heavy))?)\s+plan\b/i;
    try {
      document.querySelectorAll('button, [role="button"], [data-testid*="plan" i], [class*="plan" i]').forEach((el) => {
        if (!isElementVisible(el)) return;
        const text = cleanText(`${el.getAttribute("aria-label") || ""} ${el.innerText || el.textContent || ""}`).slice(0, 160);
        if (explicitPlanPattern.test(text)) explicitPlans.push(text);
      });
    } catch {
      /* selector drift */
    }

    // Some account buttons expose a plain tier ("Example User · Free") rather than the
    // phrase "Free plan". Accessibility names can be computed from descendants,
    // so inspect short visible controls as well as aria-labelled selectors, but
    // require an account/profile marker before accepting a bare tier word.
    const accountMarkerPattern = /\b(?:account|profile|open profile menu)\b/i;
    const plainTierPattern = /\b(?:supergrok\s+(?:heavy|lite)|ai\s+(?:ultra|pro|plus)|free|go|plus|pro|max|ultra)\b/i;
    try {
      document.querySelectorAll('button, [role="button"]').forEach((el) => {
        if (!isElementVisible(el)) return;
        const text = cleanText(`${el.getAttribute("aria-label") || ""} ${el.getAttribute("title") || ""} ${el.innerText || el.textContent || ""}`).slice(0, 160);
        if (!accountMarkerPattern.test(text)) return;
        const tier = text.match(plainTierPattern)?.[0];
        if (tier) explicitPlans.push(`${tier} plan`);
      });
    } catch {
      /* selector drift */
    }
    // Put direct plan evidence first so a provider's many generic profile or
    // settings controls cannot push it past the bounded inference input.
    return Array.from(new Set([...explicitPlans, ...values])).slice(0, 40);
  }

  function capabilitySurfaceElements() {
    const selectors = [
      '[role="menuitem"]',
      '[role="menuitemradio"]',
      '[role="menuitemcheckbox"]',
      '[role="slider"]',
      'input[type="range"]',
      '[role="option"]',
      '[role="radio"]',
      '[role="switch"]',
      '[role="menu"] button',
      '[role="menu"] [tabindex]',
      '[role="dialog"] button',
      '[role="listbox"] button'
    ];
    const seen = new Set();
    const elements = [];
    selectors.forEach((selector) => {
      try {
        document.querySelectorAll(selector).forEach((el) => {
          if (!seen.has(el) && isElementVisible(el)) {
            seen.add(el);
            elements.push(el);
          }
        });
      } catch {
        /* selector drift */
      }
    });

    // Claude's current Base UI model rows expose useful accessibility actions
    // without consistently carrying role/tabindex attributes in the DOM. Once a
    // known popup surface is open, include its short visible descendants too.
    // Clicking a text descendant bubbles to the provider's row handler, while
    // keeping discovery scoped to the popup avoids matching chat/sidebar text.
    const surfaceRoots = [
      '[role="menu"]',
      '[role="listbox"]',
      '[role="dialog"]',
      '[popover]:popover-open',
      '[data-radix-popper-content-wrapper]',
      '[data-base-ui-portal]',
      '[data-side][data-align]',
      '.cdk-overlay-pane',
      '.ant-dropdown',
      '.ant-select-dropdown',
      // Older Kimi layouts used custom popovers without semantic roles.
      '.n-popover__content.models-popover',
      '.n-popover__content.effort-popover'
    ];
    const scanRoot = (root) => {
      if (!root || !isElementVisible(root)) return;
      root.querySelectorAll("*").forEach((el) => {
        if (seen.has(el) || !isElementVisible(el) || el.children.length > 4) return;
        const text = cleanText(`${el.getAttribute("aria-label") || ""} ${el.innerText || el.textContent || ""}`);
        if (!text || text.length > 220) return;
        seen.add(el);
        elements.push(el);
      });
    };
    surfaceRoots.forEach((selector) => {
      try {
        document.querySelectorAll(selector).forEach(scanRoot);
      } catch {
        /* selector drift */
      }
    });

    // A promoted/entitlement row may be a sibling of the semantic menu rather
    // than a descendant of it. Starting from confirmed visible options, climb to
    // the first bounded floating container and scan that popup as one surface.
    // This captures Claude's Fable card while staying away from the page body.
    elements.slice().forEach((seed) => {
      let ancestor = seed.parentElement;
      for (let depth = 0; ancestor && depth < 7; depth += 1, ancestor = ancestor.parentElement) {
        const style = window.getComputedStyle(ancestor);
        const rect = ancestor.getBoundingClientRect();
        const floating = /^(?:absolute|fixed|sticky)$/.test(style.position);
        const bounded = rect.width > 80 && rect.height > 40
          && rect.width < window.innerWidth * 0.8 && rect.height < window.innerHeight * 0.9;
        if (floating && bounded) {
          scanRoot(ancestor);
          break;
        }
      }
    });
    return elements;
  }

  // Popup containers that indicate an actually-open menu. Persistent page
  // controls (ChatGPT's always-visible Chat/Work radios, composer switches)
  // match the broad role selectors above but must never count as an open
  // menu: they made open-detection report "menu mounted" while the real menu
  // was still closed, which broke both scanning and switching on ChatGPT.
  const MENU_CONTAINER_SELECTOR = '[role="menu"], [role="listbox"], [role="dialog"], [popover], [data-radix-popper-content-wrapper], [data-base-ui-portal], .cdk-overlay-pane, [data-side][data-align], .ant-dropdown, .ant-select-dropdown, .n-popover__content.models-popover, .n-popover__content.effort-popover';
  const MENU_ITEM_ROLE_PATTERN = /^(?:menuitem|menuitemradio|menuitemcheckbox|option)$/i;

  function dialogContainsCapabilityOptions(dialog) {
    if (!dialog || dialog.getAttribute("role") !== "dialog") return true;
    const heading = dialog.querySelector('[aria-label], h1, h2, h3, [role="heading"]');
    const name = cleanText(`${dialog.getAttribute("aria-label") || ""} ${heading?.textContent || ""}`).slice(0, 240);
    // Persistent consent/auth prompts can coexist with the composer. They are
    // not evidence that clicking a model control opened a capability surface.
    if (/\b(?:cookie policy|cookie preferences|privacy choices|consent preferences)\b|^(?:sign|log)\s+in\b|^create (?:an )?account\b/i.test(name)) {
      return false;
    }
    const text = cleanText(`${name} ${dialog.innerText || dialog.textContent || ""}`).slice(0, 2400);
    if (ADAPTERS?.capabilityEvidenceForText) {
      return ADAPTERS.capabilityEvidenceForText(provider().name, text);
    }
    return /\b(?:models?|bots?|chat styles?|thinking effort|reasoning)\b/i.test(text);
  }

  function isMenuSurfaceElement(el) {
    if (!el || el.nodeType !== 1) return false;
    try {
      const container = el.closest(MENU_CONTAINER_SELECTOR);
      if (container) {
        if (container.getAttribute("role") === "dialog" && !dialogContainsCapabilityOptions(container)) return false;
        return true;
      }
      if (!MENU_ITEM_ROLE_PATTERN.test(el.getAttribute("role") || "")) return false;
      // A few custom menus put the item role on the floating row without a
      // semantic container. Accept it only inside a bounded floating ancestor;
      // persistent sidebar menuitems must not make a closed picker look open.
      let ancestor = el;
      for (let depth = 0; ancestor && depth < 6; depth += 1, ancestor = ancestor.parentElement) {
        const style = window.getComputedStyle(ancestor);
        const rect = ancestor.getBoundingClientRect();
        if (/^(?:absolute|fixed)$/.test(style.position)
          && rect.width > 60 && rect.height > 24
          && rect.width < window.innerWidth * 0.9 && rect.height < window.innerHeight * 0.95) return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  // Only elements belonging to an open popup — used for open-detection,
  // option matching, and menu settling.
  function menuSurfaceElements() {
    return capabilitySurfaceElements().filter(isMenuSurfaceElement);
  }

  function surfaceTexts() {
    return menuSurfaceElements()
      .map((el) => surfaceOptionText(`${el.getAttribute("aria-label") || ""} ${el.textContent || ""}`).slice(0, 220))
      .filter(Boolean);
  }

  // Some hosts (DeepSeek) render their mode picker and feature toggles as
  // inline styled spans with hashed classes — no buttons, roles, or ARIA. Read
  // short clickable text chips near the composer so those controls are still
  // detected without opening any menu.
  function inlineControlTexts() {
    if (!location.hostname.includes("deepseek")) return [];
    const texts = [];
    try {
      document.querySelectorAll('button[role="radio"], span, div').forEach((el) => {
        if (texts.length >= 40 || !isElementVisible(el) || el.children.length > 2 || !nativeOptionEnabled(el)) return;
        const text = cleanText(el.textContent || "");
        if (!text || text.length > 24) return;
        const clickable = getComputedStyle(el).cursor === "pointer"
          || !!el.closest('[role="button"], button, [class*="btn" i]');
        if (clickable) texts.push(text);
      });
    } catch {
      /* selector drift */
    }
    return ADAPTERS ? ADAPTERS.unique(texts) : Array.from(new Set(texts));
  }

  function isNativeModelRow(el) {
    if (/^(?:option|menuitem|menuitemradio|radio)$/i.test(el.getAttribute("role") || "")
      || el.matches?.('button, [role="button"], [data-model-name], [data-testid*="model-name"], .model-name, .model-item-name, .models-popover .model-item')) return true;
    // Some Base UI rows expose neither a role nor tabindex. A bounded popup
    // row with its own label/description children and a pointer cursor is still
    // actionable; individual description text leaves are not model evidence.
    return el.children?.length > 1 && el.children.length <= 4
      && typeof window.getComputedStyle === "function" && window.getComputedStyle(el).cursor === "pointer";
  }

  function nativeOptionEnabled(el) {
    if (el.getAttribute("aria-disabled") === "true" || el.disabled
      || el.closest?.('[aria-disabled="true"], button:disabled, [disabled], [hidden], [inert], [data-disabled]:not([data-disabled="false"])')) return false;
    if (provider().name !== "ChatGPT") return true;
    const label = nativeOptionLabel(el);
    if (!ADAPTERS.liveOnlyModel("ChatGPT", label)) return true;
    // A text child inside an upgrade link is not a second, unlocked option.
    const row = el.closest?.('button, a, [role="option"], [role="radio"], [role^="menuitem"], [role="button"]') || el;
    const description = [row.innerText, row.textContent, row.getAttribute("aria-label"), row.getAttribute("title"), row.getAttribute("data-testid")].join(" ");
    return ADAPTERS.nativeModelLabel("ChatGPT", label) === "GPT Ada"
      && /^(?:button|option|radio|menuitem|menuitemradio)$/i.test(row.getAttribute("role") || row.tagName || "")
      && !row.closest?.('a, [data-locked]:not([data-locked="false"]), [aria-hidden="true"], [data-message-author-role], [data-content-search-unit-key]')
      && !row.querySelector?.('[data-testid*="lock" i], [aria-label*="locked" i], [data-icon="lock"], [data-testid*="upgrade" i], [title*="locked" i], svg[class*="lock" i]')
      && !/upgrade|lock(?:ed)?\b|🔒|unavailable|not available|request access|invite[- ]only|waitlist|subscribe|get (?:more )?access|coming soon|requires? (?:an? )?(?:plan|upgrade)/i.test(description);
  }

  function nativeOptionLabel(el) {
    if (!el || /^(?:menu|listbox)$/i.test(el.getAttribute("aria-haspopup") || "")) return "";
    if (provider().name === "ChatGPT") {
      // The Pro suffix can be a second span in the same model row.
      const accessible = surfaceOptionText(el.getAttribute("aria-label"));
      const visible = surfaceOptionText(el.innerText || el.textContent);
      for (const candidate of [accessible, visible]) {
        const badge = ADAPTERS.chatGPTBadge(candidate);
        if (badge && !badge.effort && /\bPro$/i.test(badge.model)) return badge.model;
      }
    }
    // Gemini's named models put a description first ("Everyday help")
    // and the identity second. Auto and legacy rows use the opposite order.
    if (provider().name === "Gemini" && el.getAttribute("role") === "menuitemradio") {
      const sublabel = surfaceOptionText(el.querySelector?.(".sublabel")?.textContent || el.innerText?.split("\n")[1] || "");
      if (ADAPTERS?.recognizeModels("Gemini", [sublabel]).length) return sublabel;
    }
    const named = el.querySelector?.('[data-model-name], [data-testid*="model-name"], .model-name, .model-item-name');
    const labelledBy = (el.getAttribute("aria-labelledby") || "").split(/\s+/).map((id) => document.getElementById(id)?.textContent || "").find(Boolean);
    let firstChildText = "";
    let children = Array.from(el.children || []);
    let structured = false;
    for (let depth = 0; depth < 3 && children.length; depth += 1) {
      const textual = children.filter((child) => child.textContent?.trim());
      structured = structured || textual.length > 1;
      if (structured && textual[0]) {
        firstChildText = textual[0].innerText || textual[0].textContent;
      }
      children = Array.from(textual[0]?.children || []);
    }
    const visible = el.innerText || "";
    const raw = named?.textContent || labelledBy || firstChildText
      || (visible.includes("\n") ? visible : "") || el.getAttribute("aria-label") || visible || el.textContent || "";
    // innerText preserves label/description boundaries. Do not use a whole
    // concatenated row when it includes multiple structured descendants.
    const line = raw.split(/\r?\n/).map(surfaceOptionText).find(Boolean) || "";
    return line;
  }

  function dynamicSurfaceOptions(providerName, elements = menuSurfaceElements()) {
    const labels = elements
      .filter((el) => nativeOptionEnabled(el) && isNativeModelRow(el))
      .map((el) => ADAPTERS?.nativeModelLabel(providerName, nativeOptionLabel(el)))
      .filter(Boolean);
    return ADAPTERS ? ADAPTERS.unique(labels) : Array.from(new Set(labels));
  }

  function baseCapabilities() {
    const config = provider();
    const current = ADAPTERS.modelForDisplay(config.name, extractModel(), null);
    const trigger = modelSelectors().map(safeQuery).find((el) => isElementVisible(el));
    const secondaryTrigger = effortSelectors().map(safeQuery).find((el) => isElementVisible(el));
    const nativePrimary = !!trigger || !!inlinePrimaryControl();
    const texts = capabilityHintTexts();
    const models = current?.label ? [current.label] : [];
    const capabilities = {
      provider: config.name,
      schemaVersion: CAPABILITY_SCHEMA_VERSION,
      extensionVersion: EXTENSION_VERSION,
      routeFamily: routeFamily(),
      selectorKind: ADAPTERS?.PROVIDERS?.[config.name]?.selectorKind || "model",
      selectorLabel: ADAPTERS?.PROVIDERS?.[config.name]?.selectorLabel || "model",
      scanned: false,
      // A visible native control keeps the selector usable even before any
      // option list is verified; an unknown plan never disables anything.
      nativeControl: nativePrimary,
      modelsVerified: false,
      modesVerified: false,
      effortsVerified: false,
      togglesVerified: false,
      surfacesVerified: false,
      primaryOptionsVerified: false,
      optionsVerified: false,
      modelSelector: nativePrimary,
      effortSelector: !!secondaryTrigger || !!inlinePrimaryControl(),
      models,
      modes: [],
      efforts: [],
      toggles: [],
      toggleStates: {},
      modelBadges: {},
      activeMode: "",
      surfaces: [],
      activeSurface: "",
      voiceAvailable: !!findVoiceControl(),
      texts,
      plan: { label: "Detecting…", confidence: "low", source: "pending" },
      updatedAt: Date.now()
    };
    if (!nativePrimary && ADAPTERS) capabilities.plan = ADAPTERS.inferPlan(config.name, capabilities);
    // Raw menu/account text is needed only for inference and may contain an email
    // or display name. Never send or persist it in Shiki's capability snapshot.
    delete capabilities.texts;
    return capabilities;
  }

  // Poll for a menu/portal surface to actually mount before reading options,
  // instead of a single fixed delay: portals render asynchronously and at
  // different speeds per host.
  async function waitForSurface(maxMs = 900, baseline = null) {
    const changedFromBaseline = () => {
      const current = menuSurfaceElements();
      if (!baseline) return current.length > 0;
      const currentSet = new Set(current);
      if (current.some((el) => !baseline.elements.has(el))) return true;
      if (Array.from(baseline.elements).some((el) => !currentSet.has(el))) baseline.sawRemoval = true;
      // If a menu was already open, clicking its trigger closes it; reopening
      // may reuse the exact same DOM nodes. A witnessed removal followed by a
      // reappearance is therefore valid post-click evidence too.
      return baseline.sawRemoval && current.some((el) => baseline.elements.has(el));
    };
    const start = Date.now();
    while (Date.now() - start < maxMs) {
      // The caller checks for actionable rows, including delayed hydration.
      if (changedFromBaseline()) return true;
      await waitForDom(Math.min(Date.now() - start < 50 ? 16 : 60, maxMs - (Date.now() - start)));
    }
    return changedFromBaseline();
  }

  function menuScrollContainers() {
    const found = [];
    const seen = new Set();
    try {
      document.querySelectorAll(MENU_CONTAINER_SELECTOR).forEach((root) => {
        if (root.getAttribute("role") === "dialog" && !dialogContainsCapabilityOptions(root)) return;
        [root, ...root.querySelectorAll("*")].forEach((el) => {
          if (seen.has(el) || !isElementVisible(el)) return;
          if (el.scrollHeight <= el.clientHeight + 4 || el.clientHeight < 40) return;
          const overflow = window.getComputedStyle(el).overflowY;
          if (!/(?:auto|scroll)/i.test(overflow)) return;
          seen.add(el);
          found.push(el);
        });
      });
    } catch {
      /* selector drift */
    }
    return found;
  }

  // Walk virtualized/scrolling option lists without selecting anything. Each
  // viewport is captured after the host has had a moment to mount its rows, then
  // the original scroll position is restored. `complete` is false if a menu was
  // too large to reach its end within the safety bound.
  async function captureMenuPages(capture, maxPages = 18) {
    let complete = true;
    for (const container of menuScrollContainers()) {
      const original = container.scrollTop;
      // The caller just captured the visible page. Only wait for a new
      // virtualized viewport when scrolling actually changes it.
      if (original > 0) {
        container.scrollTop = 0;
        await waitForDom(70);
        capture();
      }
      let pages = 0;
      while (pages < maxPages) {
        const end = Math.max(0, container.scrollHeight - container.clientHeight);
        if (container.scrollTop >= end - 2) break;
        const next = Math.min(end, container.scrollTop + Math.max(120, Math.floor(container.clientHeight * 0.8)));
        if (next <= container.scrollTop + 1) break;
        container.scrollTop = next;
        await waitForDom(70);
        capture();
        pages += 1;
      }
      if (container.scrollTop < container.scrollHeight - container.clientHeight - 2) complete = false;
      container.scrollTop = Math.min(original, Math.max(0, container.scrollHeight - container.clientHeight));
      await waitForDom(40);
    }
    return complete;
  }

  // Switch/radio rows with a machine-readable checked state. Text alone can't
  // distinguish "Extended on" from "Extended off". Use the same native
  // state for discovery and for confirmation after a click.
  function nativeToggleState(el) {
    const state = el.getAttribute("aria-checked")
      ?? el.getAttribute("aria-pressed")
      ?? el.getAttribute("aria-selected")
      ?? el.getAttribute("data-state");
    if (state === "true" || state === "checked" || state === "active" || state === "on") return true;
    if (state === "false" || state === "unchecked" || state === "inactive" || state === "off") return false;
    return null;
  }

  function surfaceToggleEntries() {
    const entries = [];
    const seen = new Set();
    const collect = (el) => {
      if (!el || seen.has(el) || !isElementVisible(el)) return;
      const checked = nativeToggleState(el);
      if (checked === null) return;
      const row = el.closest('[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="option"], label') || el;
      const text = cleanText(`${row.getAttribute("aria-label") || ""} ${el.getAttribute("aria-label") || ""} ${row.textContent || ""}`).slice(0, 200);
      if (!text) return;
      seen.add(el);
      entries.push({ text, checked });
    };
    try {
      document.querySelectorAll('[role="switch"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="radio"], [role="tab"], [aria-checked], [aria-pressed], [aria-selected]').forEach(collect);
    } catch {
      /* selector drift */
    }
    return entries;
  }

  // Surface navigation is often a tab/link row rather than a switch. Capture
  // both selected and unselected entries so availability and active state are
  // independent (Vibe tabs and Kimi's sidebar are current examples).
  function surfaceControlEntries() {
    const config = ADAPTERS?.PROVIDERS?.[provider().name] || {};
    const labels = [...(config.surfaces || []), ...(config.detectedSurfaces || [])].map((value) => typeof value === "string" ? value : value?.label).filter(Boolean);
    if (!labels.length) return [];
    const compact = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
    const entries = [];
    const seen = new Set();
    const matchesSurface = (text) => labels.some((label) => {
      const haystack = compact(text);
      const needle = compact(label);
      return haystack === needle || haystack === `${needle}beta`;
    });
    try {
      document.querySelectorAll('[role="tab"], [aria-current], nav a, nav button, aside a, aside button').forEach((el) => {
        if (seen.has(el) || !isElementVisible(el)) return;
        const text = cleanText(`${el.getAttribute("aria-label") || ""} ${el.textContent || ""}`).slice(0, 100);
        if (!matchesSurface(text)) return;
        const checked = el.getAttribute("aria-selected") === "true"
          || el.getAttribute("aria-checked") === "true"
          || el.getAttribute("aria-current") === "page"
          || el.getAttribute("data-state") === "active";
        seen.add(el);
        entries.push({ text, checked });
      });
    } catch {
      /* selector drift */
    }
    if (provider().name === "Kimi") {
      const path = location.pathname.toLowerCase();
      const routeSurface = path.startsWith("/code") ? "Kimi Code"
        : path.includes("kimi-work") ? "Kimi Work"
          : path.includes("claw") ? "Kimi Claw"
            : /^\/$/.test(path) ? "Chat" : "";
      entries.forEach((entry) => {
        if (routeSurface && compact(entry.text).startsWith(compact(routeSurface))) entry.checked = true;
      });
      if (document.querySelector('.chat-editor, [href*="new_chat"]')) {
        entries.push({ text: "Chat", checked: routeSurface === "Chat" });
      }
    }
    return entries;
  }

  function waitForDom(ms) {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  function refreshStartupState(streamingTranscript = false) {
    let status = startupState.status;
    let reason = startupState.reason;
    if ((initialCapabilityScanComplete || startupCacheValidated) && findComposer()) {
      status = "ready";
      reason = startupCacheValidated && !initialCapabilityScanComplete ? "cached" : "";
    } else if (streamingTranscript && findComposer()) {
      // Never open a picker over an active reply. The visible transcript can
      // already be read while controls wait for the first safe live scan.
      status = "streaming";
      reason = "";
    } else if (Date.now() - PAGE_START >= STARTUP_TIMEOUT_MS) {
      status = "limited";
      reason = reason || "timeout";
    } else if (status !== "limited" && status !== "streaming") {
      status = capabilityScanPromise ? "scanning" : "waiting";
    }
    if (startupState.status !== status || startupState.reason !== reason) startupState = { status, reason };
    return startupState;
  }

  function visibleModelTrigger() {
    if (provider().name !== "ChatGPT") return modelSelectors().map(safeQuery).find((el) => isElementVisible(el)) || null;
    for (const selector of modelSelectors()) {
      const candidate = Array.from(document.querySelectorAll(selector)).find((el) => isElementVisible(el)
        && !(el.form && el.type === "submit")
        && !el.closest('[data-message-author-role], [data-content-search-unit-key], article, [hidden], [inert], [role="menu"], [role="listbox"]'));
      if (candidate) return candidate;
    }
    return null;
  }

  function cachedStartupEligible(snapshot) {
    const age = Date.now() - Number(snapshot?.updatedAt);
    return !!snapshot && snapshot.provider === provider().name
      && snapshot.schemaVersion === CAPABILITY_SCHEMA_VERSION
      && snapshot.extensionVersion === EXTENSION_VERSION
      && snapshot.routeFamily === routeFamily()
      && snapshot.scanned === true && snapshot.nativeControl === true
      && snapshot.primaryOptionsVerified === true
      && Number.isFinite(age) && age >= 0 && age < CAPABILITY_REFRESH_MS
      && /^[a-f0-9]{64}$/.test(snapshot.startupFingerprint || "");
  }

  // Only observed native state can validate a warm boot. The fingerprint has
  // no prompt/account text, generated DOM IDs or transient expanded state.
  function observedStartupIdentity() {
    if (!isSupportedRoute() || detectGenerating()) return null;
    const composer = findComposer();
    const trigger = visibleModelTrigger();
    if (!isElementVisible(composer) || composer.readOnly || !trigger) return null;
    const model = extractModel(true)?.label;
    if (!model || ADAPTERS?.liveOnlyModel?.(provider().name, model)) return null;
    const config = ADAPTERS?.PROVIDERS?.[provider().name] || {};
    const effort = extractEffort()?.label || "";
    if (!effort && ((config.effortLabels || []).length || (config.modes || []).length)) return null;
    const secondary = effortSelectors().map(safeQuery).find((el) => isElementVisible(el));
    const describe = (control) => control ? [
      control.tagName.toLowerCase(), control.getAttribute("role") || "",
      control.getAttribute("aria-haspopup") || "", control.getAttribute("type") || ""
    ] : null;
    const surface = ADAPTERS?.recognizeSurfaces(provider().name, surfaceControlEntries()).active || "";
    return {
      route: `${location.origin}${location.pathname}`, model, effort, surface,
      primary: describe(trigger), secondary: secondary && secondary !== trigger ? describe(secondary) : null
    };
  }

  async function startupFingerprint(identity) {
    if (!identity || !globalThis.crypto?.subtle) return "";
    const digest = async (value) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))))
      .map((byte) => byte.toString(16).padStart(2, "0")).join("");
    const stateKey = JSON.stringify(identity);
    if (stateKey === fingerprintStateKey && fingerprintStatePromise) return fingerprintStatePromise;
    if (identity.route !== fingerprintRouteKey || !fingerprintRoutePromise) {
      fingerprintRouteKey = identity.route;
      fingerprintRoutePromise = digest(identity.route);
    }
    const routeDigest = fingerprintRoutePromise;
    fingerprintStateKey = stateKey;
    fingerprintStatePromise = routeDigest.then((route) => digest(JSON.stringify({ ...identity, route }))).catch(() => "");
    return fingerprintStatePromise;
  }

  async function validateCachedStartup() {
    if (startupValidationPromise || startupCacheValidated || initialCapabilityScanComplete) return startupValidationPromise;
    const candidate = startupCacheCandidate;
    if (!cachedStartupEligible(candidate) || Date.now() - PAGE_START >= STARTUP_TIMEOUT_MS) {
      startupCacheCandidate = null;
      return false;
    }
    const identity = observedStartupIdentity();
    if (!identity) {
      if (!startupValidationTimer) startupValidationTimer = window.setTimeout(() => {
        startupValidationTimer = 0;
        validateCachedStartup();
      }, 120);
      return false;
    }
    startupValidationPromise = (async () => {
      const fingerprint = await startupFingerprint(identity);
      // A route/model/control can change while crypto is pending. Re-read the
      // cheap native identity before accepting any cached boot evidence.
      if (startupCacheCandidate !== candidate || !cachedStartupEligible(candidate)
        || JSON.stringify(observedStartupIdentity()) !== JSON.stringify(identity)) return false;
      startupCacheCandidate = null;
      if (!fingerprint || fingerprint !== candidate.startupFingerprint) return false;
      startupCacheValidated = true;
      cacheStats.startupHits += 1;
      cacheStats.startupValidationMs = Date.now() - PAGE_START;
      refreshStartupState();
      postState(true);
      return true;
    })().catch(() => {
      startupCacheCandidate = null;
      return false;
    }).finally(() => { startupValidationPromise = null; });
    return startupValidationPromise;
  }

  // A mounted portal can contain only a spinner/loading row while entitlement
  // data arrives. Its unchanged element count is not a completed model scan.
  async function waitForPrimaryOptions(providerName, maxMs = 3200, excluded = null) {
    const deadline = Date.now() + maxMs;
    do {
      const elements = menuSurfaceElements().filter((el) => !excluded?.has(el));
      const busy = elements.some((el) => el.getAttribute("aria-busy") === "true"
        || el.closest?.('[aria-busy="true"]'));
      const labels = elements.map((el) => surfaceOptionText(el.textContent || el.getAttribute("aria-label") || ""));
      const options = dynamicSurfaceOptions(providerName, elements);
      const config = ADAPTERS?.PROVIDERS?.[providerName] || {};
      const modes = config.selectorKind === "mode" ? ADAPTERS?.recognizeModes(providerName, labels) || [] : [];
      const current = extractModel(true)?.label;
      const submenu = elements.some((el, index) => {
        const nested = /^(?:menu|listbox)$/i.test(el.getAttribute("aria-haspopup") || "");
        return (nested && current && modelLabelsMatch(current, labels[index]))
          || ADAPTERS?.isCapabilitySubmenu("models", labels[index], nested);
      });
      if (!busy && (options.length || modes.length || submenu)) return true;
      if (Date.now() >= deadline) break;
      await waitForDom(Math.min(80, Math.max(0, deadline - Date.now())));
    } while (Date.now() <= deadline);
    return false;
  }

  function concealNativeControls() {
    nativeControlMaskDepth += 1;
    document.documentElement.classList.add(NATIVE_CONTROL_MASK_CLASS);
  }

  function revealNativeControls() {
    nativeControlMaskDepth = Math.max(0, nativeControlMaskDepth - 1);
    if (!nativeControlMaskDepth) document.documentElement.classList.remove(NATIVE_CONTROL_MASK_CLASS);
  }

  function settleNativeControlInteraction(trigger) {
    closeCapabilitySurface(trigger).finally(revealNativeControls);
  }

  async function closeCapabilitySurface(trigger, stillCurrent = () => nativeProbeAllowed()) {
    if (!stillCurrent()) return;
    const before = new Set(menuSurfaceElements());
    if (trigger?.getAttribute("aria-expanded") === "false" && !before.size) return;
    const escapeOptions = { key: "Escape", code: "Escape", bubbles: true };
    if (document.activeElement && document.activeElement !== document.body) {
      document.activeElement.dispatchEvent(new KeyboardEvent("keydown", escapeOptions));
    }
    document.dispatchEvent(new KeyboardEvent("keydown", escapeOptions));
    if (trigger?.getAttribute("aria-expanded") === "false" || !menuSurfaceElements().length) return;
    await waitForDom(60);
    if (!stillCurrent()) return;
    // Only re-click when an actual popup is still mounted; persistent page
    // radios must not make this toggle the menu straight back open.
    const remaining = menuSurfaceElements();
    const closedSurface = Array.from(before).some((el) => !remaining.includes(el));
    if (remaining.length && !closedSurface && trigger?.isConnected && trigger.getAttribute("aria-expanded") !== "false") {
      trigger.click();
      await waitForDom(80);
    }
  }

  async function discoverCapabilities(force = false, forSelection = false) {
    if (!nativeProbeAllowed()) return detectedCapabilities || baseCapabilities();
    if (capabilityScanPromise) return capabilityScanPromise;
    if ((modelSwitchInProgress && !forSelection) || document.hidden) return detectedCapabilities || baseCapabilities();
    if (!isSupportedRoute()) return detectedCapabilities || baseCapabilities();
    if (!force && initialCapabilityScanComplete && detectedCapabilities && Date.now() - lastCapabilityScan < CAPABILITY_REFRESH_MS) {
      cacheStats.hits += 1;
      return detectedCapabilities;
    }
    cacheStats.misses += 1;
    if (detectGenerating()) return detectedCapabilities || baseCapabilities();

    concealNativeControls();
    const scanEpoch = nativeInteractionEpoch;
    const scanActive = () => nativeProbeAllowed(scanEpoch);
    const assertScanActive = () => { if (!scanActive()) throw new Error("native-probe-cancelled"); };
    const closeControl = (control) => closeCapabilitySurface(control, scanActive);
    liveCapabilityScanStarted = true;
    const scanStartedAt = Date.now();
    capabilityScanPromise = (async () => {
      const config = provider();
      const current = extractModel();
      const trigger = config.name === "ChatGPT" ? visibleModelTrigger() : modelSelectors().map(safeQuery).find((el) => isElementVisible(el));
      const secondaryTrigger = config.name === "ChatGPT" ? trigger : effortSelectors().map(safeQuery).find((el) => isElementVisible(el));
      const nativePrimary = !!trigger || !!inlinePrimaryControl();
      const secondaryControlSeparate = !!secondaryTrigger && secondaryTrigger !== trigger;
      if (nativePrimary) earlyScanRetries = 0;

      // A missing picker need not block a working composer. Allow a short
      // hydration window, then publish the live no-selector state and keep
      // looking in the background. Superseded retry timers do no work.
      const chat = config.name === "ChatGPT" ? chatControls : null;
      const chatOnly = chat && !nativePrimary && chat.inline().length > 0;
      let composerOnly = false;
      if (!nativePrimary && !chatOnly && modelSelectors().length) {
        const age = Date.now() - routeHydrationStartedAt;
        const composer = findComposer();
        composerOnly = age >= 500 && isElementVisible(composer) && !composer.disabled && !composer.readOnly;
        const retries = [160, 360, 900, 1600, 3000, 5000];
        if (earlyScanRetries < retries.length && age < 15000) {
          const retry = ++earlyScanRetries;
          window.setTimeout(() => {
            if (earlyScanRetries === retry) discoverCapabilities(true);
          }, retries[retry - 1]);
          if (!composerOnly) return detectedCapabilities || baseCapabilities();
        }
      }

      const accountTexts = capabilityHintTexts();
      const texts = [...accountTexts];
      const dynamicOptions = [];
      const modelTexts = [];
      const preexistingOptions = new Set(menuSurfaceElements());
      const toggleEntries = [];
      const sharedConfig = ADAPTERS?.PROVIDERS?.[config.name] || {};
      const pickerScope = chat && currentPickerScope();
      const chatStates = chat ? chat.read(chat.inline()).states : {};
      const chatEfforts = new Set();
      let chatSelected = "";
      // Entitlement badges may arrive one render later than the model name.
      // Only the settled, still-enabled picker row can grant visibility.
      const confirmedLiveOnly = new Set();
      const limitedRows = new Map();
      const confirmLiveOptions = async () => {
        if (!limitedRows.size) return;
        // A nested menu or a replacement row can appear at the very end of
        // the settle loop. Give it the same entitlement window as a flat menu.
        const latest = Math.max(...Array.from(limitedRows.values(), (entry) => entry.since));
        const remaining = 480 - (Date.now() - latest);
        if (remaining > 0) await waitForDom(remaining);
        assertScanActive();
        const mounted = new Set(menuSurfaceElements());
        for (const [row, { label }] of limitedRows) {
          if (mounted.has(row) && !row.closest('[aria-busy="true"]')
            && dynamicSurfaceOptions(config.name, [row]).includes(label)) confirmedLiveOnly.add(label);
        }
      };
      let rootMenuOpened = false;
      let rootPrimaryReady = false;
      let rootMenuComplete = false;
      let modelSubmenuRequired = false;
      let effortSubmenuRequired = false;
      let modelSubmenuOpened = false;
      let effortSubmenuOpened = false;
      let modelSubmenuComplete = false;
      let effortSubmenuComplete = false;
      let secondaryMenuOpened = false;
      let secondaryMenuComplete = false;

      let capturingModels = true;
      const captureSurface = (surface = menuSurfaceElements()) => {
        assertScanActive();
        // Only rows mounted by the native control are model evidence. An
        // unrelated account/chat menu that was already open cannot teach names.
        const elements = surface.filter((el) => !preexistingOptions.has(el));
        if (chat) {
          const snapshot = chat.read(elements, true);
          Object.assign(chatStates, snapshot.states);
          snapshot.efforts.forEach((name) => chatEfforts.add(name));
          if (snapshot.selected) chatSelected = snapshot.selected;
        }
        const observedTexts = elements.map((el) => surfaceOptionText(`${el.getAttribute("aria-label") || ""} ${el.textContent || ""}`).slice(0, 220));
        const rows = elements.filter(isNativeModelRow);
        const modelRows = rows.filter((el) => ADAPTERS?.nativeModelLabel(config.name, nativeOptionLabel(el)));
        const nativeLabels = modelRows.map((el) => nativeOptionLabel(el));
        // "Max" or "Pro" in a model identity is not a reasoning control.
        // Exclude the model row, its descendants, and aggregate containers;
        // independent effort rows remain available as their own evidence.
        texts.push(...observedTexts.filter((text, index) => !modelRows.some((row) => row === elements[index] || row.contains?.(elements[index]))
          && !nativeLabels.some((label) => normOption(text).includes(normOption(label)))));
        // A native effort row can repeat its name in ARIA and visible text
        // ("Extra Extra"). Keep its isolated heading as effort evidence too.
        texts.push(...rows.filter((row) => !modelRows.includes(row)).map(nativeOptionLabel));
        if (capturingModels) {
          modelTexts.push(...(rows.length ? rows.filter(nativeOptionEnabled).map(nativeOptionLabel) : observedTexts));
          const options = dynamicSurfaceOptions(config.name, elements);
          dynamicOptions.push(...options);
          if (chat && (limitedRows.size || options.some((label) => ADAPTERS.liveOnlyModel(config.name, label)))) {
            const eligible = new Set();
            for (const row of modelRows) {
              const label = ADAPTERS.nativeModelLabel(config.name, nativeOptionLabel(row));
              if (!ADAPTERS.liveOnlyModel(config.name, label) || !nativeOptionEnabled(row) || row.closest('[aria-busy="true"]')) continue;
              eligible.add(row);
              if (limitedRows.get(row)?.label !== label) limitedRows.set(row, { label, since: Date.now() });
            }
            for (const row of limitedRows.keys()) if (!eligible.has(row)) limitedRows.delete(row);
          }
        }
        toggleEntries.push(...surfaceToggleEntries());
      };

      // Toggles rendered outside menus (e.g. a DeepThink pill in the composer)
      // carry state even before any menu is opened, and inline chip controls
      // (DeepSeek's Instant/Expert/Vision) never appear in a menu at all.
      toggleEntries.push(...surfaceToggleEntries());
      toggleEntries.push(...surfaceControlEntries());
      const inlineTexts = inlineControlTexts();
      texts.push(...inlineTexts);

      // Hosts disagree on what opens their picker: Gemini's Material button
      // needs a real click, while ChatGPT's Radix pill ignores synthetic
      // click() and only opens on pointer events. Try click first, then fall
      // back to the pointer/hover family. (This mismatch is why earlier
      // releases saw "no options" on ChatGPT and disabled the selector.)
      const openControl = async (control) => {
        assertScanActive();
        if (!control) return false;
        nativeScanTrigger = control;
        const baseline = { elements: new Set(menuSurfaceElements()), sawRemoval: false };
        control.click();
        // Menus that honor click() mount fast; fall back to pointer events
        // (ChatGPT's Radix pill) quickly instead of waiting out a long window.
        const clickedOpen = await waitForSurface(260, baseline);
        assertScanActive();
        if (clickedOpen) return true;
        if (control.getAttribute("aria-expanded") !== "true") hoverOpen(control);
        const hoveredOpen = await waitForSurface(500, baseline);
        assertScanActive();
        if (hoveredOpen) return true;
        if (control.getAttribute("aria-expanded") === "true") return waitForSurface(2400, baseline);
        // A picker may already have been open when probing began. Its first
        // click closes it; click-only controls need one explicit reopening.
        control.click();
        return waitForSurface(260, baseline);
      };
      const openTrigger = () => openControl(trigger);

      if (trigger) {
        // Menus render into portals asynchronously; wait for the surface to
        // mount rather than sampling at a fixed delay.
        rootMenuOpened = await openTrigger();
        if (rootMenuOpened) rootPrimaryReady = await waitForPrimaryOptions(config.name);
        const initialSurface = rootMenuOpened ? menuSurfaceElements() : [];
        if (rootMenuOpened) captureSurface(initialSurface);
        // Promotional/entitlement rows can arrive one render after the core
        // options (Claude's Fable row is a current example). Require two stable
        // observations and allow a longer bounded window for entitlement data.
        let lastCount = initialSurface.length;
        let stableRounds = 0;
        for (let settle = 0; rootMenuOpened && settle < 6; settle += 1) {
          // Preserve the full lock-badge window for restricted options.
          // Flat, populated menus can settle much sooner than loading menus.
          const pendingFable = config.name === "Claude" && !dynamicOptions.some((label) => /\bFable\b/i.test(label));
          const stableDelay = rootPrimaryReady && lastCount > 1 ? 70 : 180;
          await waitForDom(limitedRows.size || pendingFable ? 240 : stableDelay);
          const surface = menuSurfaceElements();
          const count = surface.length;
          captureSurface(surface);
          const busy = surface.some((el) => el.closest?.('[aria-busy="true"]'));
          stableRounds = count === lastCount && !busy ? stableRounds + 1 : 0;
          if (stableRounds >= 2) break;
          lastCount = count;
        }

        // Use the already-open root for the first submenu. A second pass
        // needs a fresh root because the first portal can detach its parent.
        const submenuRowFor = (kind) => menuSurfaceElements().find((el) => {
          const text = surfaceOptionText(el.textContent || el.getAttribute("aria-label") || "");
          const hasSubmenu = /^(?:menu|listbox)$/i.test(el.getAttribute("aria-haspopup") || "");
          if (kind === "models" && hasSubmenu && current?.label && modelLabelsMatch(current.label, text)) return true;
          if (ADAPTERS?.isCapabilitySubmenu) return ADAPTERS.isCapabilitySubmenu(kind, text, hasSubmenu);
          if (kind === "models") return /^(?:more|legacy|other|older)\s+models?\b|^expand\s+more\b/i.test(text);
          return /^(?:effort|thinking\s+(?:level|effort)|reasoning)\b/i.test(text);
        });

        const exploreSubmenu = async (kind, reopen = false) => {
          if (reopen) {
            await closeControl(trigger);
            if (!await openTrigger()) return { opened: false, complete: false };
            await waitForPrimaryOptions(config.name);
          }
          const row = submenuRowFor(kind);
          if (!row) return { opened: false, complete: false };
          const parentElements = new Set(menuSurfaceElements());
          limitedRows.clear();
          const before = (ADAPTERS ? ADAPTERS.unique(surfaceTexts()) : surfaceTexts()).sort().join("\n");
          assertScanActive();
          hoverOpen(row);
          await waitForSurface(180, { elements: parentElements, sawRemoval: false });
          assertScanActive();
          let after = (ADAPTERS ? ADAPTERS.unique(surfaceTexts()) : surfaceTexts()).sort().join("\n");
          if (after === before && row.getAttribute("aria-expanded") !== "true") {
            row.click();
            await waitForSurface(180, { elements: parentElements, sawRemoval: false });
            after = (ADAPTERS ? ADAPTERS.unique(surfaceTexts()) : surfaceTexts()).sort().join("\n");
          }
          const primaryReady = kind !== "models" || await waitForPrimaryOptions(config.name, 3200, parentElements);
          after = (ADAPTERS ? ADAPTERS.unique(surfaceTexts()) : surfaceTexts()).sort().join("\n");
          captureSurface();
          const opened = row.getAttribute("aria-expanded") === "true" || after !== before;
          const complete = opened && primaryReady ? await captureMenuPages(captureSurface) : false;
          if (kind === "models" && complete) await confirmLiveOptions();
          return { opened, complete };
        };

        // Peek at the still-open menu first: providers with flat menus (Gemini,
        // Grok, Perplexity, DeepSeek…) have no submenu rows, so both close/
        // reopen passes — the slowest part of the scan — are skipped entirely.
        rootMenuComplete = rootMenuOpened && rootPrimaryReady ? await captureMenuPages(captureSurface) : false;
        if (rootMenuComplete) await confirmLiveOptions();
        modelSubmenuRequired = rootMenuOpened && (!!submenuRowFor("models")
          || texts.some((text) => ADAPTERS?.isCapabilitySubmenu
            ? ADAPTERS.isCapabilitySubmenu("models", surfaceOptionText(text), false)
            : /^(?:more|legacy|other|older)\s+models?\b|^expand\s+more\b/i.test(surfaceOptionText(text))));
        effortSubmenuRequired = rootMenuOpened && (!!submenuRowFor("effort")
          || texts.some((text) => ADAPTERS?.isCapabilitySubmenu
            ? ADAPTERS.isCapabilitySubmenu("effort", surfaceOptionText(text), false)
            : /^(?:effort|thinking\s+(?:level|effort)|reasoning)\b/i.test(surfaceOptionText(text))));
        if (modelSubmenuRequired) {
          const result = await exploreSubmenu("models");
          modelSubmenuOpened = result.opened;
          modelSubmenuComplete = result.complete;
        }
        if (effortSubmenuRequired) {
          capturingModels = false;
          const result = await exploreSubmenu("effort", modelSubmenuRequired);
          effortSubmenuOpened = result.opened;
          effortSubmenuComplete = result.complete;
        }

        await closeControl(trigger);
      }

      if (chat && !preexistingOptions.size) {
        assertScanActive();
        Object.assign(chatStates, await chat.scanTools(scanActive));
        assertScanActive();
      }

      // Some providers expose the secondary axis in a wholly separate control:
      // Qwen has a Thinking combobox and Perplexity has a Search workflow menu.
      // Scan it independently instead of assuming every effort/mode is nested in
      // the model picker.
      if (secondaryControlSeparate) {
        capturingModels = false;
        secondaryMenuOpened = await openControl(secondaryTrigger);
        if (secondaryMenuOpened) {
          captureSurface();
          await waitForDom(180);
          captureSurface();
          secondaryMenuComplete = await captureMenuPages(captureSurface);
        }
        await closeControl(secondaryTrigger);
      }

      const modelDetails = ADAPTERS?.recognizeModelDetails
        ? ADAPTERS.recognizeModelDetails(config.name, modelTexts)
        : [];
      const modelBadges = {};
      modelDetails.forEach((detail) => {
        if (detail.badges && detail.badges.length) modelBadges[detail.label] = detail.badges;
      });
      // Structured live labels supersede truncated regex prefixes, but partial
      // scans never inherit disappeared choices from the previous snapshot.
      const recognizedModels = modelDetails.map((detail) => detail.label).filter((label) => !dynamicOptions.some((native) =>
        !ADAPTERS.modelIdentityMatches(native, label) && ADAPTERS.modelOptionScore(label, native) > 0));
      const currentLabel = current?.label && !dynamicOptions.some((native) =>
        !dynamicOptions.includes(current.label) && !ADAPTERS.modelIdentityMatches(native, current.label)
          && ADAPTERS.modelOptionScore(current.label, native) > 0) ? current.label : "";
      const models = ADAPTERS
        ? ADAPTERS.sanitizeModelLabels(config.name, ADAPTERS.unique([currentLabel, ...dynamicOptions, ...recognizedModels]))
        : [current?.label].filter(Boolean);
      let efforts = chat ? sharedConfig.effortLabels.filter((label) => chatEfforts.has(label))
        : ADAPTERS ? ADAPTERS.recognizeEfforts(config.name, texts) : [];
      // A few menus list only the non-default reasoning choice. Preserve the
      // configured default for the current model when any live effort evidence
      // was observed (Gemini lists "Extended thinking" but Standard is implicit).
      const currentModelConfig = (sharedConfig.models || []).find((model) => {
        const label = typeof model === "string" ? model : model?.label;
        return label === current?.label;
      });
      const defaultEffort = typeof currentModelConfig?.default === "string" ? currentModelConfig.default : "";
      if (efforts.length && defaultEffort) efforts = ADAPTERS.unique([defaultEffort, ...efforts]);
      const modes = ADAPTERS?.recognizeModes ? ADAPTERS.recognizeModes(config.name, texts) : [];
      const toggles = chat ? sharedConfig.toggles.filter((name) => typeof chatStates[name] === "boolean")
        : ADAPTERS ? ADAPTERS.recognizeToggles(config.name, texts) : [];
      const toggleStates = chat ? chatStates : ADAPTERS?.recognizeToggleStates
        ? ADAPTERS.recognizeToggleStates(config.name, toggleEntries)
        : {};
      // Product surfaces (ChatGPT Chat/Work, Claude Chat/Cowork) are a
      // segmented radio pair captured by the same checked-state pass.
      const surfaceInfo = ADAPTERS?.recognizeSurfaces
        ? ADAPTERS.recognizeSurfaces(config.name, toggleEntries)
        : { surfaces: [], active: "" };
      // The currently selected operating mode, read from checked-state rows
      // rather than visible text ordering.
      const checkedTexts = toggleEntries.filter((entry) => entry.checked).map((entry) => entry.text);
      const activeModes = ADAPTERS?.recognizeModes ? ADAPTERS.recognizeModes(config.name, checkedTexts) : [];

      // Verification is category-specific. Finding an Extended toggle must not
      // certify a one-row model capture, and finding models must not make an empty
      // reasoning list authoritative.
      const selectorKind = sharedConfig.selectorKind || "model";
      const verification = ADAPTERS?.verificationForScan
        ? ADAPTERS.verificationForScan(sharedConfig, {
          nativeControl: nativePrimary,
          rootMenuOpened,
          rootMenuComplete: rootMenuComplete && (selectorKind === "mode" || dynamicOptions.length > 0 || modelDetails.length > 0),
          secondaryControlSeparate,
          secondaryNativeControl: !!secondaryTrigger,
          secondaryMenuOpened,
          secondaryMenuComplete,
          modelSubmenuRequired,
          modelSubmenuOpened,
          modelSubmenuComplete,
          effortSubmenuRequired,
          effortSubmenuOpened,
          effortSubmenuComplete,
          inlineModesObserved: inlineTexts.length > 0 && modes.length > 0,
          modesObserved: modes.length > 0,
          effortsObserved: chat ? chatEfforts.size > 1 : efforts.length > 0,
          togglesObserved: toggles.length > 0 && (rootMenuOpened || inlineTexts.length > 0 || toggleEntries.length > 0),
          surfaces: surfaceInfo.surfaces
        })
        : {
          modelsVerified: false,
          modesVerified: false,
          effortsVerified: false,
          togglesVerified: false,
          surfacesVerified: false,
          primaryOptionsVerified: false,
          optionsVerified: false
        };
      const inferenceTexts = ADAPTERS ? ADAPTERS.unique(texts).slice(0, 80) : texts.slice(0, 80);
      const capabilities = {
        provider: config.name,
        schemaVersion: CAPABILITY_SCHEMA_VERSION,
        extensionVersion: EXTENSION_VERSION,
        routeFamily: routeFamily(),
        selectorKind,
        selectorLabel: sharedConfig.selectorLabel || "model",
        scanned: true,
        nativeControl: nativePrimary,
        ...verification,
        // Presence of the native control is what keeps the selector enabled;
        // an unverified option list only downgrades availability to
        // "uncertain" (see ShikiProviderAdapters.availabilityFor).
        modelSelector: nativePrimary,
        effortSelector: !!secondaryTrigger || !!inlinePrimaryControl()
          || efforts.length > 0 || toggles.length > 0 || modes.length > 0,
        models,
        modes,
        // Reasoning and thinking switches describe the model scanned, not
        // every model offered by this provider. Ignore them after switching.
        effortModel: current?.label || "",
        ...(chat ? { activeEffort: chatSelected } : {}),
        efforts,
        toggles,
        toggleStates,
        modelBadges,
        activeMode: activeModes[0] || "",
        surfaces: surfaceInfo.surfaces,
        activeSurface: surfaceInfo.active,
        voiceAvailable: !!findVoiceControl(),
        updatedAt: Date.now()
      };
      if (ADAPTERS) {
        // A model menu can advertise a higher paid tier (for example a Free
        // account seeing "ChatGPT Plus — Upgrade"). Direct account/profile plan
        // evidence is authoritative and must beat promotional menu copy.
        const accountPlan = ADAPTERS.inferPlan(config.name, { ...capabilities, texts: accountTexts });
        const inferredPlan = ADAPTERS.inferPlan(config.name, { ...capabilities, texts: inferenceTexts });
        capabilities.plan = accountPlan.confidence === "high" ? accountPlan : inferredPlan;
      } else {
        capabilities.plan = { label: "Unknown", confidence: "low", source: "capabilities" };
      }

      const startupIdentity = capabilities.primaryOptionsVerified ? observedStartupIdentity() : null;
      if (startupIdentity && modelLabelsMatch(current?.label, startupIdentity.model)) {
        const fingerprint = await startupFingerprint(startupIdentity);
        if (fingerprint && JSON.stringify(observedStartupIdentity()) === JSON.stringify(startupIdentity)) capabilities.startupFingerprint = fingerprint;
      }

      assertScanActive();
      if (chat) {
        livePickerScope = samePickerScope(pickerScope) ? pickerScope : null;
        capabilities.models = models.filter((label) => !ADAPTERS.liveOnlyModel(config.name, label)
          || (livePickerScope && confirmedLiveOnly.has(label)));
        if (ADAPTERS.liveOnlyModel(config.name, capabilities.effortModel)
          && !capabilities.models.includes(capabilities.effortModel)) capabilities.effortModel = "";
      }
      detectedCapabilities = capabilities;
      startupCacheCandidate = null;
      initialCapabilityScanComplete = initialCapabilityScanComplete || capabilities.primaryOptionsVerified
        || chatOnly || composerOnly || (!modelSelectors().length && !inlinePrimaryControl());
      if (!initialCapabilityScanComplete && Date.now() - PAGE_START < STARTUP_TIMEOUT_MS) {
        window.setTimeout(() => discoverCapabilities(true), 500);
      }
      capabilityErrorRetries = 0;
      lastCapabilityScan = capabilities.updatedAt;
      cacheStats.lastScanDurationMs = Date.now() - scanStartedAt;
      readCapabilityCache((cached) => {
        if (!scanActive()) return;
        const all = { ...cached };
        // The cache is shared between tabs and accounts. Never persist gated
        // model names or this chat's active switches there.
        all[config.name] = ADAPTERS.sanitizeCapabilitySnapshot(config.name, {
          ...capabilities, toggleStates: {}, ...(config.name === "ChatGPT" && { toggles: [] })
        }, EXTENSION_VERSION);
        writeCapabilityCache(all);
      });
      return capabilities;
    })().catch(() => {
      if (!scanActive()) return detectedCapabilities || baseCapabilities();
      const fallback = baseCapabilities();
      // A thrown probe did not verify absence. Keep the snapshot unscanned so
      // the skin uses catalog fallbacks, and retry a few times after transient
      // provider hydration/menu failures.
      fallback.scanned = false;
      fallback.plan = { label: "Unknown", confidence: "low", source: "scan-error" };
      if (!initialCapabilityScanComplete) startupState = { status: startupState.status, reason: "scan-error" };
      detectedCapabilities = fallback;
      if (capabilityErrorRetries < 3) {
        capabilityErrorRetries += 1;
        window.setTimeout(() => discoverCapabilities(true), 700 * capabilityErrorRetries);
      }
      return fallback;
    }).finally(() => {
      revealNativeControls();
      nativeScanTrigger = null;
      capabilityScanPromise = null;
      refreshStartupState();
      postState();
    });

    refreshStartupState();
    postState();
    return capabilityScanPromise;
  }

  function invalidateModelDependentCapabilities(modelLabel) {
    if (!detectedCapabilities || !modelLabel || !detectedCapabilities.effortModel
      || modelLabelsMatch(detectedCapabilities.effortModel, modelLabel)) return;
    detectedCapabilities = {
      ...detectedCapabilities, effortModel: modelLabel,
      efforts: [], activeEffort: "", toggles: [], toggleStates: {}, effortsVerified: false, togglesVerified: false
    };
    lastCapabilityScan = 0;
  }

  function stateFromPage() {
    expireLivePickerRows();
    const conversations = extractConversations();
    const activeConversation = extractActiveConversation(conversations);
    resetCachesForConversation(activeConversation);

    const observedModel = extractModel();
    invalidateModelDependentCapabilities(observedModel?.label);
    const model = ADAPTERS.modelForDisplay(provider().name, observedModel, detectedCapabilities);
    if (chatControls && detectedCapabilities && !capabilityScanPromise && !modelSwitchInProgress) {
      const { states } = chatControls.read(chatControls.inline());
      if (Object.keys(states).some((name) => detectedCapabilities.toggleStates?.[name] !== states[name])) {
        detectedCapabilities = { ...detectedCapabilities,
          toggles: ADAPTERS.unique([...detectedCapabilities.toggles, ...Object.keys(states)]),
          toggleStates: { ...detectedCapabilities.toggleStates, ...states }, updatedAt: Date.now() };
      }
    }
    const level = detectedCapabilities?.activeEffort;
    const turns = messageNodes();
    if (uncertainSubmission) reconcileLateSubmission(turns);
    const messages = extractMessages(turns);
    const generating = detectGenerating();
    // A visible Stop control is usable while streaming. Some providers instead
    // mark the answer itself as finished, or attach its final feedback controls.
    const tail = turns.at(-1);
    const replyComplete = !generating && messages.at(-1)?.author === "assistant" && !!tail &&
      (tail.getAttribute("aria-busy") === "false" || tail.getAttribute("data-message-status") === "complete" ||
        !!tail.querySelector('[data-testid="copy-turn-action-button"],[data-testid="good-response-turn-action-button"]'));
    return {
      provider: provider().name,
      startup: refreshStartupState(generating && messages.length > 0),
      conversation: activeConversation,
      conversations,
      activeConversationId: activeConversation.id,
      historyTraversal, replyComplete,
      model,
      effort: extractEffort() || (level ? { label: level, level: normOption(level) } : null),
      capabilities: detectedCapabilities || baseCapabilities(),
      messages,
      profileImage,
      richFormatting,
      imageControl,
      ...(provider().name === "ChatGPT" ? { nativeFeatures: nativeFeaturesFromPage(turns) } : {}),
      generating,
      historyLoading,
      historyHasMore,
      conversationsLoading,
      conversationsHasMore
    };
  }

  function sameArray(left, right, compare = (a, b) => a === b) {
    if (left === right) return true;
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    for (let index = 0; index < left.length; index += 1) {
      if (!compare(left[index], right[index])) return false;
    }
    return true;
  }

  function sameConversation(left, right) {
    return left === right || !!(left && right
      && left.id === right.id
      && left.href === right.href
      && left.title === right.title
      && left.label === right.label);
  }

  function sameMessage(left, right) {
    if (left === right) return true;
    if (!left || !right || left.author !== right.author || left.text !== right.text || left.turnId !== right.turnId) return false;
    if (left.blocks !== right.blocks) return false;
    return sameArray(left.images || [], right.images || [], (a, b) => a === b || !!(a && b
      && a.src === b.src && a.alt === b.alt && a.width === b.width && a.height === b.height && a.srcset === b.srcset));
  }

  function sameState(left, right) {
    if (left === right) return true;
    if (!left || !right) return false;
    return left.provider === right.provider
      && left.startup?.status === right.startup?.status
      && left.startup?.reason === right.startup?.reason
      && sameConversation(left.conversation, right.conversation)
      && left.activeConversationId === right.activeConversationId
      && sameArray(left.conversations, right.conversations, sameConversation)
      && left.model?.id === right.model?.id
      && left.model?.label === right.model?.label
      && left.effort?.label === right.effort?.label
      && left.effort?.level === right.effort?.level
      && left.capabilities === right.capabilities
      && sameArray(left.messages, right.messages, sameMessage)
      && left.profileImage === right.profileImage
      && left.richFormatting === right.richFormatting
      && left.imageControl === right.imageControl
      && JSON.stringify(left.nativeFeatures) === JSON.stringify(right.nativeFeatures)
      && left.historyTraversal === right.historyTraversal
      && left.replyComplete === right.replyComplete
      && left.generating === right.generating
      && left.historyLoading === right.historyLoading
      && left.historyHasMore === right.historyHasMore
      && left.conversationsLoading === right.conversationsLoading
      && left.conversationsHasMore === right.conversationsHasMore;
  }

  // Avoid repeatedly structured-cloning and re-rendering an unchanged transcript.
  // The periodic heartbeat still scans the host page, but it only crosses the
  // iframe boundary when something visible or actionable actually changed.
  // Host apps that hydrate or reconcile at the document level (ChatGPT early,
  // Claude ~7s after load) sweep foreign <html> children, detaching the
  // workspace frame. Remount when that happens — rate-limited, and giving up
  // if a page removes it persistently so we never fight a remover forever.
  function remountFrameIfDetached() {
    if (!frame || frame.isConnected) return;
    if (!enabled || voicePassthrough || nativePassthrough || !isSupportedRoute()) return;
    const now = Date.now();
    if (now - lastFrameRemountAt <= 1200) return;
    if (now - frameRemountWindowStart > 60000) {
      frameRemountWindowStart = now;
      frameRemountCount = 0;
    }
    if (frameRemountCount >= 8) return;
    frameRemountCount += 1;
    lastFrameRemountAt = now;
    // Reattach directly (not ensureFrame) so a hidden workspace stays hidden:
    // remounting must restore presence, never override visibility choices.
    if (!document.getElementById(FRAME_ID)) {
      lastPostedState = null;
      frameReady = false;
      document.documentElement.appendChild(frame);
    }
    if (!frame.hidden) document.documentElement.classList.add("shiki-docs-skin-active");
  }

  // The sweep can land while the tab is hidden (no heartbeat), so listen for
  // the removal itself instead of guessing times. The short delay lets a
  // wholesale reconciliation finish before we re-append.
  function watchFrameRemoval() {
    if (frameKeeperObserver) return;
    frameKeeperObserver = new MutationObserver(() => {
      if (!frame || frame.isConnected) return;
      if (enabled && !nativePassthrough && isSupportedRoute()) globalThis.ShikiPage?.waitForFrame();
      window.setTimeout(remountFrameIfDetached, 150);
    });
    frameKeeperObserver.observe(document.documentElement, { childList: true });
  }

  function postState(force = false, preparedState = null) {
    // Watchdog: a detached frame has no contentWindow, so without this check
    // every later sync would silently no-op and the workspace never comes back.
    if (frame && !frame.isConnected) {
      remountFrameIfDetached();
      return preparedState;
    }
    if (!frameReady || !frame?.contentWindow) return preparedState;
    const state = preparedState || stateFromPage();
    if (!force && sameState(lastPostedState, state)) return state;
    // Avatar data can be a megabyte. Always send it on first paint,
    // explicit refresh and changes (including reset), never on every token.
    const payload = !force && state.profileImage && lastPostedState?.profileImage === state.profileImage
      ? { ...state, profileImage: undefined } : state;
    lastPostedState = state;
    frame.contentWindow.postMessage({
      source: HOST_SOURCE,
      type: "host-state",
      state: payload
    }, SKIN_ORIGIN);
    return state;
  }

  // The provider can confirm a send while its workspace iframe is detached.
  // Keep only recent opaque receipt IDs in this page, never the draft payload.
  const acceptedRequests = new Set();
  function notifySkin(type, payload = {}) {
    if (type === "submit-result" && payload.ok && payload.requestId) {
      acceptedRequests.add(payload.requestId);
      if (acceptedRequests.size > 32) acceptedRequests.delete(acceptedRequests.values().next().value);
    }
    if (!frameReady || !frame?.isConnected || !frame?.contentWindow) return;
    frame.contentWindow.postMessage({ source: HOST_SOURCE, type, ...payload }, SKIN_ORIGIN);
  }

  function onWorkspaceReady() {
    globalThis.ShikiPage?.ready();
    frameReady = true;
    postState(true);
    beginConversationLoad(true);
    // The cache can resolve while preferences still say disabled. A page
    // with no referrer also prevents the iframe's first ready message.
    // Use either readiness signal to recover that missed scan immediately.
    window.setTimeout(() => {
      if (!liveCapabilityScanStarted && (!startupCacheValidated || Date.now() - PAGE_START >= 350)) discoverCapabilities(false);
    }, 0);
  }

  function injectStyle() {
    // Build stamp so live pages reveal which extension build is running.
    try {
      document.documentElement.dataset.shikiBuild = chrome.runtime.getManifest().version_name
        || chrome.runtime.getManifest().version;
    } catch {
      /* orphaned context */
    }
    if (document.getElementById(STYLE_ID)) return;

    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      #${FRAME_ID} {
        position: fixed;
        inset: 0;
        width: 100vw;
        height: 100dvh;
        border: 0;
        z-index: 2147483647;
        background: #f8fafd;
      }

      html.shiki-docs-skin-active,
      html.shiki-docs-skin-active body {
        overflow: hidden !important;
      }

      html.${NATIVE_CONTROL_MASK_CLASS} [role="menu"],
      html.${NATIVE_CONTROL_MASK_CLASS} [role="listbox"],
      html.${NATIVE_CONTROL_MASK_CLASS} nav[aria-label="Add attachment actions"],
      html.${NATIVE_CONTROL_MASK_CLASS} [role="dialog"],
      html.${NATIVE_CONTROL_MASK_CLASS} [popover]:popover-open,
      html.${NATIVE_CONTROL_MASK_CLASS} [data-radix-popper-content-wrapper],
      html.${NATIVE_CONTROL_MASK_CLASS} [data-base-ui-portal],
      html.${NATIVE_CONTROL_MASK_CLASS} [data-side][data-align],
      html.${NATIVE_CONTROL_MASK_CLASS} .ant-dropdown,
      html.${NATIVE_CONTROL_MASK_CLASS} .ant-select-dropdown,
      html.${NATIVE_CONTROL_MASK_CLASS} .n-popover__content.models-popover,
      html.${NATIVE_CONTROL_MASK_CLASS} .n-popover__content.effort-popover,
      html.${NATIVE_CONTROL_MASK_CLASS} .cdk-overlay-pane {
        opacity: 0 !important;
        pointer-events: none !important;
        transition: none !important;
        animation: none !important;
      }
    `;
    document.documentElement.appendChild(style);
  }

  function ensureFrame() {
    injectStyle();
    globalThis.ShikiPage?.activate(true);
    if (!frame?.isConnected) globalThis.ShikiPage?.waitForFrame();
    voicePassthrough = false;
    nativePassthrough = "";
    document.getElementById(NATIVE_RETURN_ID)?.remove();

    if (frame && !frame.isConnected) {
      // The host page removed the frame (document-level hydration). Reattach
      // the SAME node — it reloads index.html and the load listener re-posts
      // the full state. Guard against a duplicate mounted by a newer content
      // script generation after an extension reload.
      if (!document.getElementById(FRAME_ID)) {
        frame.hidden = false;
        frame.style.removeProperty("display");
        lastPostedState = null;
        frameReady = false;
        document.documentElement.appendChild(frame);
      }
      document.documentElement.classList.add("shiki-docs-skin-active");
      return;
    }

    if (frame) {
      frame.hidden = false;
      frame.style.removeProperty("display");
      document.documentElement.classList.add("shiki-docs-skin-active");
      postState(true);
      notifySkin("refresh-title");
      return;
    }

    frame = document.createElement("iframe");
    frame.id = FRAME_ID;
    frame.title = "Docs style";
    frame.src = chrome.runtime.getURL("index.html");
    lastPostedState = null;
    frameReady = false;
    frame.addEventListener("load", () => {
      if (!frameReady) onWorkspaceReady();
    });
    document.documentElement.appendChild(frame);
    document.documentElement.classList.add("shiki-docs-skin-active");
    watchFrameRemoval();
  }

  function hideFrame() {
    globalThis.ShikiPage?.activate(false);
    if (frame) {
      frame.hidden = true;
      frame.style.setProperty("display", "none", "important");
    }
    document.documentElement.classList.remove("shiki-docs-skin-active");
  }

  function setEnabled(nextEnabled) {
    if (voiceHandoffPending) observeNativeVoiceReturn();
    const preserveVoice = voiceHandoffPending || isNativeVoiceModeActive();
    if (preserveVoice) {
      voiceHandoffPending = true;
      watchNativeVoiceLifecycle();
    }
    enabled = nextEnabled;
    voicePassthrough = false;
    nativePassthrough = "";
    nativeInteractionEpoch += 1;
    clearNativeHandoff();
    globalThis.ShikiMeetSkin?.stop();
    document.getElementById(NATIVE_RETURN_ID)?.remove();
    chrome.storage.local.set({ [STORAGE_KEY]: enabled });

    if (enabled && preserveVoice) {
      suspendForNativeFeature("voice");
      return;
    }
    if (enabled && isSupportedRoute()) {
      ensureFrame();
      startSync();
    } else {
      hideFrame();
      stopSync();
      nativeControlMaskDepth = 0;
      document.documentElement.classList.remove(NATIVE_CONTROL_MASK_CLASS);
    }
  }

  function toggle() {
    if (voicePassthrough || nativePassthrough) {
      restoreNativeFeature();
      return;
    }
    setEnabled(!enabled);
  }

  function suspendForProviderVoice() {
    suspendForNativeFeature("voice");
  }

  function clearNativeHandoff() {
    try { sessionStorage.removeItem(NATIVE_HANDOFF_KEY); } catch { /* storage can be disabled */ }
  }

  function saveNativeHandoff(feature) {
    if (!["health", "dot", "skydive"].includes(feature)) return;
    try {
      sessionStorage.setItem(NATIVE_HANDOFF_KEY, JSON.stringify({ feature, returnHref: nativeReturnHref, createdAt: Date.now() }));
    } catch { /* SPA navigation still retains the in-memory handoff */ }
  }

  function readNativeHandoff() {
    try {
      const entry = JSON.parse(sessionStorage.getItem(NATIVE_HANDOFF_KEY));
      if (provider().name !== "ChatGPT" || !isSupportedRoute() || !["health", "dot", "skydive"].includes(entry?.feature)
        || !Number.isFinite(entry.createdAt)
        || Date.now() - entry.createdAt > 30 * 60 * 1000 || entry.createdAt > Date.now()) return null;
      const url = new URL(entry.returnHref);
      if (url.origin !== location.origin || !isSupportedRoute(url.pathname)) return null;
      return { feature: entry.feature, returnHref: url.href };
    } catch { return null; }
  }

  function showNativeReturnControl() {
    if (document.getElementById(NATIVE_RETURN_ID)) return;
    const button = document.createElement("button");
    button.id = NATIVE_RETURN_ID;
    button.type = "button";
    button.textContent = chrome.i18n?.getMessage("returnToDocument") || "Return to document";
    button.style.cssText = "all:initial;position:fixed;right:16px;top:16px;z-index:40;box-sizing:border-box;max-width:calc(100vw - 32px);padding:10px 16px;border:1px solid #c7c7c7;border-radius:24px;background:#fff;color:#1f1f1f;font:500 14px/1.4 Arial,sans-serif;box-shadow:0 2px 8px #0003;cursor:pointer;text-align:center;";
    if (nativePassthrough === "voice" || nativePassthrough === "skydive") {
      // The mobile call bar fills the bottom edge. Keep the return action in a
      // separate row, clear of call controls and Skydive's sidebar header.
      button.style.top = "auto";
      button.style.left = "24px";
      button.style.right = "auto";
      button.style.bottom = "max(104px, calc(env(safe-area-inset-bottom) + 84px))";
      button.style.zIndex = "2147483647";
    }
    button.addEventListener("click", restoreNativeFeature);
    button.addEventListener("focus", () => { button.style.outline = "3px solid #1a73e8"; });
    button.addEventListener("blur", () => { button.style.outline = "none"; });
    document.documentElement.appendChild(button);
  }

  function suspendForNativeFeature(feature) {
    nativePassthrough = feature;
    voicePassthrough = feature === "voice";
    nativeInteractionEpoch += 1;
    if (!nativeReturnHref) nativeReturnHref = location.href;
    nativeControlMaskDepth = 0;
    document.documentElement.classList.remove(NATIVE_CONTROL_MASK_CLASS);
    hideFrame();
    stopSync();
    saveNativeHandoff(feature);
    showNativeReturnControl();
    if (feature === "voice") {
      voiceHandoffPending = true;
      watchNativeVoiceLifecycle();
    }
    if (feature === "voice" && ["ChatGPT", "Gemini"].includes(provider().name)) {
      const epoch = nativeInteractionEpoch;
      globalThis.ShikiMeetSkin?.start({
        provider: provider().name,
        title: chrome.i18n?.getMessage("liveConversation") || "Live conversation",
        profile: meetProfile(),
        labels: {
          chat: chrome.i18n?.getMessage("chat") || "Chat",
          closeChat: chrome.i18n?.getMessage("closeChat") || "Close chat",
          editProfile: chrome.i18n?.getMessage("editProfile") || "Edit profile",
          you: chrome.i18n?.getMessage("profileNamePlaceholder") || "You",
          inCallMessages: chrome.i18n?.getMessage("inCallMessages") || "In-call messages",
          openSettingsFailed: chrome.i18n?.getMessage("openSettingsFailed") || "Open Shiki from the browser toolbar to change settings."
        },
        onEditProfile: openNativeProfileSettings,
        onEnded: () => {
          if (nativePassthrough === "voice" && nativeInteractionEpoch === epoch && !isNativeVoiceModeActive()) {
            voiceHandoffPending = false;
            restoreNativeFeature();
          }
        }
      });
    } else {
      globalThis.ShikiMeetSkin?.stop();
    }
  }

  function normalizeProfileName(value) {
    return typeof value === "string"
      ? Array.from(value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim()).slice(0, 60).join("")
      : "";
  }

  function meetProfile() {
    return { name: profileName || chrome.i18n?.getMessage("profileNamePlaceholder") || "You", avatar: profileImage };
  }

  async function openNativeProfileSettings() {
    if (nativePassthrough !== "voice" || !enabled) return false;
    try {
      const result = await chrome.runtime.sendMessage({ type: "open-settings", section: "profile" });
      return result?.ok === true;
    } catch {
      return false;
    }
  }

  function isNativeVoiceModeActive() {
    if (globalThis.ShikiMeetSkin?.getState?.().status === "active") return true;
    // An unrecognized layout must not make a live call disappear behind Docs.
    // These explicit native call actions also cover sessions awaiting styling.
    return Array.from(document.querySelectorAll('button, [role="button"]')).some((el) => {
      if (isShikiOwnedNode(el) || !isElementVisible(el)) return false;
      const label = cleanText(el.getAttribute("aria-label") || el.getAttribute("title") || el.textContent || "");
      return /^(?:end|exit|close|stop) (?:voice(?: mode| chat| conversation)?|conversation|call)$/i.test(label);
    });
  }

  function observeNativeVoiceReturn() {
    if (!voiceHandoffPending) return;
    const active = isNativeVoiceModeActive();
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"], [aria-modal="true"]'))
      .some((el) => !isShikiOwnedNode(el) && isElementVisible(el));
    const control = findVoiceControl();
    const label = control ? cleanText(control.getAttribute("aria-label") || control.getAttribute("title") || control.textContent || "") : "";
    const startAvailable = control && isElementVisible(control)
      && !control.closest('[aria-hidden="true"], [hidden], [inert]')
      && (control === voiceLaunchControl || /^(?:start|open|enter) (?:voice(?: mode| chat| conversation)?|(?:gemini )?live)$/i.test(label));
    if (active || !startAvailable) voiceStartWasUnavailable = true;
    // Absence of End during initial hydration is not completion. Require a
    // native return to the enabled launch control after it became unavailable.
    if (!active && !dialogs && startAvailable && voiceStartWasUnavailable) {
      voiceHandoffPending = false;
      voiceLifecycleObserver?.disconnect();
      voiceLifecycleObserver = null;
    }
  }

  function watchNativeVoiceLifecycle() {
    if (!voiceLifecycleObserver) {
      voiceLifecycleObserver = new MutationObserver(observeNativeVoiceReturn);
      voiceLifecycleObserver.observe(document.documentElement, { childList: true, subtree: true, attributes: true,
        attributeFilter: ["aria-label", "title", "aria-hidden", "aria-disabled", "disabled", "hidden", "class", "style"] });
    }
    observeNativeVoiceReturn();
  }

  function restoreNativeFeature() {
    if (nativePassthrough === "voice") observeNativeVoiceReturn();
    if ((nativePassthrough === "voice" && voiceHandoffPending) || isNativeVoiceModeActive()) {
      const button = document.getElementById(NATIVE_RETURN_ID);
      if (button) {
        const message = chrome.i18n?.getMessage("endVoiceToReturn") || "End the voice conversation to return.";
        button.textContent = message;
        button.title = message;
        button.setAttribute("aria-live", "polite");
      }
      return;
    }
    const feature = nativePassthrough;
    const returnHref = nativeReturnHref;
    clearNativeHandoff();
    globalThis.ShikiMeetSkin?.stop();
    voiceLifecycleObserver?.disconnect();
    voiceLifecycleObserver = null;
    voiceHandoffPending = false;
    voiceStartWasUnavailable = false;
    voiceLaunchControl = null;
    document.getElementById(NATIVE_RETURN_ID)?.remove();
    nativePassthrough = "";
    voicePassthrough = false;
    nativeReturnHref = "";
    nativeInteractionEpoch += 1;
    if (["health", "dot", "skydive"].includes(feature) && returnHref && returnHref !== location.href) {
      // Feature dashboards cannot be flattened into a document. Return to the
      // document that opened them, even after a full-page native navigation.
      location.assign(returnHref);
      return;
    }
    if (enabled && isSupportedRoute()) {
      ensureFrame();
      startSync();
      frame?.focus();
      postState(true);
    }
  }

  // Mutation-driven sync: give replies a faster cadence than ordinary toolbar churn. A pending
  // low-priority sync can move forward when a new token arrives.
  let observer = null;
  let observerSyncTimer = 0;
  let observerSyncAt = 0;
  let lastObserverSync = 0;
  const OBSERVER_MIN_GAP_MS = 200;
  const TRANSCRIPT_SYNC_GAP_MS = 50;

  function isShikiOwnedNode(value) {
    const el = value?.nodeType === 1 ? value : value?.parentElement;
    if (!el) return false;
    if (el.id === FRAME_ID || el.id === STYLE_ID || el.id === NATIVE_RETURN_ID) return true;
    return !!el.closest?.(`#${FRAME_ID}, #${STYLE_ID}, #${NATIVE_RETURN_ID}`);
  }

  function markDirtyMessagesInSubtree(value) {
    if (!value || value.nodeType !== 1) return false;
    const selectors = messageNodeSelectors();
    if (!selectors.length) return false;
    const selector = selectors.join(", ");
    let marked = false;
    try {
      if (value.matches(selector)) {
        dirtyMessageNodes.add(value);
        marked = true;
      }
      value.querySelectorAll(selector).forEach((node) => {
        dirtyMessageNodes.add(node);
        marked = true;
      });
    } catch {
      forceFullMessageScan = true;
      return true;
    }
    return marked;
  }

  function noteMutations(records) {
    let sawHostMutation = false;
    let transcriptChanged = false;
    records.forEach((record) => {
      if (record.type === "attributes" && record.target.tagName !== "IMG") return;
      if (isShikiOwnedNode(record.target)) return;
      sawHostMutation = true;

      const targetMessage = closestMessageNode(record.target);
      if (targetMessage) {
        dirtyMessageNodes.add(targetMessage);
        transcriptChanged = true;
      }

      record.addedNodes.forEach((node) => {
        if (isShikiOwnedNode(node)) return;
        if (markDirtyMessagesInSubtree(node)) transcriptChanged = true;
      });
      // The turn list is queried fresh each time. Removing a token or closing
      // a popup must not invalidate every other message in a long conversation.
    });
    return sawHostMutation ? (transcriptChanged ? TRANSCRIPT_SYNC_GAP_MS : OBSERVER_MIN_GAP_MS) : null;
  }

  function requestSync(gap) {
    if (gap === null || !enabled || document.hidden) return;
    const now = Date.now();
    const due = Math.max(now, lastObserverSync + gap);
    if (observerSyncTimer && observerSyncAt <= due) return;
    if (observerSyncTimer) window.clearTimeout(observerSyncTimer);
    observerSyncAt = due;
    observerSyncTimer = window.setTimeout(() => {
      observerSyncTimer = 0;
      lastObserverSync = Date.now();
      if (!enabled || document.hidden) return;
      const state = postState();
      if (capabilityScanPromise || modelSwitchInProgress || state?.generating) return;
      // Resume discovery as soon as the opening stream ends. A picker may
      // also hydrate after the composer, even after timed retries end.
      if (state?.startup?.status === "streaming" && !liveCapabilityScanStarted) {
        discoverCapabilities(true);
      } else if ((earlyScanRetries || (detectedCapabilities?.scanned && !detectedCapabilities.nativeControl))
        && modelSelectors().length && (visibleModelTrigger() || inlinePrimaryControl())) {
        discoverCapabilities(true);
      }
    }, due - now);
  }

  function startObserver() {
    if (observer || !document.body) return;
    // Watch only content image attributes. Class and style churn on the
    // provider page would otherwise trigger scans unrelated to the transcript.
    observer = new MutationObserver((records) => {
      requestSync(noteMutations(records));
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true,
      attributeFilter: ["src", "srcset", "alt", "width", "height"] });
  }

  function stopObserver() {
    if (observerSyncTimer) window.clearTimeout(observerSyncTimer);
    observerSyncTimer = 0;
    if (observer) {
      observer.disconnect();
      observer = null;
    }
  }

  function startSync() {
    stopSync();
    if (document.hidden) return;
    syncTimer = window.setInterval(() => {
      const state = postState();
      // Long-lived tabs learn provider rollouts without a reload or a manual
      // refresh. Discovery opens menus only, and never selects a new model.
      if (!modelSwitchInProgress && !state?.generating && (!liveCapabilityScanStarted
        || state?.startup?.status === "streaming" || Date.now() - lastCapabilityScan >= CAPABILITY_REFRESH_MS)) {
        discoverCapabilities(false);
      }
    }, SYNC_INTERVAL_MS);
    startObserver();
  }

  function stopSync() {
    if (syncTimer) {
      window.clearInterval(syncTimer);
      syncTimer = 0;
    }
    stopObserver();
  }

  // Background provider tabs do not need to scrape and mirror their DOM until
  // the user returns. Resume with a forced state so the workspace catches up in
  // the same frame without losing any provider-side changes.
  document.addEventListener("visibilitychange", () => {
    if (!enabled || voicePassthrough || nativePassthrough) return;
    if (document.hidden) {
      expireLivePickerRows();
      stopSync();
    } else {
      startSync();
      const state = postState(true);
      // A tab can open hidden with a recent cache entry but no live scan.
      // Resume every provider, including verified warm boots waiting to refresh.
      if (!state?.generating && (!initialCapabilityScanComplete || !lastCapabilityScan)) discoverCapabilities(false);
    }
  });

  // The actual in-page sidebar anchor for a conversation, matched by href or by
  // pathname (our conversation id). Clicking it rides the host's own SPA router.
  function findConversationAnchor(conversationId, href) {
    const config = provider();
    const anchors = config.conversationSelectors.flatMap((selector) => Array.from(document.querySelectorAll(selector)));
    return anchors.find((anchor) => {
      const anchorHref = absoluteHref(anchor.getAttribute("href"));
      if (!anchorHref) return false;
      if (href && anchorHref === href) return true;
      try {
        return normalizeId(anchorHref, -1) === conversationId;
      } catch {
        return false;
      }
    });
  }

  // A plain, unmodified left click is what SPA routers (Next.js / React Router /
  // Angular) intercept for client-side navigation. Driving navigation this way
  // keeps the page — and therefore our overlay iframe — mounted, so switching
  // chats no longer triggers a full reload (which caused the flicker / the Docs
  // overlay vanishing for a split second).
  function spaClick(el) {
    const opts = { bubbles: true, cancelable: true, view: window, button: 0 };
    el.dispatchEvent(new MouseEvent("mousedown", opts));
    el.dispatchEvent(new MouseEvent("mouseup", opts));
    el.dispatchEvent(new MouseEvent("click", opts));
  }

  // After a client-side navigation the host swaps content asynchronously; push a
  // few syncs so the skin's transcript catches up without us reloading anything.
  function pushSyncs(extra = []) {
    const delays = [80, 200, 450, 900, 1500, 2500, 4000, ...extra];
    delays.forEach((delay) => window.setTimeout(postState, delay));
  }

  // The host keeps our overlay mounted but virtualizes chat turns — only the most
  // recent batch lives in the DOM until its scroll container is scrolled up. Walk
  // that container to force older messages to load before we scrape the thread.
  function threadScrollSelectors() {
    const host = location.hostname;
    if (host.includes("chatgpt") || host.includes("openai")) {
      return [
        "main [class*='overflow-y-auto']",
        "[data-testid='conversation-turns']",
        "main .flex.flex-col",
        "main"
      ];
    }
    if (host.includes("claude")) {
      return [
        "[data-testid='messages-container']",
        "[data-testid='conversation-container']",
        "main .overflow-y-auto",
        "main"
      ];
    }
    if (host.includes("gemini")) {
      return [
        "infinite-scroller",
        "message-list",
        "chat-window",
        "main"
      ];
    }
    if (host.includes("grok")) {
      return [
        '[data-testid*="conversation" i]',
        "main [class*='overflow-y-auto']",
        "main"
      ];
    }
    if (host.includes("deepseek")) {
      return [
        '[data-testid*="conversation" i]',
        "main [class*='overflow-y-auto']",
        "main [class*='scroll']",
        "main"
      ];
    }
    if (host.includes("copilot") || host.includes("perplexity") || host.includes("meta.ai")
      || host.includes("character") || host.includes("poe") || host === "pi.ai" || host === "hey.pi.ai"
      || host.includes("mistral") || host.includes("qwen") || host.includes("kimi")) {
      return [
        '[data-testid*="conversation" i]',
        '[data-testid*="messages" i]',
        'main [class*="overflow-y-auto"]',
        'main [class*="scroll"]',
        "main"
      ];
    }
    return ["main"];
  }

  function isScrollable(el) {
    if (!el || el.nodeType !== 1) return false;
    try {
      const style = getComputedStyle(el);
      if (!/(auto|scroll|overlay)/.test(style.overflowY)) return false;
      return el.scrollHeight > el.clientHeight + 8;
    } catch {
      return false;
    }
  }

  function fireScroll(el) {
    if (!el) return;
    try {
      el.dispatchEvent(new Event("scroll", { bubbles: true }));
    } catch {
      /* ignore */
    }
  }

  // Walk up from the first scraped turn to find the outermost scrollable ancestor.
  // This is more reliable than guessing selectors — especially while our overlay
  // has overflow:hidden on html/body.
  function scrollParentFromMessages() {
    const nodes = messageNodes();
    if (!nodes.length) return null;
    let el = nodes[0].parentElement;
    let outermost = null;
    while (el && el !== document.documentElement) {
      if (isScrollable(el)) outermost = el;
      el = el.parentElement;
    }
    return outermost;
  }

  function findThreadScroller() {
    const fromMessages = scrollParentFromMessages();
    if (fromMessages) return fromMessages;

    const nodes = messageNodes();
    if (nodes.length) {
      const scores = new Map();
      nodes.forEach((node) => {
        let el = node.parentElement;
        while (el && el !== document.body) {
          if (isScrollable(el)) scores.set(el, (scores.get(el) || 0) + 1);
          el = el.parentElement;
        }
      });
      let best = null;
      let bestScore = 0;
      scores.forEach((count, el) => {
        const score = count * 1000 + el.scrollHeight;
        if (score > bestScore) {
          bestScore = score;
          best = el;
        }
      });
      if (best) return best;
    }

    const seen = new Set();
    for (const selector of threadScrollSelectors()) {
      let elements = [];
      try {
        elements = Array.from(document.querySelectorAll(selector));
      } catch {
        elements = [];
      }
      for (const el of elements) {
        if (!el || seen.has(el)) continue;
        seen.add(el);
        if (isScrollable(el)) return el;
      }
    }

    return document.scrollingElement || document.documentElement;
  }

  function nudgeScrollerUp(scroller) {
    if (!scroller) return false;
    const before = scroller.scrollTop;
    const step = Math.max(120, Math.floor(scroller.clientHeight * 0.82));
    scroller.scrollBy(0, -step);
    fireScroll(scroller);
    if (scroller.scrollTop >= before - 2) {
      scroller.scrollTop = 0;
      fireScroll(scroller);
    }
    const nodes = messageNodes();
    if (nodes[0]) {
      try {
        nodes[0].scrollIntoView({ block: "start", inline: "nearest" });
        fireScroll(scroller);
      } catch {
        /* ignore */
      }
    }
    return scroller.scrollTop <= 2;
  }

  function firstMessageKey() {
    const nodes = messageNodes();
    if (!nodes.length) return "";
    return messageBodyText(nodes[0], detectAuthor(nodes[0], 0)).slice(0, 64);
  }

  function resetHistoryState() {
    historyHasMore = true;
    historyLoading = false;
  }

  // Pull one older batch from the host thread — only called when the user hits the
  // top of the Shiki doc and scrolls up for more (not on conversation open).
  function loadOlderBatch(done) {
    if (historyLoading) {
      done?.({ loaded: false });
      return;
    }
    if (!historyHasMore) {
      done?.({ loaded: false });
      return;
    }

    historyLoading = true;
    postState();

    const scroller = findThreadScroller();
    const beforeCount = messageNodes().length;
    const beforeHead = firstMessageKey();
    let settled = false;

    const finish = (loaded) => {
      if (settled) return;
      settled = true;
      historyLoading = false;
      if (!loaded) historyHasMore = false;
      postState();
      done?.({ loaded });
    };

    if (!scroller) {
      finish(false);
      return;
    }

    let nudges = 0;
    const maxNudges = 10;
    const pinTimer = window.setInterval(() => nudgeScrollerUp(scroller), 90);

    function check() {
      const afterCount = messageNodes().length;
      const afterHead = firstMessageKey();
      const loaded = afterCount > beforeCount || (!!afterHead && afterHead !== beforeHead);
      if (loaded || nudges >= maxNudges) {
        window.clearInterval(pinTimer);
        finish(loaded);
        return;
      }
      nudges += 1;
      nudgeScrollerUp(scroller);
      window.setTimeout(check, 320);
    }

    window.setTimeout(check, 380);
  }

  // Conversation anchors currently in the host sidebar DOM.
  function sidebarAnchors() {
    const config = provider();
    const anchors = config.conversationSelectors.flatMap((selector) => {
      try {
        return Array.from(document.querySelectorAll(selector));
      } catch {
        return [];
      }
    });
    return anchors.filter((anchor) => isConversationHref(anchor.getAttribute("href"), config));
  }

  // The host's own scrollable sidebar container (innermost scrollable ancestor of
  // the conversation links). Scrolling it down makes the host lazy-load more chats.
  function findSidebarScroller() {
    const anchors = sidebarAnchors();
    if (!anchors.length) return null;
    let el = anchors[0].parentElement;
    while (el && el !== document.documentElement) {
      if (isScrollable(el)) return el;
      el = el.parentElement;
    }
    return null;
  }

  // Pull the next batch of chats into the host sidebar — only called when the user
  // scrolls to the bottom of the Shiki conversation list and wants more.
  function loadMoreConversations(done) {
    if (conversationsLoading || !conversationsHasMore) {
      done?.({ loaded: false });
      return;
    }

    conversationsLoading = true;
    postState();

    const scroller = findSidebarScroller();
    const before = extractConversations().length;
    let settled = false;

    const finish = (loaded) => {
      if (settled) return;
      settled = true;
      conversationsLoading = false;
      if (!loaded) conversationsHasMore = false;
      postState();
      done?.({ loaded });
    };

    if (!scroller) {
      finish(false);
      return;
    }

    let nudges = 0;
    const maxNudges = 8;
    const nudge = () => {
      scroller.scrollTop = scroller.scrollHeight;
      fireScroll(scroller);
    };
    nudge();

    function check() {
      const after = extractConversations().length;
      if (after > before) {
        finish(true);
        return;
      }
      if (nudges >= maxNudges) {
        finish(false);
        return;
      }
      nudges += 1;
      nudge();
      window.setTimeout(check, 280);
    }

    window.setTimeout(check, 320);
  }

  function beginConversationLoad(initialMount = false) {
    resetHistoryState();
    // Initial mount already has a snapshot, a live observer and a scan.
    if (!initialMount) pushSyncs();
  }

  let navigationRevision = 0;
  function switchConversation(conversationId) {
    const revision = ++navigationRevision;
    resetHistoryState();
    const match = extractConversations().find((conversation) => conversation.id === conversationId);
    if (!match?.href) return;

    if (match.href === location.href) {
      beginConversationLoad();
      return;
    }

    const anchor = findConversationAnchor(conversationId, match.href);
    if (anchor) {
      const before = location.href;
      spaClick(anchor);
      beginConversationLoad();
      // Safety net: if the SPA didn't honor the synthetic click, fall back to a
      // real navigation so clicking a chat never silently does nothing.
      window.setTimeout(() => {
        if (navigationRevision === revision && location.href === before && normalizeId(location.href, -1) !== conversationId && location.href !== match.href) {
          location.assign(match.href);
        }
      }, 900);
      return;
    }

    // No in-page link to ride the SPA router with → fall back to a hard
    // navigation (this still works, it just reloads the page).
    location.assign(match.href);
  }

  // Host-specific controls that start a fresh conversation. Clicking these keeps
  // us on the SPA (no reload); order is most-specific → most-generic.
  function newChatSelectors() {
    const host = location.hostname;
    if (host.includes("chatgpt") || host.includes("openai")) {
      return [
        'a[data-testid="create-new-chat-button"]',
        'button[data-testid="create-new-chat-button"]',
        'nav a[aria-label="New chat"]',
        'a[aria-label="New chat"]',
        'button[aria-label="New chat"]'
      ];
    }
    if (host.includes("claude")) {
      return [
        'a[href="/new"]',
        'a[aria-label*="new chat" i]',
        'button[aria-label*="new chat" i]',
        'button[aria-label*="start new" i]'
      ];
    }
    if (host.includes("gemini")) {
      return [
        '[data-test-id="new-chat-button"]',
        'button[aria-label*="new chat" i]',
        'a[aria-label*="new chat" i]',
        'button[aria-label*="new conversation" i]'
      ];
    }
    if (host.includes("grok")) {
      return [
        'a[href="/"][aria-label*="new" i]',
        'button[aria-label*="new chat" i]',
        'a[aria-label*="new chat" i]',
        'button[data-testid*="new-chat" i]'
      ];
    }
    if (host.includes("deepseek")) {
      return [
        'a[href="/"][aria-label*="new" i]',
        'button[aria-label*="new chat" i]',
        'a[aria-label*="new chat" i]',
        'button[data-testid*="new-chat" i]'
      ];
    }
    if (host.includes("copilot") || host.includes("perplexity") || host.includes("meta.ai")
      || host.includes("character") || host.includes("poe") || host === "pi.ai" || host === "hey.pi.ai"
      || host.includes("mistral") || host.includes("qwen") || host.includes("kimi")) {
      return [
        'a[aria-label*="new chat" i]',
        'button[aria-label*="new chat" i]',
        'a[aria-label*="new conversation" i]',
        'button[aria-label*="new conversation" i]',
        'button[data-testid*="new-chat" i]',
        'a[data-testid*="new-chat" i]'
      ];
    }
    return [];
  }

  function newChatUrl() {
    const host = location.hostname;
    if (host.includes("claude")) return "https://claude.ai/new";
    if (host.includes("gemini")) return "https://gemini.google.com/app";
    if (host.includes("grok")) return "https://grok.com/";
    if (host.includes("deepseek")) return "https://chat.deepseek.com/";
    if (host.includes("copilot")) return "https://copilot.microsoft.com/";
    if (host.includes("perplexity")) return "https://www.perplexity.ai/";
    if (host.includes("meta.ai")) return "https://www.meta.ai/";
    if (host.includes("character")) return "https://character.ai/";
    if (host.includes("poe")) return "https://poe.com/";
    if (host === "pi.ai" || host === "hey.pi.ai") return "https://pi.ai/talk";
    if (host.includes("mistral")) return "https://chat.mistral.ai/chat";
    if (host.includes("qwen")) return "https://chat.qwen.ai/";
    if (host.includes("kimi")) return "https://www.kimi.com/";
    return location.origin + "/";
  }

  function newChat() {
    const revision = ++navigationRevision;
    resetHistoryState();
    const control = newChatSelectors().map(safeQuery).find(Boolean);
    if (control) {
      const before = location.href;
      spaClick(control);
      pushSyncs();
      // Safety net: if clicking the host's control didn't start a new chat,
      // navigate to the provider's new-chat URL instead.
      window.setTimeout(() => {
        if (navigationRevision === revision && location.href === before) location.assign(newChatUrl());
      }, 900);
      return;
    }
    // No recognizable new-chat control on the page → navigate to the provider's
    // new-chat URL as a fallback.
    location.assign(newChatUrl());
  }

  // Normalise a label/option to comparable text: lowercase, keep only letters,
  // digits and dots. This collapses hyphen/space/dash variants ("GPT-5.4",
  // "GPT 5.4", "GPT‑5.4" with a non-breaking hyphen) to one form while keeping the
  // dot so "5.4" and "5.5" stay distinct.
  function normOption(value) {
    return String(value || "").toLowerCase().replace(/[^a-z0-9.]/g, "");
  }

  function menuOptions() {
    return menuSurfaceElements();
  }

  // Hover-open a trigger/submenu WITHOUT clicking. Hosts disagree on what opens a
  // menu: ChatGPT's Radix menu opens on pointerdown, Claude's Base UI submenus open
  // on MOUSE hover (mouseover/enter/move), Gemini's Material button opens on click.
  // So fire both the mouse- and pointer-hover families here, but deliberately do
  // NOT click — a click after a pointerdown-open toggles Claude's menu back closed.
  // Callers fall back to .click() only when hovering didn't open the menu.
  function hoverOpen(el) {
    if (!el) return;
    ["mouseover", "mouseenter", "mousemove"].forEach((t) =>
      el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window })));
    ["pointerover", "pointermove", "pointerenter", "pointerdown", "pointerup"].forEach((t) =>
      el.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse" })));
  }

  // Commit a selection on a leaf option: hover to focus it, then click to choose.
  function pressEl(el) {
    if (!el) return;
    hoverOpen(el);
    el.click();
  }

  // A menu row that opens a NESTED list of models rather than being a model itself.
  // Covers ChatGPT (the row is the *current* model name, e.g. "GPT-5.5 ❯", which
  // expands the full model list) and "More/Legacy/Other models" rows on other hosts.
  function modelSubmenuTrigger() {
    const current = extractModel(true)?.label;
    return menuOptions().find((el) => {
      const text = (el.textContent || el.getAttribute("aria-label") || "").trim();
      const nested = /^(?:menu|listbox)$/i.test(el.getAttribute("aria-haspopup") || "");
      return (nested && current && modelLabelsMatch(current, text))
        || ADAPTERS?.isCapabilitySubmenu("models", surfaceOptionText(text), nested);
    });
  }

  // Pick the option that best matches `labelText`. Prefer an exact label match,
  // then a row whose text STARTS WITH the label, then a loose substring — each pass
  // scans every option so a description line never beats the real model row, and
  // ties break to the shortest text so plain "GPT-5.5" wins over "GPT-5.5 Thinking".
  // Submenu triggers (aria-haspopup) are excluded so we never click the row that
  // merely *opens* the model list instead of a real model.
  function findMatchingOption(labelText, kind = "model", excluded = null) {
    let candidates = menuOptions()
      .filter((el) => !excluded?.has(el) && !/^(?:menu|listbox)$/i.test(el.getAttribute("aria-haspopup") || "")
        && nativeOptionEnabled(el));
    if (location.hostname.includes("kimi")) {
      // Both the main list and More models now use menuitemradio. Keep the
      // older role-less leaves, and never click a parent or its description.
      const legacy = kind === "effort" ? '.effort-popover .effort-option' : '.models-popover .model-item';
      candidates = candidates.filter((el) => /^(?:menuitemradio|option)$/i.test(el.getAttribute("role") || "")
        || el.matches?.(legacy));
      if (kind === "effort") {
        return candidates.find((el) => normOption(nativeOptionLabel(el)) === normOption(labelText)) || null;
      }
    }
    const scored = candidates
      .map((el) => {
        if (kind === "effort" && provider().name === "ChatGPT") {
          const wanted = ADAPTERS.chatGPTEffort(labelText);
          return { el, score: wanted && wanted === ADAPTERS.chatGPTEffort(nativeOptionLabel(el)) ? 400 : 0 };
        }
        if (kind === "effort" && provider().name === "Claude") {
          const wanted = ADAPTERS?.recognizeEfforts("Claude", [labelText])[0];
          const actual = ADAPTERS?.recognizeEfforts("Claude", [nativeOptionLabel(el)])[0];
          if (wanted && actual) return { el, score: wanted === actual ? 400 : 0 };
        }
        if (kind === "model" && ADAPTERS?.nativeModelLabel) {
          const native = ADAPTERS.nativeModelLabel(provider().name, nativeOptionLabel(el));
          if (native) return { el, score: ADAPTERS.modelIdentityMatches(labelText, native) ? 400 : 0 };
        }
        const text = cleanText(`${el.getAttribute("aria-label") || ""} ${el.textContent || ""}`);
        if (kind === "model" && !ADAPTERS?.recognizeModels(provider().name, [text]).some((name) => ADAPTERS.modelIdentityMatches(labelText, name))) return { el, score: 0 };
        const score = ADAPTERS?.modelOptionScore
          ? ADAPTERS.modelOptionScore(labelText, text)
          : (normOption(text).includes(normOption(labelText)) ? 1 : 0);
        return { el, score };
      })
      .filter((option) => option.score > 0)
      .sort((a, b) => b.score - a.score);
    return scored[0]?.el || null;
  }

  function clickMatchingOption(labelText, kind = "model") {
    const match = findMatchingOption(labelText, kind);
    if (!match) return false;
    pressEl(match);
    return true;
  }

  // A row can render first and receive a lock badge as the picker hydrates.
  // Recheck the same row and account immediately before a limited selection.
  async function confirmLimitedRow(label, row, deadline, excluded) {
    if (!detectedCapabilities?.models?.includes(label) || !samePickerScope(livePickerScope)) return false;
    await waitForDom(360);
    return Date.now() < deadline && samePickerScope(livePickerScope)
      && detectedCapabilities?.models?.includes(label) && findMatchingOption(label, "model", excluded) === row;
  }

  async function clickModelInScrolledMenu(label, deadline = Infinity, excluded = new Set()) {
    for (const container of menuScrollContainers()) {
      const original = container.scrollTop;
      container.scrollTop = 0;
      for (let page = 0; page <= 18 && Date.now() < deadline; page += 1) {
        await waitForDom(70);
        const match = findMatchingOption(label, "model", excluded);
        if (Date.now() < deadline && match && !excluded.has(match)) {
          if (ADAPTERS.liveOnlyModel(provider().name, label)
            && !await confirmLimitedRow(label, match, deadline, excluded)) break;
          pressEl(match);
          return true;
        }
        const end = Math.max(0, container.scrollHeight - container.clientHeight);
        if (container.scrollTop >= end - 2) break;
        container.scrollTop = Math.min(end, container.scrollTop + Math.max(120, Math.floor(container.clientHeight * 0.8)));
      }
      container.scrollTop = original;
    }
    return false;
  }

  // A clicked row can silently not take (transitional portal state — observed
  // on Vibe) or be plan-gated into an upsell instead of switching (Grok and
  // Perplexity free tiers). Poll the host's own state after the click:
  // resolves true when confirmed applied, false when confirmed not applied;
  // a readMatch of null (provider exposes nothing to compare) counts as
  // applied so unverifiable hosts keep the old trust-the-click behavior.
  function verifySwitchApplied(readMatch, delays = [900, 1900], allowUnverified = true) {
    // Sample prompt host updates first while keeping every slow-host deadline.
    if (delays[0] > 90) delays = [24, 90, ...delays];
    return new Promise((resolve) => {
      let last = null;
      const step = (index) => {
        if (index >= delays.length) {
          resolve(last === true || (allowUnverified && last === null));
          return;
        }
        window.setTimeout(() => {
          last = readMatch();
          if (last === true) {
            resolve(true);
            return;
          }
          step(index + 1);
        }, index === 0 ? delays[0] : delays[index] - delays[index - 1]);
      };
      step(0);
    });
  }

  // Strip the effort words Gemini fuses into its pill ("Flash Extended") so a
  // combined label still verifies against the plain model row that was picked.
  function modelLabelForVerification(value) {
    return String(value || "").replace(/\s*\b(?:Extended|Thinking|Deep\s+Think)\b.*$/i, "").trim() || String(value || "");
  }

  function modelLabelsMatch(wanted, actual) {
    if (!actual) return null;
    if (ADAPTERS?.modelIdentityMatches) {
      if (ADAPTERS.modelIdentityMatches(wanted, actual)) return true;
      // Gemini alone combines a model name with its thinking selection.
      return provider().name === "Gemini" && ADAPTERS.modelIdentityMatches(wanted, modelLabelForVerification(actual));
    }
    return normOption(wanted) === normOption(actual);
  }

  async function switchModel(label, retryBudget = 1) {
    if (!label) {
      postState();
      return;
    }
    if (modelSwitchInProgress) {
      notifySkin("selection-result", { control: "model", ok: false, reason: "scan-pending", label });
      return;
    }
    if (provider().name === "ChatGPT" && label === "GPT-6.3 Pro"
      && ADAPTERS.chatProPreset(detectedCapabilities)
      && extractModel(true)?.label === detectedCapabilities.effortModel) {
      return selectChatGPTSetting("Pro", undefined, true);
    }
    modelSwitchInProgress = true;
    notifySkin("selection-pending", { control: "model", label });
    const deadline = Date.now() + MODEL_SWITCH_TIMEOUT_MS;
    const hostLabel = ADAPTERS?.resolveModelAlias
      ? ADAPTERS.resolveModelAlias(provider().name, label)
      : label;
    const limited = ADAPTERS?.liveOnlyModel?.(provider().name, hostLabel);
    let applied = false;
    let reason = "scan-pending";
    // Waiting for a read-only scan can time out without cancelling its cleanup.
    // No selection work continues after this deadline, even if that scan settles
    // later or the provider keeps a loading popup mounted indefinitely.
    const waitForScan = async (scan) => {
      if (!scan) return true;
      const remaining = deadline - Date.now();
      if (remaining <= 0) return false;
      return Promise.race([Promise.resolve(scan).then(() => true), waitForDom(remaining).then(() => false)]);
    };
    try {
      if (!await waitForScan(capabilityScanPromise)) return;
      for (let pass = 0; pass <= retryBudget && Date.now() < deadline; pass += 1) {
        if (limited && (!samePickerScope(livePickerScope) || !detectedCapabilities?.models?.includes(hostLabel))) {
          reason = "option-not-found";
          break;
        }
        reason = "selector-not-found";
        let trigger = visibleModelTrigger();
        const triggerDeadline = Math.min(deadline, Date.now() + 2000);
        while (!trigger && Date.now() < triggerDeadline) {
          await waitForDom(80);
          trigger = visibleModelTrigger();
        }
        if (trigger) {
          reason = "option-not-found";
          concealNativeControls();
          let selected = false;
          try {
            let baseline = new Set(menuOptions());
            trigger.click();
            const subState = new Map();
            const attemptDeadline = Math.min(deadline - 300, Date.now() + 3600);
            let lastScrolledSurface = "";
            let lastOpenAttempt = Date.now();
            while (Date.now() < attemptDeadline) {
              await waitForDom(!limited && Date.now() - lastOpenAttempt < 80 ? 16 : 100);
              // Hydration can replace the native control after it was found.
              // Reacquire it instead of dispatching into the detached element.
              const liveTrigger = visibleModelTrigger();
              if (liveTrigger && liveTrigger !== trigger) {
                trigger = liveTrigger;
                baseline = new Set(menuOptions());
                trigger.click();
                lastOpenAttempt = Date.now();
                subState.clear();
              }
              const mounted = menuOptions();
              baseline = new Set(Array.from(baseline).filter((el) => mounted.includes(el)));
              const options = mounted.filter((el) => !baseline.has(el));
              if (!options.length) {
                // Do not toggle an explicitly open loading menu closed. Retry
                // activation only when no new surface has appeared and the
                // provider does not report the control as expanded.
                if (trigger.getAttribute("aria-expanded") !== "true" && Date.now() - lastOpenAttempt >= 700) {
                  hoverOpen(trigger);
                  if (trigger.getAttribute("aria-expanded") !== "true" && !menuOptions().some((el) => !baseline.has(el))) trigger.click();
                  lastOpenAttempt = Date.now();
                }
                continue;
              }
              const match = findMatchingOption(hostLabel, "model", baseline);
              if (match && options.includes(match)) {
                if (limited && !await confirmLimitedRow(hostLabel, match, attemptDeadline, baseline)) break;
                pressEl(match);
                selected = true;
                break;
              }
              const surface = options.map((el) => nativeOptionLabel(el)).join("\n");
              if (surface !== lastScrolledSurface && Date.now() < attemptDeadline - 150) {
                lastScrolledSurface = surface;
                selected = await clickModelInScrolledMenu(hostLabel, attemptDeadline, baseline);
                if (selected) break;
              }
              const sub = modelSubmenuTrigger();
              if (sub && options.includes(sub)) {
                const state = subState.get(sub);
                if (!state) {
                  hoverOpen(sub);
                  subState.set(sub, "hovered");
                } else if (state === "hovered") {
                  if (sub.getAttribute("aria-expanded") !== "true") sub.click();
                  subState.set(sub, "clicked");
                }
              }
            }
          } finally {
            await closeCapabilitySurface(trigger);
            revealNativeControls();
          }
          if (selected && Date.now() < deadline) {
            const remaining = deadline - Date.now();
            const delays = [Math.min(250, remaining), Math.min(700, remaining), Math.min(1500, remaining)];
            applied = await verifySwitchApplied(() => modelLabelsMatch(hostLabel, extractModel(true)?.label || ""), delays, false);
            if (applied) break;
            reason = "selection-rejected";
          }
        }
        // Refresh stale advertised choices before one bounded retry. This also
        // learns late rows and drops retired choices instead of asking users to
        // repeat the same failed click against the same cached list.
        lastCapabilityScan = 0;
        cacheStats.invalidations += 1;
        if (pass < retryBudget && Date.now() < deadline) {
          if (!await waitForScan(discoverCapabilities(true, true))) {
            reason = "scan-pending";
            break;
          }
        }
      }
    } catch {
      reason = "option-not-found";
    } finally {
      modelSwitchInProgress = false;
      notifySkin("selection-result", { control: "model", ok: applied, ...(applied ? {} : { reason }), label });
      postState();
      window.setTimeout(() => discoverCapabilities(true), 250);
    }
  }

  async function selectChatGPTSetting(label, desired, preset = false, requestId) {
    if (!chatControls || !nativeProbeAllowed()) return;
    const isToggle = ADAPTERS.PROVIDERS.ChatGPT.toggles.includes(label);
    const control = preset ? "model" : "effort";
    const selection = { control, label: preset ? "GPT-6.3 Pro" : label, requestId };
    if (modelSwitchInProgress) {
      notifySkin("selection-result", { ...selection, ok: false, reason: "scan-pending" });
      return;
    }
    const epoch = nativeInteractionEpoch;
    const href = location.href;
    const active = () => nativeProbeAllowed(epoch) && location.href === href && !document.hidden;
    modelSwitchInProgress = true;
    notifySkin("selection-pending", selection);
    let result = null;
    let masked = false;
    let model = "";
    try {
      if (capabilityScanPromise) await Promise.race([capabilityScanPromise, waitForDom(7500)]);
      if (!active() || capabilityScanPromise) return;
      model = extractModel(true)?.label || "";
      concealNativeControls();
      masked = true;
      result = await chatControls.select(label, desired, active);
      if (!active() || !result.ok) return;
      const snapshot = detectedCapabilities || baseCapabilities();
      detectedCapabilities = { ...snapshot, updatedAt: Date.now(), effortSelector: true,
        ...(isToggle ? {
          toggles: ADAPTERS.unique([...(snapshot.toggles || []), label]),
          toggleStates: { ...snapshot.toggleStates, [label]: result.on }
        } : { activeEffort: label }) };
    } catch {
      result = { ok: false };
    } finally {
      if (masked) revealNativeControls();
      modelSwitchInProgress = false;
      if (active()) {
        if (result?.missing && label === "Persistent mode") {
          notifySkin("native-feature-result", { feature: "persistent", ok: false, reason: "not-available", requestId });
        } else {
          const reason = !result ? "scan-pending" : result.locked ? "persistent-locked"
            : result.missing ? "option-not-found" : "setting-unconfirmed";
          notifySkin("selection-result", { ...selection, ok: !!result?.ok, ...(result?.ok ? { on: result.on } : { reason }) });
        }
        postState(true);
        // A verified change already has native readback. Reopening the model
        // and tools popovers on every click interrupts consecutive changes.
        if (!result?.ok || !detectedCapabilities?.scanned || model !== (extractModel(true)?.label || "")
          || (label === "Persistent mode" && !result.on && !detectedCapabilities.efforts?.length)) {
          window.setTimeout(() => discoverCapabilities(true), 200);
        }
      } else if (nativeProbeAllowed(epoch)) {
        notifySkin("selection-result", { ...selection, ok: false, reason: "cancelled" });
      }
    }
  }

  function switchEffort(label, toggle, retryBudget = 1, requestId) {
    if (!nativeProbeAllowed()) return;
    const effortEpoch = nativeInteractionEpoch;
    if (!label) {
      postState();
      return;
    }
    if (provider().name === "ChatGPT") {
      const name = toggle?.name || ADAPTERS.chatGPTEffort(label);
      if (!name || (toggle && (name !== label || typeof toggle.on !== "boolean" || !ADAPTERS.PROVIDERS.ChatGPT.toggles.includes(name)))) return;
      return selectChatGPTSetting(name, toggle?.on, false, requestId);
    }
    if (location.hostname.includes("deepseek")) {
      // DeepSeek's mode chips (Instant/Expert/Vision) and toggles (DeepThink/
      // Search) are inline styled spans, not menu options: click them by text.
      const wanted = normOption(label);
      const isToggleLabel = /deepthink|thinking|search/i.test(label);
      const findChip = () => Array.from(document.querySelectorAll('button, [role=button], [role=switch], span, div')).find((el) => {
        if (!isElementVisible(el) || el.children.length > 2) return false;
        const text = cleanText(el.getAttribute("aria-label") || el.textContent || "");
        if (!text || text.length > 24 || normOption(text) !== wanted) return false;
        return getComputedStyle(el).cursor === "pointer" || !!el.closest('[role="switch"], [role="button"], button');
      });
      const target = findChip();
      if (target && !isToggleLabel) {
        target.click();
        // A mode chip can ignore a click while hydrating or opening an upsell.
        // Require the checked native mode instead of treating the click as success.
        verifySwitchApplied(() => {
          const actual = extractEffort();
          return actual?.label ? normOption(actual.label) === wanted : null;
        }, [250, 700, 1500], false).then((applied) => {
          notifySkin("selection-result", { control: "effort", ok: applied, ...(applied ? {} : { reason: "selection-rejected" }), label });
          window.setTimeout(() => discoverCapabilities(true), 450);
          window.setTimeout(postState, 250);
        });
        return;
      }
      if (isToggleLabel) {
        const readChip = (chip) => chip ? nativeToggleState(chip) ?? chip.classList.contains("active") : null;
        const current = readChip(target);
        const desired = typeof toggle?.on === "boolean" ? toggle.on : !current;
        if (target && current !== desired) target.click();
        // The provider can replace a chip or ignore its click. Re-read the
        // matching control rather than inferring success from the other one.
        verifySwitchApplied(() => readChip(findChip()) === desired, [150, 500, 1200], false).then((applied) => {
          if (!nativeProbeAllowed(effortEpoch)) return;
          notifySkin("selection-result", {
            control: "effort", ok: applied, label, requestId,
            ...(!applied && { reason: "toggle-rejected", toggle: { name: label, on: readChip(findChip()) ?? current ?? !desired } })
          });
          discoverCapabilities(true);
          postState();
        });
        return;
      }
    }
    // Effort lives in or beside the model picker on current provider UIs.
    // ChatGPT exposes levels directly; Claude/Gemini commonly put them
    // behind an Effort/Thinking level submenu. Poll both shapes and never click a
    // fuzzy "thinking" control unless the user picked that exact toggle.
    const trigger = effortSelectors().map(safeQuery).find((el) => isElementVisible(el));
    if (!trigger) {
      notifySkin("selection-result", { control: "effort", ok: false, reason: "selector-not-found", label });
      postState();
      return;
    }
    concealNativeControls();
    nativeScanTrigger = trigger;
    trigger.click();

    let tries = 0;
    let clickedTrigger = true;
    const submenuState = new Map();
    const desiredToggle = toggle && typeof toggle === "object" ? toggle : null;

    const findToggle = () => {
      const target = normOption(label);
      const candidates = Array.from(document.querySelectorAll('[role="switch"], button[aria-checked], button[aria-pressed]'));
      return candidates.find((el) => {
        const row = el.closest('[role="menuitem"], [role="option"], [role="menuitemradio"]') || el;
        return normOption(`${row.getAttribute("aria-label") || ""} ${row.textContent || ""}`).includes(target)
          && isElementVisible(el) && isMenuSurfaceElement(el);
      }) || null;
    };

    const attempt = () => {
      if (!nativeProbeAllowed(effortEpoch)) return;
      tries += 1;
      if (tries > 16) {
        settleNativeControlInteraction(trigger);
        lastCapabilityScan = 0;
        cacheStats.invalidations += 1;
        notifySkin("selection-result", { control: "effort", ok: false, reason: "option-not-found", label });
        window.setTimeout(() => discoverCapabilities(true), 350);
        window.setTimeout(postState, 250);
        return;
      }

      if (!menuSurfaceElements().length) {
        if (tries === 1) {
          // Keep the original opening grace period before any second action.
          window.setTimeout(attempt, 200);
          return;
        }
        // Alternate activation styles: some pickers only open on a real click,
        // others (ChatGPT's Radix pill) only on pointer events.
        if (!clickedTrigger) trigger.click();
        else hoverOpen(trigger);
        clickedTrigger = !clickedTrigger;
        window.setTimeout(attempt, 160);
        return;
      }

      const toggleControl = desiredToggle ? findToggle() : null;
      if (toggleControl) {
        const current = toggleControl.getAttribute("aria-checked") === "true"
          || toggleControl.getAttribute("aria-pressed") === "true";
        if (current !== !!desiredToggle.on) toggleControl.click();
        settleNativeControlInteraction(trigger);
        notifySkin("selection-result", { control: "effort", ok: true, label });
        window.setTimeout(() => discoverCapabilities(true), 550);
        window.setTimeout(postState, 300);
        return;
      }

      // Gemini's "Standard" is not a row — it means re-picking the plain model.
      // The pill label fuses model+effort once Extended is active ("Flash
      // Extended"), so strip effort words or no menu row would ever match.
      const restoringGeminiStandard = location.hostname.includes("gemini") && normOption(label) === "standard";
      const optionLabel = restoringGeminiStandard
        ? (extractModel()?.label || label).replace(/\s*\b(?:Extended|Thinking|Deep\s+Think)\b.*$/i, "").trim() || label
        : label;
      if (!desiredToggle && clickMatchingOption(optionLabel, "effort")) {
        settleNativeControlInteraction(trigger);
        verifySwitchApplied(() => {
          const now = extractEffort();
          // Gemini removes the effort badge for Standard. Its plain model must
          // remain observable; a missing control is not evidence of a reset.
          if (restoringGeminiStandard && modelLabelsMatch(optionLabel, extractModel(true)?.label || "") !== true) return false;
          if (!now || !now.label) return restoringGeminiStandard ? true : null;
          const actual = ADAPTERS?.recognizeEfforts(provider().name, [now.label])[0] || now.label;
          const wanted = ADAPTERS?.recognizeEfforts(provider().name, [label])[0] || label;
          return normOption(actual) === normOption(wanted);
        }).then((applied) => {
          if (!nativeProbeAllowed(effortEpoch)) return;
          if (applied) {
            notifySkin("selection-result", { control: "effort", ok: true, label });
            window.setTimeout(() => discoverCapabilities(true), 250);
            postState();
            return;
          }
          if (retryBudget > 0) {
            switchEffort(label, toggle, retryBudget - 1);
            return;
          }
          lastCapabilityScan = 0;
          cacheStats.invalidations += 1;
          notifySkin("selection-result", { control: "effort", ok: false, reason: "option-not-found", label });
          window.setTimeout(() => discoverCapabilities(true), 350);
          window.setTimeout(postState, 300);
        });
        return;
      }

      const submenu = menuSurfaceElements().find((el) => {
        const text = cleanText(`${el.getAttribute("aria-label") || ""} ${el.textContent || ""}`);
        if (el.getAttribute("aria-haspopup") === "menu" && /^(?:thinking\s+)?effort/i.test(text)) return true;
        return /effort|thinking level|reasoning/i.test(text)
          && !/low|medium|high|standard|extended|deep think/i.test(text.replace(/thinking level/ig, ""));
      });
      if (submenu) {
        const state = submenuState.get(submenu);
        if (!state) {
          hoverOpen(submenu);
          submenuState.set(submenu, "hovered");
        } else if (state === "hovered" && submenu.getAttribute("aria-expanded") !== "true") {
          submenu.click();
          submenuState.set(submenu, "clicked");
        }
      }
      window.setTimeout(attempt, 170);
    };
    window.setTimeout(attempt, 20);
  }

  // Switch the host's product surface (ChatGPT Chat/Work, Claude Chat/Cowork):
  // click the segmented radio whose accessible text matches the requested
  // surface. Only checked-state radio/tab/pressed controls qualify, so sidebar
  // links to other products are never clicked.
  function switchSurface(label) {
    if (!label) return;
    const target = normOption(label);
    let control = null;
    if (location.hostname.includes("kimi")) {
      try {
        const candidates = Array.from(document.querySelectorAll('aside a, aside button, [role="navigation"] a, [role="navigation"] button'));
        control = candidates.find((el) => {
          if (!isElementVisible(el)) return false;
          const text = cleanText(`${el.getAttribute("aria-label") || ""} ${el.textContent || ""}`);
          if (target === "chat") return /new\s+chat/i.test(text) || /chat_enter_method=new_chat/i.test(el.getAttribute("href") || "");
          return normOption(text) === target || normOption(text) === `${target}beta`;
        }) || null;
      } catch {
        /* selector drift */
      }
      if (!control) {
        notifySkin("selection-result", { control: "surface", ok: false, reason: "selector-not-found", label });
        postState();
        return;
      }
      control.click();
      notifySkin("selection-result", { control: "surface", ok: true, label });
      lastCapabilityScan = 0;
      cacheStats.invalidations += 1;
      window.setTimeout(() => discoverCapabilities(true), 800);
      pushSyncs();
      return;
    }
    try {
      document.querySelectorAll('[role="radio"], [role="tab"], button[aria-pressed]').forEach((el) => {
        if (control || !isElementVisible(el)) return;
        const text = cleanText(`${el.getAttribute("aria-label") || ""} ${el.textContent || ""}`);
        if (!text || text.length > 40 || normOption(text) !== target) return;
        control = el;
      });
    } catch {
      /* selector drift */
    }
    if (!control) {
      notifySkin("selection-result", { control: "surface", ok: false, reason: "selector-not-found", label });
      postState();
      return;
    }
    const checked = control.getAttribute("aria-checked") === "true"
      || control.getAttribute("aria-pressed") === "true"
      || control.getAttribute("data-state") === "on"
      || control.getAttribute("aria-selected") === "true";
    if (!checked) control.click();
    notifySkin("selection-result", { control: "surface", ok: true, label });
    // A surface change swaps the whole product area: invalidate and rescan.
    lastCapabilityScan = 0;
    cacheStats.invalidations += 1;
    window.setTimeout(() => discoverCapabilities(true), 800);
    pushSyncs();
  }

  async function startVoice() {
    if (modelSwitchInProgress || nativePassthrough) return;
    let control = findVoiceControl();
    if (!control) {
      notifySkin("voice-result", { ok: false, reason: "voice-not-available" });
      discoverCapabilities(true);
      return;
    }
    const handoffEpoch = await prepareNativeHandoff();
    if (!enabled || nativePassthrough !== "pending" || handoffEpoch !== nativeInteractionEpoch) return;
    control = findVoiceControl();
    if (!control) {
      nativePassthrough = "";
      notifySkin("voice-result", { ok: false, reason: "voice-not-available" });
      return;
    }
    nativeReturnHref = location.href;
    voiceStartWasUnavailable = false;
    voiceLaunchControl = control;
    control.click();
    notifySkin("voice-result", { ok: true });
    // Provider voice/live UIs render on the host page, underneath Shiki's
    // full-screen iframe. Temporarily reveal the host without changing the saved
    // enabled preference; the toolbar popup or keyboard shortcut restores Shiki.
    suspendForProviderVoice();
  }

  window.addEventListener("message", (event) => {
    if (!frame || event.source !== frame.contentWindow || event.origin !== SKIN_ORIGIN) return;

    const message = event.data || {};
    if (message.source !== SKIN_SOURCE) return;
    // Ignore queued workspace actions after handing the page to native UI.
    if (nativePassthrough && message.type !== "toggle-docs-style") return;

    if (message.type === "ready") {
      onWorkspaceReady();
    }
    if (message.type === "private-title" && enabled && !frame.hidden) {
      globalThis.ShikiPage?.setTitle(message.title);
    }
    if (message.type === "switch-conversation") switchConversation(message.conversationId);
    if (message.type === "request-images") requestVisibleImages(message.ids);
    if (message.type === "load-older-history") loadOlderBatch();
    if (message.type === "load-more-conversations") loadMoreConversations();
    if (message.type === "new-chat") newChat();
    if (message.type === "send-reconciled" && uncertainSubmission?.confirmed
      && message.requestId === uncertainSubmission.requestId) uncertainSubmission = null;
    if (message.type === "check-receipt" && acceptedRequests.has(message.requestId)) {
      notifySkin("submit-result", { requestId: message.requestId, ok: true, reconciled: true });
    }
    if (message.type === "submit-prompt") {
      const reached = submitPrompt(message.text, message.images, message.requestId);
      if (!reached) notifySkin("submit-result", { requestId: message.requestId, ok: false, reason: "composer-not-found" });
    }
    if (message.type === "select-model") {
      switchModel(message.label || message.modelId);
    }
    if (message.type === "select-effort") {
      // Route the exact item the user picked (a reasoning level or the toggle) to
      // the host's reasoning control, best-effort.
      switchEffort(message.picked || message.label || message.effortLevel, message.toggle, 1, message.requestId);
    }
    if (message.type === "select-surface") switchSurface(message.label);
    if (message.type === "open-native-feature") openNativeFeature(message.feature);
    if (message.type === "discover-capabilities") discoverCapabilities(true);
    if (message.type === "start-voice") startVoice();
    if (message.type === "toggle-docs-style") {
      toggle();
    }
  });

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "SHIKI_TOGGLE") {
      toggle();
      sendResponse({ enabled });
    }

    if (message?.type === "SHIKI_SET_ENABLED") {
      setEnabled(Boolean(message.enabled));
      sendResponse({ enabled });
    }

    if (message?.type === "SHIKI_GET_STATE") {
      sendResponse({ enabled, page: stateFromPage(), diagnostics: shikiDiagnostics() });
    }

    if (message?.type === "SHIKI_SYNC") {
      const page = stateFromPage();
      postState(true, page);
      sendResponse({ enabled, page, diagnostics: shikiDiagnostics() });
    }

    if (message?.type === "SHIKI_REFRESH_CAPABILITIES") {
      if (!isSupportedRoute()) {
        sendResponse({ enabled, capabilities: null, diagnostics: shikiDiagnostics() });
        return undefined;
      }
      discoverCapabilities(true).then((capabilities) =>
        sendResponse({ enabled, capabilities, page: stateFromPage(), diagnostics: shikiDiagnostics() }));
      return true;
    }
  });

  // Development/diagnostic detail for the popup: cache behavior, route support,
  // and scan timing. In-memory only.
  function shikiDiagnostics() {
    return {
      routeSupported: isSupportedRoute(),
      routeFamily: routeFamily(),
      capabilityAgeMs: lastCapabilityScan ? Date.now() - lastCapabilityScan : null,
      capabilityTtlMs: CAPABILITY_REFRESH_MS,
      cache: { ...cacheStats }
    };
  }

  // Re-evaluate SPA navigations: apply the route allowlist and invalidate the
  // capability cache when the app area (route family) changes.
  let lastWatchedHref = location.href;
  let lastWatchedFamily = routeFamily();
  let historyTraversal = performance.getEntriesByType("navigation")[0]?.type === "back_forward";
  function checkRoute(event) {
    if (nativePassthrough && nativePassthrough !== "pending") showNativeReturnControl();
    if (location.href === lastWatchedHref) return;
    historyTraversal = event?.navigationType === "traverse" || event?.type === "popstate";
    navigationRevision += 1;
    lastWatchedHref = location.href;
    uncertainSubmission = null;
    const family = routeFamily();
    if (family !== lastWatchedFamily) {
      lastWatchedFamily = family;
      lastCapabilityScan = 0;
      earlyScanRetries = 0;
      routeHydrationStartedAt = Date.now();
      cacheStats.invalidations += 1;
    }
    const supported = isSupportedRoute();
    if (enabled && !nativePassthrough && supported && (frame?.hidden || !document.getElementById(FRAME_ID))) {
      ensureFrame();
      startSync();
      window.setTimeout(() => discoverCapabilities(false), 700);
    } else if (!supported && frame && !frame.hidden) {
      hideFrame();
      stopSync();
    }
  }
  window.setInterval(checkRoute, ROUTE_WATCH_MS);
  window.navigation?.addEventListener("currententrychange", checkRoute);
  window.addEventListener("popstate", checkRoute);

  let privacyShortcut = "N";
  window.addEventListener("keydown", (event) => {
    if (!event.isTrusted || event.repeat || event.isComposing || !enabled || !frameReady ||
        !frame || frame.hidden || nativePassthrough || !isSupportedRoute()) return;
    if (event.altKey && event.shiftKey && !event.metaKey && !event.ctrlKey &&
        event.code === "Key" + privacyShortcut) {
      event.preventDefault();
      event.stopImmediatePropagation();
      notifySkin("privacy-key");
    }
  }, true);

  chrome.storage.local.get({ shikiShortcut: "N", [STORAGE_KEY]: true, [PROFILE_KEY]: "", [PROFILE_NAME_KEY]: "", [RICH_KEY]: true, [IMAGE_CONTROL_KEY]: "composer" }, (result) => {
    enabled = Boolean(result[STORAGE_KEY]);
    privacyShortcut = result.shikiShortcut || "N";
    profileImage = result[PROFILE_KEY] || "";
    profileName = normalizeProfileName(result[PROFILE_NAME_KEY]);
    richFormatting = result[RICH_KEY] !== false;
    imageControl = result[IMAGE_CONTROL_KEY] === "insert" || result[IMAGE_CONTROL_KEY] === "toolbar"
      ? "insert"
      : "composer";
    // Mount the workspace immediately after the single prefs read — the
    // capability cache is loaded in parallel below and only affects labels,
    // never whether the frame appears.
    const handoff = enabled ? readNativeHandoff() : null;
    if (handoff) {
      nativeReturnHref = handoff.returnHref;
      suspendForNativeFeature(handoff.feature);
    } else if (enabled && isSupportedRoute()) {
      ensureFrame();
      startSync();
      // Document-level hydration (ChatGPT, Claude) can sweep the early frame.
      // The heartbeat only runs while the tab is visible, so background tabs
      // would otherwise stay swept until focus: a few one-shot checks let the
      // postState watchdog remount so the workspace is ready on switch-in.
      [900, 2500, 6000].forEach((delay) => window.setTimeout(() => {
        if (enabled && frame && !frame.isConnected) remountFrameIfDetached();
      }, delay));
    } else {
      globalThis.ShikiPage?.activate(false);
    }
  });

  // Stale-while-revalidate: render immediately from the session-scoped cache,
  // then verify against the live page shortly after. Snapshots from another
  // schema, release, or app area are used for first paint but re-scanned.
  readCapabilityCache((cached) => {
    const providerName = provider().name;
    const saved = cached[providerName];
    const sanitized = ADAPTERS?.sanitizeCapabilitySnapshot
      ? ADAPTERS.sanitizeCapabilitySnapshot(providerName, saved, EXTENSION_VERSION)
      : null;
    if (sanitized && !liveCapabilityScanStarted && !initialCapabilityScanComplete) {
      detectedCapabilities = { ...sanitized, toggleStates: {}, ...(providerName === "ChatGPT" && { toggles: [] }) };
      lastCapabilityScan = sanitized.routeFamily === routeFamily()
        ? Number(sanitized.updatedAt) || 0
        : 0; // different app area — usable for paint, but revalidate now
      if (!lastCapabilityScan) cacheStats.invalidations += 1;
      startupCacheCandidate = cachedStartupEligible(sanitized) ? sanitized : null;
      if (startupCacheCandidate) validateCachedStartup().then((valid) => {
        // The host is already hydrated but the route or model changed.
        // Start its real scan without waiting for the warm refresh timer.
        if (!valid && !startupCacheCandidate && !liveCapabilityScanStarted && enabled && isSupportedRoute()) {
          discoverCapabilities(false);
        }
      });
      postState();
    } else if (!sanitized && saved) {
      const all = { ...cached };
      delete all[providerName];
      writeCapabilityCache(all);
    }
    if (isSupportedRoute()) {
      window.setTimeout(() => {
        if (enabled && !liveCapabilityScanStarted) discoverCapabilities(false);
      }, sanitized && startupCacheCandidate ? 350 : 0);
    }
  });

  // The boot screen must release even when a provider never mounts controls.
  window.setTimeout(() => { refreshStartupState(); postState(); }, STARTUP_TIMEOUT_MS);

  // Reconcile enabled-state and profile picture across tabs and popup changes.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;

    if (changes.shikiShortcut) privacyShortcut = changes.shikiShortcut.newValue || "N";
    if (changes[STORAGE_KEY]) {
      const next = Boolean(changes[STORAGE_KEY].newValue);
      if (next !== enabled) setEnabled(next);
    }

    if (changes[PROFILE_KEY]) {
      profileImage = changes[PROFILE_KEY].newValue || "";
      postState();
    }

    if (changes[PROFILE_NAME_KEY]) profileName = normalizeProfileName(changes[PROFILE_NAME_KEY].newValue);
    if ((changes[PROFILE_KEY] || changes[PROFILE_NAME_KEY]) && nativePassthrough === "voice") {
      globalThis.ShikiMeetSkin?.updateProfile?.(meetProfile());
    }

    if (changes[RICH_KEY]) {
      richFormatting = changes[RICH_KEY].newValue !== false;
      postState();
    }

    if (changes[IMAGE_CONTROL_KEY]) {
      imageControl = changes[IMAGE_CONTROL_KEY].newValue === "insert" || changes[IMAGE_CONTROL_KEY].newValue === "toolbar"
        ? "insert"
        : "composer";
      postState();
    }
  });
})();
