(function () {
  const SOURCE = "shiki-docs-skin";
  const HOST_SOURCE = "shiki-host";
  const t = globalThis.ShikiI18n?.t || ((key) => key);

  const promptLine = document.querySelector(".prompt-line");
  const modelButton = document.querySelector('[data-action="select-model"]');
  const effortButton = document.querySelector('[data-action="select-effort"]');
  const surfaceButton = document.querySelector('[data-action="select-surface"]');
  const conversationTitleTargets = document.querySelectorAll("[data-conversation-title]");
  const conversationList = document.querySelector("[data-conversation-list]");
  const chatSearch = document.querySelector("[data-chat-search]");
  const documentContent = document.querySelector("[data-document-content]");
  const documentPage = document.querySelector(".document-page");
  const accountAvatar = document.querySelector("[data-account-avatar]");
  const composerAttachments = document.querySelector("[data-attachments]");
  const attachInput = document.querySelector("[data-attach-input]");
  const avatarInput = document.querySelector("[data-avatar-input]");
  const composerAttach = document.querySelector(".composer-attach");
  const voiceButton = document.querySelector('[data-action="start-voice"]');
  const insertMenuItem = document.querySelector("[data-menu-insert]");
  // "Thinking…" indicator shown between the transcript and composer while the
  // model is working. `optimisticThinkingUntil` keeps it up for a short window
  // right after the user sends, before the host's generating signal arrives;
  // `sawGeneratingSignal` records that the signal did arrive, so the indicator
  // can drop the moment it ends instead of waiting out the optimistic window.
  const thinkingEl = document.querySelector("[data-thinking]");
  let optimisticThinkingUntil = 0;
  let sawGeneratingSignal = false;

  // Photo limits: avatars are tiny (header circle); attached photos can be larger.
  const MAX_AVATAR_BYTES = 1024 * 1024; // 1 MB
  const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB per attached photo
  const MAX_ATTACHMENTS = 6;
  const MAX_ATTACHMENT_TOTAL_BYTES = 24 * 1024 * 1024;
  const PROFILE_STORAGE_KEY = "shikiProfileImage";
  const ENABLED_STORAGE_KEY = "shikiDocsSkinEnabled";
  const IMAGE_CONTROL_KEY = "shikiImageControl";
  const ADAPTERS = globalThis.ShikiProviderAdapters || null;
  const PROVIDER_CONFIG = ADAPTERS?.PROVIDERS || {};
  const PROVIDER_TIERS = Object.fromEntries(
    Object.entries(PROVIDER_CONFIG).map(([provider, config]) => [provider, config.tiers || ["Free"]])
  );
  if (!PROVIDER_TIERS.AI) PROVIDER_TIERS.AI = ["Free"];
  const TIERS_KEY = "shikiProviderTiers";
  const PLAN_MODE_KEY = "shikiProviderPlanModes";
  const CAPABILITIES_KEY = "shikiDetectedCapabilities";
  const EXTENSION_VERSION = typeof chrome !== "undefined" && chrome.runtime?.getManifest
    ? chrome.runtime.getManifest().version
    : "";
  // Pre-1.3 versions stored a single ChatGPT-Pro boolean; honoured once as a
  // migration default (true → ChatGPT: "Pro") until TIERS_KEY is written.
  const LEGACY_CHATGPT_PRO_KEY = "shikiChatgptPro";
  // Capability snapshots are session-scoped performance hints (see content.js);
  // preferences stay in storage.local.
  const capabilityStorage = (typeof chrome !== "undefined" && chrome.storage)
    ? (chrome.storage.session || chrome.storage.local)
    : null;

  // Photos staged in the composer; sent with (and cleared on) the next message.
  // Each entry: { id, name, type, dataUrl }.
  let pendingAttachments = [];
  let attachSeq = 0;

  // Conversation-list lazy loading: when the user scrolls to the bottom of the
  // sidebar we ask the host to load older chats (mirrors the thread-history loader).
  let conversationsLoading = false;
  let conversationsHasMore = true;
  let loadingMoreConversations = false;

  let conversations = [
    {
      id: "current",
      title: t("conversationName"),
      label: t("tabOne")
    }
  ];
  let activeConversationId = "current";
  let lastConversationRenderKey = "";
  let lastSelectedConversationKey = "";
  // Current text in the sidebar search box; chats are filtered against it.
  let searchQuery = "";
  // Pinned chats are a skin-only concept (the host pages don't expose pinning),
  // so we track the set of pinned conversation ids here and persist it.
  const PINNED_KEY = "shikiPinnedChats";
  let pinnedIds = new Set();
  // Custom chat names (aliases) and removed-from-list chats are likewise
  // skin-only and persisted. `editingId` holds the chat being renamed inline and
  // suspends list re-rendering so the input isn't destroyed mid-edit.
  const ALIAS_KEY = "shikiChatAliases";
  const HIDDEN_KEY = "shikiHiddenChats";
  let aliases = {};
  let hiddenIds = new Set();
  let editingId = "";
  // First chars of the most recent prompt we asked the host to send. If a later
  // host sync shows it actually landed in the transcript, we retract any "may not
  // have sent" warning — an authoritative safety net on top of content.js checks.
  let pendingSendNeedle = "";
  // Tracks the host's current rich-formatting mode. When it flips we rebuild the
  // transcript so messages switch between plain text and formatted blocks.
  let lastRichMode = null;
  let lastImageControl = null;
  // When the active thread changes we rebuild the transcript from scratch.
  let lastSyncedConversationId = "";
  // After opening a thread, land at the bottom (most recent turns). Older
  // history loads only when the user scrolls to the top and pulls for more.
  let scrollToBottomOnLoad = false;
  // Set when the user picks a chat until the host navigation catches up.
  let pendingSwitchId = "";
  let historyLoading = false;
  let historyHasMore = true;
  let loadingOlderRequest = false;
  const SCROLL_TOP_EPS = 16;
  // Origin of the embedding host frame, captured from the first validated
  // inbound message. Used to pin outbound postMessage targets (never "*").
  let hostOrigin = "";
  let appliedProfileImage = null;
  // Mirror of the transcript currently in the DOM, so host syncs can be
  // reconciled (diffed) instead of wiping and rebuilding the whole document.
  let renderedMessages = [];
  // Default to ChatGPT so the model/effort menus match the static HTML default
  // (GPT-5.6 Sol) before the first host sync arrives.
  let currentProvider = "ChatGPT";
  let openMenuEl = null;
  let toastTimer = 0;
  const titleRow = document.querySelector(".tabs-title-row");

  // Static provider data is now a fallback only. In Auto mode the host page's
  // discovered choices are authoritative, so rollouts and workspace policy are
  // reflected without requiring a new Shiki release.
  const PROVIDER_MODELS = Object.fromEntries(
    Object.entries(PROVIDER_CONFIG).map(([provider, config]) => [provider, config.models || []])
  );
  if (!PROVIDER_MODELS.AI) PROVIDER_MODELS.AI = [{ label: "Default", minTier: "Free", efforts: [] }];

  // Reasoning selection is skin-owned (the host's effort controls vary and aren't
  // reliably scrapeable). It resets to the model's default when the model changes,
  // and is routed to the host best-effort on selection.
  let currentEffortLabel = "";
  let toggleOn = false;
  // Selected subscription tier per provider (e.g. { ChatGPT: "Plus" }); anything
  // missing defaults to that provider's lowest tier. Loaded from TIERS_KEY.
  // `hasExplicitTiers` flips once a stored selection exists, so the legacy
  // ChatGPT-Pro boolean can never override a choice the user actually made.
  let providerTiers = {};
  let providerPlanModes = {};
  let detectedCapabilities = {};
  let hasExplicitTiers = false;
  let lastModelLabel = "";
  // Timestamp of the toggle-state snapshot last applied, so a fresh host scan
  // (e.g. native Extended flipped on the page) wins exactly once instead of
  // overriding the user's in-skin choice on every sync.
  let lastAppliedToggleStateAt = 0;
  const rejectedSelections = new Set();

  function normLabel(value) {
    return String(value || "").toLowerCase().replace(/\s+/g, "");
  }

  function modelsForProvider(prov) {
    return PROVIDER_MODELS[prov] || PROVIDER_MODELS.AI;
  }

  // ---- Subscription tiers -------------------------------------------------
  // Everything below is driven by PROVIDER_TIERS (the ladder) and the `minTier`
  // tags in PROVIDER_MODELS; no model or level is gated in code.

  function tiersForProvider(prov) {
    return PROVIDER_TIERS[prov] || PROVIDER_TIERS.AI;
  }

  // Map any stored/legacy value onto a real tier for the provider; unknown or
  // missing values fall back to the lowest (free) tier.
  function normalizeTier(prov, tier) {
    const tiers = tiersForProvider(prov);
    const n = normLabel(tier);
    return tiers.find((t) => normLabel(t) === n) || tiers[0];
  }

  function normalizePlanMode(prov, mode) {
    if (String(mode || "").toLowerCase() === "auto") return "Auto";
    const tiers = tiersForProvider(prov);
    const matched = tiers.find((tier) => normLabel(tier) === normLabel(mode));
    return matched || "Auto";
  }

  function currentPlanMode(prov = currentProvider) {
    return normalizePlanMode(prov, providerPlanModes[prov]);
  }

  function capabilitiesFor(prov = currentProvider) {
    const value = detectedCapabilities && detectedCapabilities[prov];
    return value && typeof value === "object" ? value : null;
  }

  function usingDetectedCapabilities(prov = currentProvider) {
    return currentPlanMode(prov) === "Auto" && capabilitiesFor(prov)?.scanned === true;
  }

  function currentTier(prov = currentProvider) {
    const mode = currentPlanMode(prov);
    if (mode !== "Auto") return normalizeTier(prov, mode);
    return normalizeTier(prov, providerTiers[prov]);
  }

  function tierRank(prov, tier) {
    return tiersForProvider(prov).indexOf(normalizeTier(prov, tier));
  }

  function tierAllows(prov, tier, minTier) {
    if (!minTier) return true;
    return tierRank(prov, tier) >= tierRank(prov, minTier);
  }

  function isModelAvailable(entry, tier = currentTier()) {
    return !!entry && tierAllows(currentProvider, tier, entry.minTier);
  }

  function modelsForTier(prov, tier) {
    return modelsForProvider(prov).filter((m) => tierAllows(prov, tier, m.minTier));
  }

  function fallbackTier(prov = currentProvider) {
    const tiers = tiersForProvider(prov);
    return currentPlanMode(prov) === "Auto" ? tiers[tiers.length - 1] : currentTier(prov);
  }

  function mergeOptions(active, detected, fallback, verified) {
    if (ADAPTERS?.mergeCapabilityOptions) {
      return ADAPTERS.mergeCapabilityOptions(active, detected, fallback, verified);
    }
    const values = verified ? [...(active || []), ...(detected || [])] : [...(active || []), ...(detected || []), ...(fallback || [])];
    return Array.from(new Set(values.filter(Boolean)));
  }

  function modelLabelsForMenu(prov = currentProvider) {
    const capabilities = capabilitiesFor(prov);
    if (usingDetectedCapabilities(prov)) {
      // No native control at all → only the model the host reports as active.
      if (!capabilities.nativeControl && !capabilities.modelSelector) {
        return [currentModelLabel()].filter(Boolean);
      }
      // A partial model scan merges the catalog. In Auto mode the account tier
      // is often hidden, so retain every known option as explicitly unverified;
      // manual plan mode remains tier-filtered.
      const fallback = (currentPlanMode(prov) === "Auto"
        ? modelsForProvider(prov)
        : modelsForTier(prov, currentTier(prov))).map((model) => model.label);
      return mergeOptions(
        [currentModelLabel()],
        capabilities.models || [],
        fallback,
        capabilities.modelsVerified === true
      );
    }
    return (currentPlanMode(prov) === "Auto" ? modelsForProvider(prov) : modelsForTier(prov, currentTier(prov)))
      .map((model) => model.label);
  }

  function selectionFailureKey(control, label, prov = currentProvider) {
    return `${prov}\n${control}\n${normLabel(label)}`;
  }

  function menuOptionSpecs(labels, kind, activeLabel = "") {
    const capabilities = capabilitiesFor();
    const control = kind === "models" ? "model" : "effort";
    return (labels || []).map((label) => {
      const failureKey = selectionFailureKey(control, label);
      const rejected = rejectedSelections.has(failureKey);
      if (currentPlanMode() !== "Auto" && !rejected) return label;
      const status = ADAPTERS?.liveOptionStatus
        ? ADAPTERS.liveOptionStatus(capabilities, kind, label, activeLabel)
        : (capabilities?.[`${kind}Verified`] === true ? "confirmed" : "unverified");
      // A fresh positive scan is stronger than an earlier transient selection
      // failure. Let provider hydration/menu recovery clear the flag during
      // the same session instead of requiring an extension reload.
      if (status === "confirmed") {
        if (rejected) rejectedSelections.delete(failureKey);
        return label;
      }
      // Missing scan evidence must never lock the picker: the host page is
      // authoritative and every selection verifies live on click. Annotate the
      // row instead of disabling it so an incomplete probe (hydration races,
      // changed menu markup) degrades to "try it" rather than a dead menu.
      return {
        label,
        status: rejected ? t("menuNotConfirmed") : t("menuUnverified"),
        title: rejected
          ? `${label} was not found in the ${currentProvider} menu on the last attempt. Selecting it retries against the live page.`
          : `${label} is known to Shiki but has not been confirmed in the current ${currentProvider} menu. Selecting it verifies against the live page.`
      };
    });
  }

  // Efforts are authored as strings (available whenever the model is) or
  // { label, minTier } for levels gated behind a higher tier.
  function effortMinTier(entry, effort) {
    return (typeof effort === "object" && effort && effort.minTier) || entry.minTier;
  }

  function effortLabelOf(effort) {
    return typeof effort === "string" ? effort : String((effort && effort.label) || "");
  }

  function effortsForTier(entry, tier = currentTier()) {
    if (!entry) return [];
    return (entry.efforts || [])
      .filter((effort) => tierAllows(currentProvider, tier, effortMinTier(entry, effort)))
      .map(effortLabelOf)
      .filter(Boolean);
  }

  // The tier to gate the ACTIVE model's reasoning levels against. The host page
  // is the source of truth for which model is running: if it reports one above
  // the selected plan we don't blank the reasoning control — the model's own
  // base levels stay usable (its tier counts as unlocked for it alone), while a
  // subtle warning flags the mismatch (see syncModelAvailability). Levels above
  // both tiers stay hidden.
  function effectiveTierFor(entry) {
    const selected = currentTier();
    if (!entry || isModelAvailable(entry, selected)) return selected;
    return normalizeTier(currentProvider, entry.minTier);
  }

  // ---- Model lookup -------------------------------------------------------

  // Strict lookup: null when the label doesn't correspond to a known model, so
  // callers can tell "matched a paid model" apart from "unknown label".
  function matchModelEntry(prov, label) {
    const list = modelsForProvider(prov);
    const n = normLabel(label);
    if (!n) return null;
    return list.find((m) => normLabel(m.label) === n)
      || list.find((m) => normLabel(m.label).includes(n) || n.includes(normLabel(m.label)))
      || null;
  }

  function findModelEntry(prov, label) {
    return matchModelEntry(prov, label)
      || (label ? { label: String(label), minTier: tiersForProvider(prov)[0], efforts: [] } : modelsForProvider(prov)[0]);
  }

  function currentModelLabel() {
    return (modelButton && modelButton.querySelector(".control-label")?.textContent) || "";
  }

  function currentModelEntry() {
    return findModelEntry(currentProvider, currentModelLabel());
  }

  // A model's effective reasoning levels under the current plan selection.
  function effortsFor(entry) {
    const capabilities = capabilitiesFor();
    if (usingDetectedCapabilities() && capabilities) {
      const fallback = effortsForTier(entry, fallbackTier());
      return mergeOptions([], capabilities.efforts || [], fallback, capabilities.effortsVerified === true);
    }
    return effortsForTier(entry, currentPlanMode() === "Auto" ? fallbackTier() : effectiveTierFor(entry));
  }

  function togglesFor(entry) {
    const capabilities = capabilitiesFor();
    const config = PROVIDER_CONFIG[currentProvider] || {};
    const fallback = [];
    if (entry?.toggle) fallback.push(entry.toggle);
    if (config.togglesAlwaysPresent) fallback.push(...(config.toggles || []));
    if (usingDetectedCapabilities() && capabilities) {
      if (currentPlanMode() === "Auto") fallback.push(...(config.toggles || []));
      return mergeOptions([], capabilities.toggles || [], fallback, capabilities.togglesVerified === true);
    }
    if (fallback.length) return Array.from(new Set(fallback));
    // Provider-level toggles appear in the fallback only when the provider
    // always renders them (DeepSeek's DeepThink/Search chips); detect-only
    // toggles (Grok's Search) stay hidden until a scan confirms them.
    return config.togglesAlwaysPresent ? (config.toggles || []).slice() : [];
  }

  // Operating modes (Grok Fast/Auto/Expert/Heavy, DeepSeek Instant/Expert/
  // Vision, Vibe Fast/Think/Research…). Modes are a separate concept from
  // reasoning levels but share the same secondary selector UI.
  function modesForMenu() {
    const capabilities = capabilitiesFor();
    const config = PROVIDER_CONFIG[currentProvider] || {};
    const fallback = (config.modes || [])
      .filter((mode) => tierAllows(currentProvider, fallbackTier(), typeof mode === "object" && mode ? mode.minTier : ""))
      .map((mode) => (typeof mode === "string" ? mode : String((mode && mode.label) || "")))
      .filter(Boolean);
    if (usingDetectedCapabilities() && capabilities) {
      return mergeOptions([], capabilities.modes || [], fallback, capabilities.modesVerified === true);
    }
    return fallback;
  }

  // Selectable levels for the secondary control: modes first, then reasoning.
  function selectableLevelsFor(entry) {
    const seen = new Set();
    return [...modesForMenu(), ...effortsFor(entry)].filter((label) => {
      const key = normLabel(label);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  // Menu items for the secondary control: modes + reasoning levels + toggles.
  function effortItemsFor(entry) {
    if (!entry) return [];
    const items = selectableLevelsFor(entry);
    items.push(...togglesFor(entry));
    return items;
  }

  function defaultEffortFor(entry) {
    const levels = selectableLevelsFor(entry);
    if (!levels.length) return "";
    const capabilities = capabilitiesFor();
    if (capabilities?.activeMode && levels.includes(capabilities.activeMode)) return capabilities.activeMode;
    if (entry.default && levels.includes(entry.default)) return entry.default;
    const config = PROVIDER_CONFIG[currentProvider] || {};
    if (config.defaultMode && levels.includes(config.defaultMode)) return config.defaultMode;
    return levels.includes("High") ? "High" : levels[0];
  }

  // The model's default on/off state for its `toggle` modifier (e.g. some models
  // ship with extended thinking on). False when the model has no toggle.
  function defaultToggleFor(entry) {
    return !!(entry && entry.toggle && entry.toggleDefault);
  }

  // Reflect current reasoning state onto the effort control, and disable it for
  // models that expose no reasoning options (e.g. Opus 3).
  function syncEffortControl() {
    if (!effortButton) return;
    const entry = currentModelEntry();
    const items = effortItemsFor(entry);
    const efforts = selectableLevelsFor(entry);
    const hasEfforts = efforts.length > 0;
    const toggles = togglesFor(entry);
    const toggleName = toggles[0] || "";
    const hasToggle = toggles.length > 0;
    const labelSpan = effortButton.querySelector(".control-label");

    if (!items.length) {
      effortButton.disabled = true;
      effortButton.setAttribute("aria-label", t("noReasoningOptions"));
      effortButton.removeAttribute("title");
      if (labelSpan) labelSpan.textContent = "";
      return;
    }
    effortButton.disabled = false;

    if (hasEfforts && !efforts.includes(currentEffortLabel)) {
      currentEffortLabel = defaultEffortFor(entry);
    }
    if (!hasEfforts) currentEffortLabel = "";

    const parts = [];
    if (hasEfforts && currentEffortLabel) parts.push(currentEffortLabel);
    if (hasToggle) parts.push(`${toggleName} ${toggleOn ? "on" : "off"}`);
    const desc = parts.join(" · ") || t("reasoning");

    if (labelSpan) {
      labelSpan.textContent = currentEffortLabel
        || (hasToggle ? `${toggleName} ${toggleOn ? "on" : "off"}` : "");
    }
    effortButton.setAttribute("aria-label", `Reasoning: ${desc}`);
    effortButton.title = `Reasoning: ${desc}`;
    effortButton.dataset.effortLevel = normLabel(currentEffortLabel);
  }

  // Show the product-surface switcher (ChatGPT Chat/Work, Claude Chat/Cowork)
  // only when the host page actually exposes a surface radio pair; label it
  // with the active surface reported by the scan.
  function syncSurfaceControl() {
    if (!surfaceButton) return;
    const capabilities = capabilitiesFor();
    const surfaces = capabilities?.surfaces || [];
    const show = surfaces.length > 1;
    surfaceButton.hidden = !show;
    if (!show) return;
    const active = capabilities.activeSurface || surfaces[0];
    const label = surfaceButton.querySelector(".control-label");
    if (label && label.textContent !== active) label.textContent = active;
    surfaceButton.title = `${currentProvider} surface: ${active}`;
    surfaceButton.setAttribute("aria-label", `Switch ${currentProvider} surface. Current: ${active}`);
  }

  // Reflect the selected model's plan availability onto the model control. The
  // host page is the source of truth, so a model above the selected tier is
  // still shown — we just surface a subtle amber flag + tooltip instead of
  // hiding it or blanking the controls.
  function syncModelAvailability() {
    if (!modelButton) return;
    const flag = modelButton.querySelector("[data-model-tier-flag]");
    const label = currentModelLabel();
    // Only a strict match can be "outside the plan"; unknown labels (e.g. a
    // brand-new host model we don't know yet) are never flagged.
    const matched = matchModelEntry(currentProvider, label);
    const outsideTier = currentPlanMode() !== "Auto" && !!(matched && !isModelAvailable(matched, currentTier()));
    const capabilities = capabilitiesFor();
    const pickerAvailable = !(usingDetectedCapabilities() && capabilities && !capabilities.modelSelector);
    const providerConfig = PROVIDER_CONFIG[currentProvider] || PROVIDER_CONFIG.AI || {};
    const selectorKind = capabilities?.selectorKind || providerConfig.selectorKind || "model";
    const selectorLabel = capabilities?.selectorLabel || providerConfig.selectorLabel || selectorKind;
    const selectorTitle = selectorLabel.charAt(0).toUpperCase() + selectorLabel.slice(1);

    modelButton.disabled = !pickerAvailable;
    modelButton.dataset.selectorKind = selectorKind;

    if (flag) flag.hidden = !outsideTier;
    const availability = ADAPTERS?.availabilityFor ? ADAPTERS.availabilityFor(capabilities) : "unknown";
    if (outsideTier) {
      const note = `${label} isn't included in the ${currentTier()} ${currentProvider} plan selected in the Shiki popup.`;
      modelButton.title = note;
      modelButton.setAttribute("aria-label", `Select ${selectorLabel}. ${note}`);
    } else if (!pickerAvailable) {
      // Only a completed scan that found no native control reaches this state;
      // an unknown plan alone never disables the selector.
      modelButton.title = `${currentProvider} does not show a ${selectorLabel} control on this page.`;
      modelButton.setAttribute("aria-label", `${selectorTitle} selector not shown by ${currentProvider} on this page.`);
    } else if (availability === "uncertain") {
      const note = `Native ${selectorLabel} control found; its options haven't been verified yet, so this menu may differ from the page.`;
      modelButton.title = note;
      modelButton.setAttribute("aria-label", `Select ${selectorLabel}. ${note}`);
    } else {
      const plan = capabilities?.plan?.label;
      modelButton.title = currentPlanMode() === "Auto" && plan ? `Detected plan: ${plan}` : "";
      modelButton.setAttribute("aria-label", plan ? `Select ${selectorLabel}. Detected plan: ${plan}.` : `Select ${selectorLabel}`);
    }
  }

  // Tier selection is skin-gated behind an explicit per-provider choice (Shiki
  // can't reliably read the host's plan), so changing it re-validates the current
  // reasoning level — a now-hidden level falls back to the model default — and
  // refreshes the out-of-tier warning on the model control.
  function applyTiers(next) {
    const normalized = {};
    Object.keys(PROVIDER_TIERS).forEach((prov) => {
      normalized[prov] = normalizeTier(prov, next && next[prov]);
    });
    const changed = Object.keys(normalized).some((prov) => normalized[prov] !== providerTiers[prov]);
    providerTiers = normalized;
    if (!changed) return;
    syncEffortControl();
    syncModelAvailability();
  }

  function applyPlanModes(next) {
    const normalized = {};
    Object.keys(PROVIDER_TIERS).forEach((prov) => {
      normalized[prov] = normalizePlanMode(prov, next && next[prov]);
    });
    providerPlanModes = normalized;
    syncEffortControl();
    syncModelAvailability();
  }

  function applyDetectedCapabilities(next) {
    const sanitized = {};
    if (next && typeof next === "object") {
      Object.entries(next).forEach(([provider, snapshot]) => {
        const accepted = ADAPTERS?.sanitizeCapabilitySnapshot
          ? ADAPTERS.sanitizeCapabilitySnapshot(provider, snapshot, EXTENSION_VERSION)
          : snapshot;
        if (accepted) sanitized[provider] = accepted;
      });
    }
    detectedCapabilities = sanitized;
    syncEffortControl();
    syncModelAvailability();
    syncSurfaceControl();
  }

  function loadTierPreference() {
    const applyStored = (stored, legacyPro) => {
      if (stored && typeof stored === "object") {
        hasExplicitTiers = true;
        applyTiers(stored);
        return;
      }
      // First run after updating from the single ChatGPT-Pro toggle: keep those
      // users' Pro reasoning levels unlocked until they pick tiers themselves.
      applyTiers(legacyPro ? { ChatGPT: "Pro" } : {});
    };
    try {
      if (typeof chrome !== "undefined" && chrome.storage?.local) {
        chrome.storage.local.get({ [TIERS_KEY]: null, [LEGACY_CHATGPT_PRO_KEY]: false, [PLAN_MODE_KEY]: {} }, (result) => {
          applyStored(result[TIERS_KEY], result[LEGACY_CHATGPT_PRO_KEY] === true);
          applyPlanModes(result[PLAN_MODE_KEY]);
        });
        capabilityStorage?.get({ [CAPABILITIES_KEY]: {} }, (result) => {
          applyDetectedCapabilities(result[CAPABILITIES_KEY]);
        });
        return;
      }
    } catch {
      /* fall through to localStorage */
    }
    try {
      applyStored(JSON.parse(localStorage.getItem(TIERS_KEY) || "null"), localStorage.getItem(LEGACY_CHATGPT_PRO_KEY) === "true");
      applyPlanModes(JSON.parse(localStorage.getItem(PLAN_MODE_KEY) || "{}"));
      applyDetectedCapabilities(JSON.parse(localStorage.getItem(CAPABILITIES_KEY) || "{}"));
    } catch {
      applyTiers({});
    }
  }

  function normalizeImageControl(mode) {
    return mode === "insert" || mode === "toolbar" ? "insert" : "composer";
  }

  function applyImageControl(mode) {
    const useInsert = normalizeImageControl(mode) === "insert";
    if (composerAttach) composerAttach.hidden = useInsert;
    if (insertMenuItem) {
      if (useInsert) {
        insertMenuItem.dataset.action = "attach-image";
        insertMenuItem.classList.add("is-active");
        insertMenuItem.setAttribute("role", "button");
        insertMenuItem.setAttribute("tabindex", "0");
        insertMenuItem.title = "Insert image";
      } else {
        delete insertMenuItem.dataset.action;
        insertMenuItem.classList.remove("is-active");
        insertMenuItem.removeAttribute("role");
        insertMenuItem.removeAttribute("tabindex");
        insertMenuItem.removeAttribute("title");
      }
    }
  }

  function loadImageControlPreference() {
    const apply = (mode) => {
      const normalized = normalizeImageControl(mode);
      applyImageControl(normalized);
      lastImageControl = normalized;
    };
    try {
      if (typeof chrome !== "undefined" && chrome.storage?.local) {
        chrome.storage.local.get({ [IMAGE_CONTROL_KEY]: "composer" }, (result) => {
          apply(result[IMAGE_CONTROL_KEY]);
        });
        return;
      }
    } catch {
      /* fall through to localStorage */
    }
    try {
      apply(localStorage.getItem(IMAGE_CONTROL_KEY));
    } catch {
      apply("composer");
    }
  }

  function applyProfileImage(url) {
    if (!accountAvatar) return;
    const value = typeof url === "string" ? url : "";
    // Only accept inline data-image URLs (matches CSP img-src 'self' data:) and
    // reject anything that could break out of the url("...") wrapper.
    const safe = /^data:image\//i.test(value) && !/["\n\r]/.test(value) ? value : "";
    if (safe === appliedProfileImage) return;
    appliedProfileImage = safe;
    if (safe) {
      accountAvatar.style.backgroundImage = `url("${safe}")`;
      accountAvatar.style.backgroundSize = "cover";
      accountAvatar.style.backgroundPosition = "center";
    } else {
      accountAvatar.style.backgroundImage = "";
    }
  }

  // Read an image File into a data: URL. Resolves to { dataUrl, name, type },
  // { error: "too-large" }, or null (not an image / unreadable).
  function readImageFile(file, maxBytes) {
    return new Promise((resolve) => {
      if (!file || !file.type || !file.type.startsWith("image/")) {
        resolve(null);
        return;
      }
      if (maxBytes && file.size > maxBytes) {
        resolve({ error: "too-large" });
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const url = String(reader.result || "");
        resolve(/^data:image\//i.test(url) ? {
          dataUrl: url,
          name: file.name || "image",
          type: file.type,
          bytes: url.length
        } : null);
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    });
  }

  // Only render image sources the extension CSP permits (data:/https:/blob:).
  function isRenderableImageSrc(src) {
    return /^(data:image\/|https:\/\/|blob:)/i.test(String(src || "").trim());
  }

  // Persist the avatar to extension storage so it survives reloads and other tabs
  // pick it up via storage.onChanged. Falls back silently when chrome isn't present.
  function persistProfileImage(dataUrl) {
    try {
      if (typeof chrome !== "undefined" && chrome.storage?.local) {
        chrome.storage.local.set({ [PROFILE_STORAGE_KEY]: dataUrl });
      }
    } catch {
      /* preview mode (no chrome) — applied in-memory for the session only */
    }
  }

  // Set the profile picture from a chosen file. Applied immediately for instant
  // feedback; persisted so the content script mirrors it on the next sync.
  async function handleAvatarFile(fileList) {
    const file = fileList && fileList[0];
    if (!file) return;
    const result = await readImageFile(file, MAX_AVATAR_BYTES);
    if (!result) {
      showToast("Couldn't read that image.");
      return;
    }
    if (result.error === "too-large") {
      showToast(t("imageTooLarge"));
      return;
    }
    persistProfileImage(result.dataUrl);
    applyProfileImage(result.dataUrl);
    showToast("Profile picture updated.");
  }

  // ---- Composer photo attachments -------------------------------------------
  function renderAttachments() {
    if (!composerAttachments) return;
    composerAttachments.textContent = "";
    if (!pendingAttachments.length) {
      composerAttachments.hidden = true;
      return;
    }
    composerAttachments.hidden = false;
    pendingAttachments.forEach((att) => {
      const chip = document.createElement("div");
      chip.className = "composer-chip";
      // dataUrl is base64 (no quotes/newlines) so the url("…") wrapper is safe.
      chip.style.backgroundImage = `url("${att.dataUrl}")`;
      chip.title = att.name;

      const remove = document.createElement("span");
      remove.className = "composer-chip-remove";
      remove.dataset.action = "remove-attachment";
      remove.dataset.attachmentId = att.id;
      remove.setAttribute("role", "button");
      remove.setAttribute("tabindex", "0");
      remove.setAttribute("aria-label", `Remove ${att.name}`);
      remove.textContent = "×";
      chip.appendChild(remove);
      composerAttachments.appendChild(chip);
    });
  }

  function pendingAttachmentBytes() {
    return pendingAttachments.reduce((sum, att) => sum + (att.bytes || 0), 0);
  }

  async function addAttachmentFiles(fileList) {
    const files = Array.from(fileList || []).filter((file) => file && file.type && file.type.startsWith("image/"));
    if (!files.length) return;
    let rejected = 0;
    let hitAggregateLimit = false;
    for (const file of files) {
      if (pendingAttachments.length >= MAX_ATTACHMENTS) {
        rejected += 1;
        hitAggregateLimit = true;
        continue;
      }
      const result = await readImageFile(file, MAX_IMAGE_BYTES);
      if (!result || result.error) {
        rejected += 1;
        continue;
      }
      if (pendingAttachmentBytes() + result.bytes > MAX_ATTACHMENT_TOTAL_BYTES) {
        rejected += 1;
        hitAggregateLimit = true;
        continue;
      }
      attachSeq += 1;
      pendingAttachments.push({
        id: `att-${attachSeq}`,
        name: result.name,
        type: result.type,
        dataUrl: result.dataUrl,
        bytes: result.bytes
      });
    }
    renderAttachments();
    if (hitAggregateLimit) showToast("Attachment limit reached (max 6 photos / 24 MB total).");
    else if (rejected) showToast("Some photos couldn't be added (max 8 MB each).");
    if (promptLine) promptLine.focus();
  }

  function removeAttachment(id) {
    pendingAttachments = pendingAttachments.filter((att) => att.id !== id);
    renderAttachments();
  }

  function clearAttachments() {
    pendingAttachments = [];
    renderAttachments();
  }

  function showToast(message) {
    let toast = document.querySelector(".skin-toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.className = "skin-toast";
      toast.setAttribute("role", "status");
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    // force reflow so the transition replays on repeat failures
    void toast.offsetWidth;
    toast.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), 4200);
  }

  function flash(element) {
    element.classList.remove("state-flash");
    void element.offsetWidth;
    element.classList.add("state-flash");
    setTimeout(() => element.classList.remove("state-flash"), 450);
  }

  function notifyHost(type, payload = {}) {
    if (!window.parent || window.parent === window) return;

    let targetOrigin = hostOrigin;
    if (!targetOrigin) {
      try {
        targetOrigin = new URL(document.referrer).origin;
      } catch {
        targetOrigin = "";
      }
    }

    // Never broadcast user data to "*"; drop until we know the host origin.
    if (!targetOrigin || targetOrigin === "null") return;
    window.parent.postMessage({ source: SOURCE, type, ...payload }, targetOrigin);
  }

  function updateSelector(button, label, dataKey, value) {
    if (!button) return;
    const target = button.querySelector(".control-label");
    if (target && target.textContent !== label) target.textContent = label;
    if (dataKey && button.dataset[dataKey] !== String(value)) button.dataset[dataKey] = value;
  }

  // Persist one skin-only collection (pins / aliases / hidden) to extension
  // storage, falling back to localStorage when the chrome API isn't available
  // (e.g. when previewing the skin outside the extension).
  function persist(key, value) {
    try {
      if (typeof chrome !== "undefined" && chrome.storage?.local) {
        chrome.storage.local.set({ [key]: value });
        return;
      }
    } catch {
      /* fall through to localStorage */
    }
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* persistence unavailable — state stays in-memory for the session */
    }
  }

  function loadStored() {
    const apply = (data) => {
      pinnedIds = new Set(Array.isArray(data[PINNED_KEY]) ? data[PINNED_KEY] : []);
      hiddenIds = new Set(Array.isArray(data[HIDDEN_KEY]) ? data[HIDDEN_KEY] : []);
      aliases = data[ALIAS_KEY] && typeof data[ALIAS_KEY] === "object" ? data[ALIAS_KEY] : {};
      renderConversations();
    };
    const defaults = { [PINNED_KEY]: [], [HIDDEN_KEY]: [], [ALIAS_KEY]: {} };
    try {
      if (typeof chrome !== "undefined" && chrome.storage?.local) {
        chrome.storage.local.get(defaults, (result) => apply(result || defaults));
        return;
      }
    } catch {
      /* fall through to localStorage */
    }
    const readLS = (key, fallback) => {
      try {
        const value = JSON.parse(localStorage.getItem(key));
        return value == null ? fallback : value;
      } catch {
        return fallback;
      }
    };
    apply({
      [PINNED_KEY]: readLS(PINNED_KEY, []),
      [HIDDEN_KEY]: readLS(HIDDEN_KEY, []),
      [ALIAS_KEY]: readLS(ALIAS_KEY, {})
    });
  }

  function togglePin(id) {
    if (!id) return;
    if (pinnedIds.has(id)) pinnedIds.delete(id);
    else pinnedIds.add(id);
    persist(PINNED_KEY, Array.from(pinnedIds));
    renderConversations();
  }

  // The label to show for a chat: a user-set alias wins over the host title.
  function displayLabel(conversation) {
    const id = conversation.id;
    return (id && aliases[id]) || conversation.label || conversation.title || "Conversation";
  }

  function setAlias(id, value) {
    if (!id) return;
    const name = String(value || "").trim();
    if (name) aliases[id] = name;
    else delete aliases[id]; // empty name clears the alias (revert to host title)
    persist(ALIAS_KEY, aliases);
  }

  // "Remove from list" hides a chat from the Shiki sidebar only — it does NOT
  // delete the conversation on the underlying provider, so it's non-destructive
  // and reversible (by clearing the stored hidden set).
  function removeConversation(id) {
    if (!id) return;
    hiddenIds.add(id);
    persist(HIDDEN_KEY, Array.from(hiddenIds));
    renderConversations();
  }

  // Inline rename: overlay a text field on top of the row. The overlay lives on
  // the (positioned) sidebar, not inside the row <button>, so we don't nest an
  // interactive field inside a button.
  function startRename(conversation, rowEl) {
    if (!conversationList || !rowEl) return;
    closeMenu();
    editingId = conversation.id;

    const input = document.createElement("input");
    input.type = "text";
    input.className = "tab-rename-input";
    input.value = displayLabel(conversation);
    input.setAttribute("aria-label", t("renameChat"));
    input.style.top = `${rowEl.offsetTop}px`;
    input.style.height = `${rowEl.offsetHeight}px`;

    let settled = false;
    const finish = (commit) => {
      if (settled) return;
      settled = true;
      const value = input.value;
      input.remove();
      editingId = "";
      if (commit) setAlias(conversation.id, value);
      renderConversations();
    };

    input.addEventListener("mousedown", (event) => event.stopPropagation());
    input.addEventListener("click", (event) => event.stopPropagation());
    input.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Enter") {
        event.preventDefault();
        finish(true);
      } else if (event.key === "Escape") {
        event.preventDefault();
        finish(false);
      }
    });
    input.addEventListener("blur", () => finish(true));

    conversationList.appendChild(input);
    input.focus();
    input.select();
  }

  function openRowMenu(rowEl, conversation) {
    closeMenu();
    if (!conversationList || !rowEl) return;

    const pinned = pinnedIds.has(conversation.id);
    const menu = document.createElement("div");
    menu.className = "skin-menu row-menu";
    menu.setAttribute("role", "menu");
    menu.style.top = `${rowEl.offsetTop + rowEl.offsetHeight - 6}px`;

    const addItem = (label, onSelect, danger) => {
      const option = document.createElement("button");
      option.type = "button";
      option.className = `skin-menu-item${danger ? " is-danger" : ""}`;
      option.setAttribute("role", "menuitem");
      option.textContent = label;
      option.addEventListener("click", (event) => {
        event.stopPropagation();
        closeMenu();
        onSelect();
      });
      menu.appendChild(option);
    };

    addItem(t("rename"), () => startRename(conversation, rowEl));
    addItem(pinned ? t("unpin") : t("pin"), () => togglePin(conversation.id));
    addItem("Remove from list", () => removeConversation(conversation.id), true);

    conversationList.appendChild(menu);
    openMenuEl = menu;
  }

  // Build one conversation row. Host-scraped ids/labels are inserted as
  // text/attributes only (never HTML), so there's no injection surface.
  function buildConversationRow(conversation, index) {
    const id = conversation.id || `conversation-${index + 1}`;
    const label = displayLabel(conversation) || `Tab ${index + 1}`;
    const active = id === activeConversationId;
    const pinned = pinnedIds.has(id);

    const button = document.createElement("button");
    button.className = `tab-row${active ? " is-active" : ""}${pinned ? " is-pinned" : ""}`;
    button.dataset.action = "switch-conversation";
    button.dataset.conversationId = id;
    button.setAttribute("aria-current", active ? "page" : "false");
    button.setAttribute("aria-label", `Switch to ${label}`);
    // Static, trusted markup only (no interpolated data).
    button.insertAdjacentHTML("afterbegin", '<svg class="icon tab-doc"><use href="#i-tab-doc"></use></svg>');

    const labelSpan = document.createElement("span");
    labelSpan.className = "tab-label";
    labelSpan.setAttribute("data-conversation-label", "");
    labelSpan.textContent = label;
    button.appendChild(labelSpan);

    // The pin toggle is a span (role=button) rather than a real <button> so it
    // can live inside the row button without nesting interactive form controls.
    const pin = document.createElement("span");
    pin.className = "tab-pin";
    pin.dataset.action = "toggle-pin";
    pin.dataset.conversationId = id;
    pin.setAttribute("role", "button");
    pin.setAttribute("tabindex", "0");
    pin.setAttribute("aria-pressed", String(pinned));
    pin.setAttribute("aria-label", pinned ? `Unpin ${label}` : `Pin ${label}`);
    pin.title = pinned ? t("unpin") : t("pin");
    pin.insertAdjacentHTML("beforeend", `<svg class="icon"><use href="#${pinned ? "i-star-filled" : "i-star"}"></use></svg>`);
    button.appendChild(pin);

    // Overflow menu (rename / pin / remove). Also a span (role=button) so it can
    // sit inside the row button.
    const actions = document.createElement("span");
    actions.className = "tab-actions";
    actions.dataset.action = "conversation-menu";
    actions.dataset.conversationId = id;
    actions.setAttribute("role", "button");
    actions.setAttribute("tabindex", "0");
    actions.setAttribute("aria-haspopup", "menu");
    actions.setAttribute("aria-label", `More options for ${label}`);
    actions.title = t("moreOptions");
    actions.insertAdjacentHTML("beforeend", '<svg class="icon"><use href="#i-dots"></use></svg>');
    button.appendChild(actions);

    return button;
  }

  function addGroupLabel(text) {
    const labelEl = document.createElement("div");
    labelEl.className = "conversation-group-label";
    labelEl.textContent = text;
    conversationList.appendChild(labelEl);
  }

  function renderConversations(nextConversations = conversations, activeId = activeConversationId) {
    if (!conversationList) return;
    // Don't rebuild the list while an inline rename is open, or we'd destroy the
    // input (and its caret/selection) mid-edit.
    if (editingId) return;
    // Likewise, the row overflow menu now lives inside the (scrolling) list, so a
    // background sync rebuild would wipe it mid-interaction. Hold off until it closes.
    if (openMenuEl && conversationList.contains(openMenuEl)) return;
    conversations = nextConversations.length ? nextConversations : conversations;
    activeConversationId = activeId || conversations[0]?.id || "current";

    const query = searchQuery.trim().toLowerCase();
    const visible = conversations.filter((conversation) => !hiddenIds.has(conversation.id));
    const matches = visible.filter((conversation) =>
      !query || displayLabel(conversation).toLowerCase().includes(query));
    const indexOf = (conversation) => conversations.indexOf(conversation);
    const renderKey = [activeConversationId, query, ...matches.map((conversation) => [
      conversation.id,
      conversation.href,
      displayLabel(conversation),
      pinnedIds.has(conversation.id) ? "1" : "0"
    ].join("\u0001"))].join("\u0002");
    if (renderKey === lastConversationRenderKey) return;

    const prevScroll = conversationList.scrollTop;
    conversationList.textContent = "";

    if (!matches.length) {
      const empty = document.createElement("div");
      empty.className = "conversation-empty";
      empty.textContent = query ? "No chats found" : "No conversations yet";
      conversationList.appendChild(empty);
      lastConversationRenderKey = renderKey;
      return;
    }

    const pinned = matches.filter((conversation) => pinnedIds.has(conversation.id));
    const regular = matches.filter((conversation) => !pinnedIds.has(conversation.id));

    // Only show section headers once there's something pinned; otherwise keep the
    // original clean, label-free list.
    if (pinned.length) {
      addGroupLabel(t("pinned"));
      pinned.forEach((conversation) => conversationList.appendChild(buildConversationRow(conversation, indexOf(conversation))));
      if (regular.length) addGroupLabel("Chats");
    }
    regular.forEach((conversation) => conversationList.appendChild(buildConversationRow(conversation, indexOf(conversation))));
    // Preserve the user's scroll position across background-sync rebuilds, so
    // scrolling down toward older chats isn't yanked back to the top every sync
    // and newly loaded chats stay reachable.
    conversationList.scrollTop = prevScroll;
    lastConversationRenderKey = renderKey;
  }

  function selectConversation(input, options = {}) {
    const fallback = conversations[0] || { id: "current", title: t("conversationName"), label: t("tabOne") };
    const next = typeof input === "string"
      ? conversations.find((conversation) => conversation.id === input) || fallback
      : { ...fallback, ...input };

    activeConversationId = next.id;
    const shownTitle = (next.id && aliases[next.id]) || next.title || next.label || t("conversationName");
    const selectionKey = `${next.id}\u0001${shownTitle}`;
    if (selectionKey !== lastSelectedConversationKey) {
      conversationTitleTargets.forEach((target) => {
        target.textContent = shownTitle;
      });
      document.title = `${shownTitle} - Docs Style`;
      if (documentPage) documentPage.dataset.conversationId = next.id;
      lastSelectedConversationKey = selectionKey;
    }

    renderConversations(conversations, next.id);

    if (!options.silent) {
      renderedMessages = [];
      if (documentContent) documentContent.textContent = "";
      pendingSendNeedle = "";
      scrollToBottomOnLoad = true;
      pendingSwitchId = next.id;
      notifyHost("switch-conversation", { conversationId: next.id, conversation: next });
    }

    return next;
  }

  function applyHostState(state = {}) {
    if (state.provider) currentProvider = state.provider;
    if (state.capabilities && typeof state.capabilities === "object") {
      const accepted = ADAPTERS?.sanitizeCapabilitySnapshot
        ? ADAPTERS.sanitizeCapabilitySnapshot(currentProvider, state.capabilities, EXTENSION_VERSION)
        : state.capabilities;
      if (accepted) detectedCapabilities = { ...detectedCapabilities, [currentProvider]: accepted };
      if (voiceButton) {
        const ready = accepted?.scanned === true;
        voiceButton.disabled = ready && !accepted?.voiceAvailable;
        voiceButton.hidden = ready && !accepted?.voiceAvailable;
        voiceButton.title = accepted?.voiceAvailable ? t("openProviderVoiceFor", [currentProvider]) : t("voiceUnavailable");
      }
    }

    if (Array.isArray(state.conversations)) {
      conversations = state.conversations.map((conversation, index) => ({
        id: conversation.id || conversation.href || `conversation-${index + 1}`,
        title: conversation.title || conversation.label || `Conversation ${index + 1}`,
        label: conversation.label || conversation.title || `Tab ${index + 1}`,
        href: conversation.href || ""
      }));
    }

    if (state.model) {
      const label = state.model.label || state.model.id || currentModelLabel() || "GPT-5.6 Sol";
      updateSelector(modelButton, label, "modelId", state.model.id || normLabel(label).replace(/[^a-z0-9.]+/g, "-"));
    }

    // When the active model changes, reset reasoning to that model's default.
    // Effort is skin-owned, so we don't let the crude host scrape override a user
    // choice on every sync.
    const modelLabelNow = currentModelLabel();
    if (modelLabelNow !== lastModelLabel) {
      const entry = findModelEntry(currentProvider, modelLabelNow);
      currentEffortLabel = defaultEffortFor(entry);
      toggleOn = defaultToggleFor(entry);
      lastModelLabel = modelLabelNow;
    }
    if (state.effort?.label) {
      const incoming = String(state.effort.label);
      const available = effortItemsFor(currentModelEntry()).find((item) => normLabel(item) === normLabel(incoming));
      if (available && !togglesFor(currentModelEntry()).includes(available)) currentEffortLabel = available;
    }
    // The host page is authoritative for feature-toggle state (e.g. Claude's
    // Extended reasoning switch): apply each fresh scan's reading once.
    const snapshot = capabilitiesFor();
    if (snapshot && snapshot.toggleStates && Number(snapshot.updatedAt) > lastAppliedToggleStateAt) {
      const toggleName = togglesFor(currentModelEntry())[0];
      if (toggleName && typeof snapshot.toggleStates[toggleName] === "boolean") {
        toggleOn = snapshot.toggleStates[toggleName];
        lastAppliedToggleStateAt = Number(snapshot.updatedAt);
      }
    }
    syncEffortControl();
    syncModelAvailability();
    syncSurfaceControl();

    if (typeof state.profileImage === "string") {
      applyProfileImage(state.profileImage);
    }

    // If the rich-formatting toggle flipped, drop the rendered cache so the next
    // render rebuilds every message in the new mode (plain <-> formatted blocks).
    const richNow = state.richFormatting !== false;
    if (lastRichMode !== null && richNow !== lastRichMode && documentContent) {
      renderedMessages = [];
      documentContent.textContent = "";
    }
    lastRichMode = richNow;
    if (documentContent) documentContent.classList.toggle("is-rich", richNow);

    const imageControlNow = normalizeImageControl(state.imageControl);
    if (lastImageControl !== imageControlNow) {
      applyImageControl(imageControlNow);
      lastImageControl = imageControlNow;
    }

    const incomingId = state.activeConversationId || state.conversation?.id || "";
    const hostCaughtUp = !pendingSwitchId || incomingId === pendingSwitchId;
    historyLoading = !!state.historyLoading;
    historyHasMore = state.historyHasMore !== false;
    if (!historyLoading) loadingOlderRequest = false;
    conversationsLoading = !!state.conversationsLoading;
    conversationsHasMore = state.conversationsHasMore !== false;
    if (!conversationsLoading) loadingMoreConversations = false;
    if (documentContent) {
      // Keep the top hint mounted during fetch so layout doesn't jump when loading starts.
      documentContent.classList.toggle("can-load-older", historyHasMore);
      documentContent.classList.toggle("history-loading", historyLoading && loadingOlderRequest);
    }

    if (incomingId && incomingId !== lastSyncedConversationId && hostCaughtUp) {
      renderedMessages = [];
      if (documentContent) documentContent.textContent = "";
      lastSyncedConversationId = incomingId;
      scrollToBottomOnLoad = true;
      pendingSwitchId = "";
    }

    if (Array.isArray(state.messages) && hostCaughtUp) {
      renderDocumentContent(state.messages);
      // If the host transcript now shows the prompt we just sent, retract any
      // stale "may not have sent" warning regardless of what the send probe said.
      if (pendingSendNeedle) {
        const landed = state.messages.some((msg) =>
          msg.author === "user"
          && (msg.text || "").replace(/\s+/g, " ").trim().toLowerCase().includes(pendingSendNeedle));
        if (landed) {
          pendingSendNeedle = "";
          const toast = document.querySelector(".skin-toast");
          if (toast) toast.classList.remove("is-visible");
        }
      }
    }

    if (hostCaughtUp) {
      selectConversation(state.conversation || state.activeConversationId || activeConversationId, { silent: true });
    } else {
      renderConversations(conversations, pendingSwitchId || state.activeConversationId || state.conversation?.id || activeConversationId);
    }

    reflectGenerating(!!state.generating);
  }

  // Only http(s)/mailto links are turned into anchors; anything else (javascript:,
  // data:, etc.) renders as plain text. Defense against malicious model output.
  function isSafeHref(href) {
    return /^(https?:|mailto:)/i.test(String(href || "").trim());
  }

  // Append inline runs (text with bold/italic/code/strike/link marks) as DOM.
  // Every visible character is added via textContent / text nodes, so reverse-
  // engineered host content can never inject markup. "\n" within a run becomes <br>.
  function appendInlineRuns(parent, runs) {
    let started = false;
    (runs || []).forEach((run) => {
      let text = String(run && run.text != null ? run.text : "");
      if (!started) text = text.replace(/^\n+/, "");
      if (!text) return;
      text.split("\n").forEach((piece, index) => {
        if (index > 0) {
          parent.appendChild(document.createElement("br"));
          started = true;
        }
        if (!piece) return;
        started = true;
        let el;
        if (run.code) {
          el = document.createElement("code");
          el.className = "doc-inline-code";
        } else if (run.href && isSafeHref(run.href)) {
          el = document.createElement("a");
          el.className = "doc-link";
          el.href = run.href;
          el.target = "_blank";
          el.rel = "noopener noreferrer";
        } else if (run.bold || run.italic || run.strike) {
          el = document.createElement("span");
        } else {
          parent.appendChild(document.createTextNode(piece));
          return;
        }
        el.textContent = piece;
        if (run.bold) el.style.fontWeight = "700";
        if (run.italic) el.style.fontStyle = "italic";
        if (run.strike) el.style.textDecoration = "line-through";
        parent.appendChild(el);
      });
    });
  }

  function buildDocList(block, role) {
    const list = document.createElement(block.ordered ? "ol" : "ul");
    list.className = `doc-list ${block.ordered ? "doc-list-ordered" : "doc-list-unordered"}`;
    (block.items || []).forEach((item) => {
      const li = document.createElement("li");
      li.dataset.author = role;
      appendInlineRuns(li, item.runs);
      (item.sublists || []).forEach((sub) => li.appendChild(buildDocList(sub, role)));
      list.appendChild(li);
    });
    return list;
  }

  function buildDocTable(block, role) {
    const table = document.createElement("table");
    table.className = "doc-table";
    if (block.header && block.header.length) {
      const thead = document.createElement("thead");
      const tr = document.createElement("tr");
      block.header.forEach((cell) => {
        const th = document.createElement("th");
        th.dataset.author = role;
        appendInlineRuns(th, cell);
        tr.appendChild(th);
      });
      thead.appendChild(tr);
      table.appendChild(thead);
    }
    const tbody = document.createElement("tbody");
    (block.rows || []).forEach((row) => {
      const tr = document.createElement("tr");
      (row || []).forEach((cell) => {
        const td = document.createElement("td");
        appendInlineRuns(td, cell);
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    return table;
  }

  // Render the block AST produced by content.js into the document wrapper.
  function renderBlocks(wrap, role, blocks) {
    (blocks || []).forEach((block) => {
      if (!block) return;
      if (block.type === "h") {
        const level = Math.min(Math.max(Number(block.level) || 2, 1), 6);
        const heading = document.createElement("h" + level);
        heading.className = "doc-h doc-h" + level;
        heading.dataset.author = role;
        appendInlineRuns(heading, block.runs);
        wrap.appendChild(heading);
      } else if (block.type === "list") {
        wrap.appendChild(buildDocList(block, role));
      } else if (block.type === "code") {
        const pre = document.createElement("pre");
        pre.className = "doc-code-block";
        if (block.lang) pre.dataset.lang = block.lang;
        const code = document.createElement("code");
        code.textContent = String(block.text == null ? "" : block.text);
        pre.appendChild(code);
        wrap.appendChild(pre);
      } else if (block.type === "quote") {
        const quote = document.createElement("blockquote");
        quote.className = "doc-quote";
        quote.dataset.author = role;
        renderBlocks(quote, role, block.blocks);
        wrap.appendChild(quote);
      } else if (block.type === "table") {
        const scroll = document.createElement("div");
        scroll.className = "doc-table-wrap";
        scroll.appendChild(buildDocTable(block, role));
        wrap.appendChild(scroll);
      } else if (block.type === "hr") {
        const hr = document.createElement("hr");
        hr.className = "doc-hr";
        wrap.appendChild(hr);
      } else if (block.type === "image") {
        if (isRenderableImageSrc(block.src)) {
          const img = document.createElement("img");
          img.className = "doc-image";
          img.src = block.src;
          img.alt = block.alt || "";
          img.loading = "lazy";
          wrap.appendChild(img);
        }
      } else {
        const p = document.createElement("p");
        p.dataset.author = role;
        appendInlineRuns(p, block.runs);
        wrap.appendChild(p);
      }
    });
  }

  // Lightweight fingerprint of a block AST so streaming formatting updates
  // (headings/lists/code appearing) trigger a re-render even when collapsed text
  // hasn't changed yet.
  function blocksFingerprint(blocks) {
    if (!blocks || !blocks.length) return "";
    let chars = 0;
    const walkRuns = (runs) => {
      (runs || []).forEach((run) => { chars += String(run.text || "").length; });
    };
    const walk = (list) => {
      (list || []).forEach((block) => {
        if (block.text) chars += block.text.length;
        if (block.src) chars += String(block.src).length;
        if (block.runs) walkRuns(block.runs);
        if (block.blocks) walk(block.blocks);
        if (block.items) {
          block.items.forEach((item) => {
            walkRuns(item.runs);
            (item.sublists || []).forEach((sub) => walk([{ type: "list", items: sub.items }]));
          });
        }
        if (block.header) block.header.forEach(walkRuns);
        if (block.rows) block.rows.forEach((row) => row.forEach(walkRuns));
      });
    };
    walk(blocks);
    return `${blocks.length}:${chars}`;
  }

  // Fill one message wrapper. With a block AST (formatted assistant turn) we
  // render rich blocks; otherwise blank lines split paragraphs and single
  // newlines become <br>. All text is inserted via text nodes either way, so
  // message content can never inject markup.
  // Append a message's attached photos (user uploads, or assistant images when
  // rich formatting is off). Rich assistant turns render images inline as blocks.
  function appendMessageImages(wrap, item) {
    const images = item && Array.isArray(item.images) ? item.images : null;
    if (!images || !images.length) return;
    const gallery = document.createElement("div");
    gallery.className = "msg-images";
    images.forEach((image) => {
      const src = image && typeof image === "object" ? image.src : image;
      if (!isRenderableImageSrc(src)) return;
      const img = document.createElement("img");
      img.src = src;
      img.alt = (image && image.alt) || "";
      img.loading = "lazy";
      gallery.appendChild(img);
    });
    if (gallery.childNodes.length) wrap.appendChild(gallery);
  }

  // ---- Markdown for user prompts --------------------------------------------
  // Assistant turns are reverse-engineered from the host's rendered HTML, but the
  // host shows the user's own message as verbatim text. So we parse that raw text
  // into the SAME block AST the assistant path uses, letting user prompts render
  // as a formatted document too. Output flows through renderBlocks (text nodes
  // only), so untrusted marks can never become live markup.

  // str[i] === "[" → { text, url, end } for a [label](url) link, else null.
  function mdMatchLink(str, i) {
    if (str[i] !== "[") return null;
    let depth = 0;
    let j = i;
    for (; j < str.length; j++) {
      const ch = str[j];
      if (ch === "\\") { j++; continue; }
      if (ch === "[") depth++;
      else if (ch === "]") { depth--; if (depth === 0) break; }
    }
    if (j >= str.length || str[j] !== "]" || str[j + 1] !== "(") return null;
    const text = str.slice(i + 1, j);
    let url = "";
    let paren = 1;
    let k = j + 2;
    for (; k < str.length; k++) {
      const ch = str[k];
      if (ch === "\\") { url += str[k + 1] || ""; k++; continue; }
      if (ch === "(") { paren++; url += ch; continue; }
      if (ch === ")") { paren--; if (paren === 0) break; url += ch; continue; }
      url += ch;
    }
    if (k >= str.length || str[k] !== ")") return null;
    url = url.trim().replace(/\s+"[^"]*"$/, "").replace(/\s+'[^']*'$/, "").trim();
    return { text, url, end: k + 1 };
  }

  // Next occurrence of `delim` that can close an emphasis span (no whitespace
  // immediately before it), honoring backslash escapes.
  function mdFindClosing(str, from, delim) {
    let k = from;
    while (k < str.length) {
      if (str[k] === "\\") { k += 2; continue; }
      if (str.startsWith(delim, k)) {
        const before = str[k - 1];
        if (before === " " || before === "\t" || before === undefined) { k++; continue; }
        return k;
      }
      k++;
    }
    return -1;
  }

  // Tokenise inline markdown (code, links, bold, italic, strike) into runs. Code
  // spans are literal; emphasis recurses so a bold span can hold an italic one.
  function inlineToRuns(str, marks) {
    marks = marks || {};
    const out = [];
    let buf = "";
    const flush = () => { if (buf) { out.push({ ...marks, text: buf }); buf = ""; } };
    let i = 0;
    const n = str.length;
    while (i < n) {
      const c = str[i];
      if (c === "\\" && i + 1 < n && /[\\`*_~[\]()#+\-.!>]/.test(str[i + 1])) {
        buf += str[i + 1]; i += 2; continue;
      }
      if (c === "`") {
        let ticks = 1;
        while (str[i + ticks] === "`") ticks++;
        const fence = "`".repeat(ticks);
        const end = str.indexOf(fence, i + ticks);
        if (end !== -1) {
          flush();
          out.push({ ...marks, code: true, text: str.slice(i + ticks, end).replace(/^ (.*) $/, "$1") });
          i = end + ticks; continue;
        }
      }
      if (c === "!" && str[i + 1] === "[") {
        const m = mdMatchLink(str, i + 1);
        if (m) { flush(); out.push({ ...marks, text: m.text || m.url }); i = m.end; continue; }
      }
      if (c === "[") {
        const m = mdMatchLink(str, i);
        if (m) {
          flush();
          const href = isSafeHref(m.url) ? m.url : null;
          out.push(...inlineToRuns(m.text, href ? { ...marks, href } : marks));
          i = m.end; continue;
        }
      }
      if ((c === "*" && str[i + 1] === "*") || (c === "_" && str[i + 1] === "_")) {
        const end = mdFindClosing(str, i + 2, c + c);
        if (end !== -1 && end > i + 2 && str[i + 2] !== " ") {
          flush();
          out.push(...inlineToRuns(str.slice(i + 2, end), { ...marks, bold: true }));
          i = end + 2; continue;
        }
      }
      if (c === "~" && str[i + 1] === "~") {
        const end = mdFindClosing(str, i + 2, "~~");
        if (end !== -1 && end > i + 2 && str[i + 2] !== " ") {
          flush();
          out.push(...inlineToRuns(str.slice(i + 2, end), { ...marks, strike: true }));
          i = end + 2; continue;
        }
      }
      if (c === "*" || c === "_") {
        const intraword = c === "_"
          && /[A-Za-z0-9]/.test(str[i - 1] || "")
          && /[A-Za-z0-9]/.test(str[i + 1] || "");
        if (!intraword && str[i + 1] !== " " && str[i + 1] !== c) {
          const end = mdFindClosing(str, i + 1, c);
          if (end !== -1 && end > i + 1) {
            flush();
            out.push(...inlineToRuns(str.slice(i + 1, end), { ...marks, italic: true }));
            i = end + 1; continue;
          }
        }
      }
      buf += c; i++;
    }
    flush();
    return out;
  }

  function mdListMarker(line) {
    return line.match(/^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/);
  }

  function mdSplitRow(line) {
    const s = line.trim().replace(/^\|/, "").replace(/\|$/, "");
    const cells = [];
    let cur = "";
    for (let k = 0; k < s.length; k++) {
      if (s[k] === "\\" && s[k + 1] === "|") { cur += "|"; k++; continue; }
      if (s[k] === "|") { cells.push(cur); cur = ""; continue; }
      cur += s[k];
    }
    cells.push(cur);
    return cells.map((cell) => cell.trim());
  }

  function mdParseTable(lines, start) {
    const header = mdSplitRow(lines[start]).map((cell) => inlineToRuns(cell, {}));
    const rows = [];
    let i = start + 2;
    const n = lines.length;
    while (i < n && lines[i].trim() && lines[i].includes("|")) {
      rows.push(mdSplitRow(lines[i]).map((cell) => inlineToRuns(cell, {})));
      i++;
    }
    return { block: { type: "table", header, rows }, next: i };
  }

  function mdParseList(lines, start, depth) {
    const items = [];
    let i = start;
    const n = lines.length;
    const first = mdListMarker(lines[i]);
    const baseIndent = first[1].length;
    const ordered = /\d/.test(first[2]);
    while (i < n) {
      const line = lines[i];
      if (!line.trim()) {
        const nm = mdListMarker(lines[i + 1] || "");
        if (nm && nm[1].length >= baseIndent) { i++; continue; }
        break;
      }
      const m = mdListMarker(line);
      if (!m) break;
      const indent = m[1].length;
      if (indent < baseIndent) break;
      if (indent >= baseIndent + 2 && items.length && depth < 4) {
        const sub = mdParseList(lines, i, depth + 1);
        const li = items[items.length - 1];
        (li.sublists = li.sublists || []).push(sub.block);
        i = sub.next; continue;
      }
      let content = m[3];
      i++;
      while (i < n && lines[i].trim() && !mdListMarker(lines[i])
        && lines[i].match(/^(\s*)/)[1].length > baseIndent) {
        content += "\n" + lines[i].trim(); i++;
      }
      items.push({ runs: inlineToRuns(content, {}) });
    }
    return { block: { type: "list", ordered, items }, next: i };
  }

  function parseUserMarkdown(text, depth) {
    depth = depth || 0;
    const src = String(text == null ? "" : text).replace(/\r\n?/g, "\n");
    if (!src.trim()) return [];
    const lines = src.split("\n");
    const blocks = [];
    let i = 0;
    const n = lines.length;
    while (i < n && blocks.length < 800) {
      const line = lines[i];
      if (!line.trim()) { i++; continue; }

      const fence = line.match(/^(\s{0,3})(`{3,}|~{3,})(.*)$/);
      if (fence) {
        const marker = fence[2][0];
        const closeRe = new RegExp("^\\s*" + (marker === "`" ? "`{3,}" : "~{3,}") + "\\s*$");
        const lang = (fence[3] || "").trim().split(/\s+/)[0].replace(/[^\w+#.-]/g, "");
        i++;
        const code = [];
        while (i < n && !closeRe.test(lines[i])) { code.push(lines[i]); i++; }
        if (i < n) i++;
        blocks.push({ type: "code", lang, text: code.join("\n") });
        continue;
      }

      const h = line.match(/^(\s{0,3})(#{1,6})\s+(.*?)\s*#*\s*$/);
      if (h) { blocks.push({ type: "h", level: h[2].length, runs: inlineToRuns(h[3], {}) }); i++; continue; }

      if (/^\s{0,3}([-*_])\s*(\1\s*){2,}$/.test(line)) { blocks.push({ type: "hr" }); i++; continue; }

      if (/^\s{0,3}>/.test(line) && depth < 6) {
        const quote = [];
        while (i < n && /^\s{0,3}>/.test(lines[i])) { quote.push(lines[i].replace(/^\s{0,3}>\s?/, "")); i++; }
        const inner = parseUserMarkdown(quote.join("\n"), depth + 1);
        if (inner.length) blocks.push({ type: "quote", blocks: inner });
        continue;
      }

      if (line.includes("|") && i + 1 < n
        && /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)+\|?\s*$/.test(lines[i + 1])) {
        const table = mdParseTable(lines, i);
        if (table.block.header.length) { blocks.push(table.block); i = table.next; continue; }
      }

      if (mdListMarker(line)) {
        const list = mdParseList(lines, i, 0);
        if (list.block.items.length) blocks.push(list.block);
        i = list.next;
        continue;
      }

      const para = [];
      while (i < n && lines[i].trim()
        && !/^(\s{0,3})(`{3,}|~{3,})/.test(lines[i])
        && !/^(\s{0,3})#{1,6}\s+/.test(lines[i])
        && !/^\s{0,3}>/.test(lines[i])
        && !/^\s{0,3}([-*_])\s*(\1\s*){2,}$/.test(lines[i])
        && !mdListMarker(lines[i])) {
        para.push(lines[i]); i++;
      }
      const runs = inlineToRuns(para.join("\n"), {});
      if (runs.length) blocks.push({ type: "p", runs });
    }
    return blocks;
  }

  function fillMessageNode(wrap, role, item) {
    wrap.textContent = "";
    let blocks = item && item.blocks;
    // User prompts arrive as raw text; parse their markdown into the block model
    // so they render formatted like replies (honoring the plain-text toggle).
    if (!blocks && role === "user" && lastRichMode !== false) {
      const raw = item && typeof item === "object" ? (item.text || "") : String(item || "");
      blocks = parseUserMarkdown(raw);
    }
    const useBlocks = lastRichMode !== false && blocks && blocks.length;
    if (useBlocks) {
      renderBlocks(wrap, role, blocks);
      // Assistant images ride along as image blocks; the user's attached photos
      // are carried separately, so append them after the parsed text.
      if (role === "user") appendMessageImages(wrap, item);
      return;
    }
    const text = item && typeof item === "object" ? (item.text || "") : String(item || "");
    String(text).split(/\n{2,}/).forEach((paragraph) => {
      if (!paragraph) return;
      const p = document.createElement("p");
      p.dataset.author = role;
      paragraph.split("\n").forEach((line, index) => {
        if (index > 0) p.appendChild(document.createElement("br"));
        p.appendChild(document.createTextNode(line));
      });
      wrap.appendChild(p);
    });
    appendMessageImages(wrap, item);
  }

  function buildMessageNode(role, item, animate, prependEnter) {
    const wrap = document.createElement("div");
    wrap.className = "msg";
    if (animate) wrap.classList.add("msg-enter");
    if (prependEnter) wrap.classList.add("msg-prepend-enter");
    wrap.dataset.author = role;
    fillMessageNode(wrap, role, item);
    return wrap;
  }

  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Ease scroll correction after prepending so the viewport doesn't snap abruptly.
  function smoothScrollBy(scroller, delta, onDone) {
    if (!scroller || !delta) {
      onDone?.();
      return;
    }
    if (prefersReducedMotion || Math.abs(delta) < 3) {
      scroller.scrollTop += delta;
      onDone?.();
      return;
    }
    const start = scroller.scrollTop;
    const duration = Math.min(320, 100 + Math.abs(delta) * 0.12);
    const t0 = performance.now();
    (function frame(now) {
      const p = Math.min(1, (now - t0) / duration);
      const ease = 1 - Math.pow(1 - p, 3);
      scroller.scrollTop = start + delta * ease;
      if (p < 1) requestAnimationFrame(frame);
      else onDone?.();
    })(t0);
  }

  // Keep the user's eyes on the same message while older turns are inserted above.
  function prependOlderMessages(next, addCount) {
    const scroller = document.querySelector(".editor-body");
    const marker = documentContent.firstElementChild;
    const markerTop = marker ? marker.getBoundingClientRect().top : 0;

    const fragment = document.createDocumentFragment();
    for (let i = 0; i < addCount; i += 1) {
      fragment.appendChild(buildMessageNode(next[i].author, next[i], false, true));
    }
    documentContent.insertBefore(fragment, documentContent.firstChild);
    renderedMessages = next;

    requestAnimationFrame(() => {
      const finish = () => { loadingOlderRequest = false; };
      if (marker && scroller) {
        const delta = marker.getBoundingClientRect().top - markerTop;
        smoothScrollBy(scroller, delta, finish);
      } else {
        finish();
      }
    });
  }

  function appendMessage(author, text, images) {
    if (!documentContent) return;
    const role = author === "user" ? "user" : "assistant";
    const gallery = Array.isArray(images) && images.length
      ? images.map((img) => ({ src: img.dataUrl || img.src, alt: img.name || img.alt || "" }))
      : null;
    const body = String(text || "");
    if (!body && !gallery) return;
    documentContent.appendChild(buildMessageNode(role, { text: body, images: gallery }, true));
    // Track the optimistic echo so the next host sync reconciles against it
    // instead of wiping and re-adding it (which caused the flicker).
    renderedMessages.push({
      author: role,
      text: body,
      images: gallery,
      blockKey: "",
      imageKey: gallery ? gallery.map((im) => im.src || "").join("|").slice(0, 200) : ""
    });
  }

  function nearBottom(scroller, threshold = 140) {
    return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < threshold;
  }

  // Show/hide the animated "Thinking…" indicator. When it first appears and the
  // reader is already at the bottom, keep them pinned there so it stays visible.
  function setThinking(on) {
    if (!thinkingEl) return;
    const want = !!on;
    const wasHidden = thinkingEl.hidden;
    thinkingEl.hidden = !want;
    if (want && wasHidden) {
      const scroller = document.querySelector(".editor-body");
      if (scroller && nearBottom(scroller)) {
        requestAnimationFrame(() => { scroller.scrollTop = scroller.scrollHeight; });
      }
    }
  }

  // A blinking caret trailing the streaming reply, placed at the end of the last
  // assistant turn while the model is actively emitting text.
  function updateStreamingCaret(active) {
    if (!documentContent) return;
    documentContent.querySelectorAll(".stream-caret").forEach((el) => el.remove());
    if (!active) return;
    const last = documentContent.lastElementChild;
    if (!last || last.dataset.author !== "assistant") return;
    const host = last.lastElementChild || last;
    const caret = document.createElement("span");
    caret.className = "stream-caret";
    caret.setAttribute("aria-hidden", "true");
    host.appendChild(caret);
  }

  // Reflect the host's generating state: dots while the model is thinking (no
  // visible reply yet), then a streaming caret once tokens start arriving.
  function reflectGenerating(generating) {
    const last = renderedMessages[renderedMessages.length - 1];
    const assistantReplying = !!(last && last.author === "assistant"
      && ((last.text && last.text.trim()) || (last.blocks && last.blocks.length)));
    // Once the host's stop control has appeared and gone, generation is over —
    // drop the optimistic post-send window immediately (finished/aborted runs
    // shouldn't leave the indicator lingering out its timeout).
    if (generating) {
      sawGeneratingSignal = true;
    } else if (sawGeneratingSignal) {
      sawGeneratingSignal = false;
      optimisticThinkingUntil = 0;
    }
    const optimistic = Date.now() < optimisticThinkingUntil;
    setThinking((generating || optimistic) && !assistantReplying);
    updateStreamingCaret(generating && assistantReplying);
    if (!generating && assistantReplying) optimisticThinkingUntil = 0;
  }

  // Reconcile the transcript against host state instead of clearing + rebuilding
  // it on every sync. Unchanged messages are left in place, the streaming (last)
  // message is updated in place, and genuinely new messages fade in. This removes
  // the choppy full redraw while the model is responding.
  function messagesTailMatch(prev, next) {
    if (!prev.length || next.length <= prev.length) return false;
    const tail = next.slice(-prev.length);
    return tail.every((message, index) =>
      message.author === prev[index].author
      && message.text === prev[index].text
      && message.blockKey === prev[index].blockKey
      && (message.imageKey || "") === (prev[index].imageKey || ""));
  }

  function renderDocumentContent(messages) {
    if (!documentContent) return;
    const scroller = document.querySelector(".editor-body");
    const next = (messages || []).slice(-200).map((message) => {
      const images = Array.isArray(message.images) && message.images.length ? message.images : null;
      return {
        author: message.author === "user" ? "user" : "assistant",
        text: message.text || "",
        blocks: Array.isArray(message.blocks) && message.blocks.length ? message.blocks : null,
        blockKey: Array.isArray(message.blocks) && message.blocks.length
          ? blocksFingerprint(message.blocks)
          : "",
        images,
        imageKey: images ? images.map((im) => im.src || "").join("|").slice(0, 200) : ""
      };
    });

    // Older turns arrived: prepend without jumping the reader's scroll position.
    if (messagesTailMatch(renderedMessages, next)) {
      prependOlderMessages(next, next.length - renderedMessages.length);
      return;
    }

    const forceRebuild = scrollToBottomOnLoad;

    let common = 0;
    if (!forceRebuild) {
      const max = Math.min(renderedMessages.length, next.length);
      while (
        common < max &&
        renderedMessages[common].author === next[common].author &&
        renderedMessages[common].text === next[common].text &&
        renderedMessages[common].blockKey === next[common].blockKey &&
        (renderedMessages[common].imageKey || "") === (next[common].imageKey || "")
      ) {
        common++;
      }

      // Identical to what's shown → do nothing (kills the periodic flicker).
      if (common === renderedMessages.length && common === next.length) return;
      // Host momentarily has exactly one fewer message that is otherwise a prefix of
      // ours (our echo isn't scraped yet) → keep the current view until it catches up.
      if (common === next.length && renderedMessages.length - next.length === 1) return;
    }

    const stick = !forceRebuild && scroller ? nearBottom(scroller) : false;
    const hadContent = renderedMessages.length > 0;
    const nodes = documentContent.children;

    for (let i = common; i < next.length; i++) {
      if (i < nodes.length) {
        // Update in place — no remove/re-add, so streaming text doesn't flicker.
        nodes[i].dataset.author = next[i].author;
        fillMessageNode(nodes[i], next[i].author, next[i]);
      } else {
        // New message: animate only after the first population (avoid a bulk fade
        // when the transcript first loads).
        documentContent.appendChild(buildMessageNode(next[i].author, next[i], hadContent));
      }
    }
    while (nodes.length > next.length) {
      documentContent.lastElementChild.remove();
    }

    renderedMessages = next;
    if (scrollToBottomOnLoad && scroller) {
      scroller.scrollTop = scroller.scrollHeight;
      scrollToBottomOnLoad = false;
    } else if (stick && scroller) {
      scroller.scrollTop = scroller.scrollHeight;
    }
  }

  function setupOverscrollHistoryLoader() {
    const scroller = document.querySelector(".editor-body");
    if (!scroller) return;

    function requestOlder() {
      if (loadingOlderRequest || historyLoading || !historyHasMore) return;
      if (scroller.scrollTop > SCROLL_TOP_EPS) return;
      loadingOlderRequest = true;
      notifyHost("load-older-history");
    }

    // Pull for older thread history only when already at the top of the doc.
    scroller.addEventListener("wheel", (event) => {
      if (event.deltaY >= 0) return;
      if (scroller.scrollTop > SCROLL_TOP_EPS) return;
      requestOlder();
    }, { passive: true });
  }

  // Load more chats when the user scrolls toward the bottom of the sidebar list.
  // The host lazy-loads its own conversation sidebar, so we ask it to fetch the
  // next batch and re-sync (mirrors the thread-history loader above).
  function setupConversationListLoader() {
    if (!conversationList) return;
    function requestMore() {
      if (loadingMoreConversations || conversationsLoading || !conversationsHasMore) return;
      const remaining = conversationList.scrollHeight - conversationList.scrollTop - conversationList.clientHeight;
      if (remaining > 72) return;
      loadingMoreConversations = true;
      notifyHost("load-more-conversations");
    }
    conversationList.addEventListener("scroll", requestMore, { passive: true });
  }

  function submitPrompt() {
    if (!promptLine) return;
    const text = promptLine.textContent.replace(/\u200B/g, "").trim();
    const images = pendingAttachments.slice();
    if (!text && !images.length) return;
    // Echo into the document immediately so the prompt is visibly "sent",
    // then ask the host page to type + send it into the real composer. No
    // auto-scroll here — Enter should only submit, never jump the page. (The
    // transcript still follows a streaming reply if you're already at the bottom.)
    appendMessage("user", text, images);
    promptLine.textContent = "";
    clearAttachments();
    // Show the thinking indicator immediately; the host's generating signal takes
    // over once it arrives (and keeps it accurate for sends made on the host too).
    optimisticThinkingUntil = Date.now() + 6000;
    sawGeneratingSignal = false;
    reflectGenerating(false);
    pendingSendNeedle = text ? text.replace(/\s+/g, " ").trim().slice(0, 18).toLowerCase() : "";
    notifyHost("submit-prompt", {
      text,
      images: images.map((att) => ({ name: att.name, type: att.type, dataUrl: att.dataUrl }))
    });
  }

  function closeMenu() {
    if (openMenuEl) {
      openMenuEl.remove();
      openMenuEl = null;
    }
  }

  // `isChecked` is a predicate so a menu can mark several items independently
  // (e.g. a selected reasoning level plus an on/off thinking toggle).
  // `sections` is either a flat array of item strings, or an array of
  // { title, items } groups — group headings render only when more than one
  // non-empty group exists, so single-kind menus stay clean.
  function openMenu(align, sections, isChecked, onSelect) {
    closeMenu();
    if (!titleRow) return;
    const menu = document.createElement("div");
    menu.className = "skin-menu";
    menu.style[align] = "0";
    const grouped = Array.isArray(sections) && sections.length
      && typeof sections[0] === "object" && sections[0] !== null && Array.isArray(sections[0].items)
      ? sections
      : [{ title: "", items: sections || [] }];
    const populated = grouped.filter((section) => section.items && section.items.length);
    populated.forEach((section) => {
      if (section.title && populated.length > 1) {
        const heading = document.createElement("div");
        heading.className = "skin-menu-heading";
        heading.textContent = section.title;
        menu.appendChild(heading);
      }
      section.items.forEach((item) => {
        const spec = typeof item === "object" && item !== null ? item : { label: item };
        const label = String(spec.label || "");
        if (!label) return;
        const option = document.createElement("button");
        option.type = "button";
        option.className = "skin-menu-item";
        option.setAttribute("aria-checked", String(!!isChecked(label)));
        option.disabled = spec.disabled === true;
        if (spec.title) option.title = spec.title;
        const optionLabel = document.createElement("span");
        optionLabel.className = "skin-menu-item-label";
        optionLabel.textContent = label;
        option.appendChild(optionLabel);
        if (spec.status) {
          const status = document.createElement("span");
          status.className = "skin-menu-item-status";
          status.textContent = spec.status;
          option.appendChild(status);
        }
        if (!option.disabled) {
          option.addEventListener("click", (event) => {
            event.stopPropagation();
            closeMenu();
            onSelect(label);
          });
        }
        menu.appendChild(option);
      });
    });
    titleRow.appendChild(menu);
    openMenuEl = menu;
  }

  function handleAction(control, event) {
    const action = control.dataset.action;

    if (action === "change-avatar") {
      if (avatarInput) avatarInput.click();
      event.stopPropagation();
      return;
    }

    if (action === "toggle-docs-style") {
      flash(control);
      // This is an extension page, so storage is a more reliable control plane
      // than crossing the host/iframe boundary. Every supported tab observes the
      // same preference and hides its own frame immediately.
      if (typeof chrome !== "undefined" && chrome.storage?.local) {
        chrome.storage.local.set({ [ENABLED_STORAGE_KEY]: false });
      } else {
        notifyHost("toggle-docs-style");
      }
      event.stopPropagation();
      return;
    }

    if (action === "attach-image") {
      if (attachInput) attachInput.click();
      event.stopPropagation();
      return;
    }

    if (action === "start-voice") {
      flash(control);
      notifyHost("start-voice");
      event.stopPropagation();
      return;
    }

    if (action === "remove-attachment") {
      removeAttachment(control.dataset.attachmentId);
      event.stopPropagation();
      return;
    }

    if (action === "new-chat") {
      flash(control);
      // Focus the composer right away so the new chat feels instant; the host
      // sync will swap in the empty conversation shortly after.
      if (promptLine) promptLine.focus({ preventScroll: true });
      notifyHost("new-chat");
      event.stopPropagation();
      return;
    }

    if (action === "toggle-pin") {
      togglePin(control.dataset.conversationId);
      event.stopPropagation();
      return;
    }

    if (action === "conversation-menu") {
      const row = control.closest(".tab-row");
      const conversation = conversations.find((item) => item.id === control.dataset.conversationId);
      if (row && conversation) openRowMenu(row, conversation);
      event.stopPropagation();
      return;
    }

    if (action === "select-model") {
      flash(control);
      const capabilities = capabilitiesFor();
      const config = PROVIDER_CONFIG[currentProvider] || PROVIDER_CONFIG.AI || {};
      const selectorKind = capabilities?.selectorKind || config.selectorKind || "model";
      if (selectorKind === "mode") {
        const modes = modesForMenu();
        const active = capabilities?.activeMode || currentEffortLabel;
        openMenu("left", menuOptionSpecs(modes, "modes", active), (item) => normLabel(item) === normLabel(active), (label) => {
          if (normLabel(label) === normLabel(active)) return;
          currentEffortLabel = label;
          syncEffortControl();
          notifyHost("select-effort", { picked: label, label, effortLevel: normLabel(label), toggle: null });
        });
        event.stopPropagation();
        return;
      }
      const current = currentModelLabel();
      // Only offer models the selected plan includes; the button itself may still
      // show an out-of-tier model the host reported (with the warning flag), in
      // which case no menu row is checked.
      const labels = modelLabelsForMenu();
      openMenu("left", menuOptionSpecs(labels, "models", current), (item) => normLabel(item) === normLabel(current), (label) => {
        if (normLabel(label) === normLabel(current)) return;
        // The provider page is authoritative. Do not optimistically change the
        // label/reasoning state: if its menu has drifted or the model is gated,
        // Shiki must keep showing the model that is actually active.
        notifyHost("select-model", {
          modelId: normLabel(label).replace(/[^a-z0-9.]+/g, "-"),
          label
        });
      });
    }

    if (action === "select-effort") {
      if (effortButton && effortButton.disabled) return;
      flash(control);
      const entry = currentModelEntry();
      const items = effortItemsFor(entry);
      const toggles = togglesFor(entry);
      if (!items.length) return;
      // Present modes, reasoning levels, and feature toggles as labelled
      // groups instead of one undifferentiated list.
      const modes = modesForMenu();
      const reasoning = effortsFor(entry).filter((label) => !modes.some((mode) => normLabel(mode) === normLabel(label)));
      openMenu(
        "right",
        [
          { title: t("menuModes"), items: menuOptionSpecs(modes, "modes", capabilitiesFor()?.activeMode || "") },
          { title: t("menuReasoning"), items: menuOptionSpecs(reasoning, "efforts", currentEffortLabel) },
          { title: t("menuFeatures"), items: menuOptionSpecs(toggles, "toggles") }
        ],
        (item) => (toggles.includes(item) ? toggleOn : normLabel(item) === normLabel(currentEffortLabel)),
        (label) => {
          // The toggle flips independently; any other item sets the reasoning level.
          if (toggles.includes(label)) {
            toggleOn = !toggleOn;
          } else {
            if (normLabel(label) === normLabel(currentEffortLabel)) return;
            currentEffortLabel = label;
          }
          syncEffortControl();
          notifyHost("select-effort", {
            picked: label,
            label: currentEffortLabel,
            effortLevel: normLabel(currentEffortLabel),
            toggle: toggles.includes(label) ? { name: label, on: toggleOn } : null
          });
        }
      );
    }

    if (action === "select-surface") {
      flash(control);
      const capabilities = capabilitiesFor();
      const surfaces = capabilities?.surfaces || [];
      if (surfaces.length < 2) return;
      const active = capabilities.activeSurface || surfaces[0];
      openMenu("left", surfaces, (item) => normLabel(item) === normLabel(active), (label) => {
        if (normLabel(label) === normLabel(active)) return;
        notifyHost("select-surface", { label });
      });
    }

    if (action === "switch-conversation") {
      selectConversation(control.dataset.conversationId);
      flash(control);
    }

    event.stopPropagation();
  }

  document.addEventListener("click", (event) => {
    const control = event.target.closest("[data-action]");
    if (control) {
      handleAction(control, event);
      return;
    }
    // Click outside an open menu (and not on its trigger) closes it.
    if (openMenuEl && !event.target.closest(".skin-menu")) {
      closeMenu();
    }
  });

  // Real <button> controls handle Enter/Space natively; the faux-button spans
  // (pin toggle, row menu) need it wired up explicitly for keyboard users.
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " " && event.key !== "Spacebar") return;
    const control = event.target.closest('[data-action][role="button"]');
    if (!control) return;
    event.preventDefault();
    handleAction(control, event);
  });

  if (promptLine) {
    promptLine.addEventListener("keydown", (event) => {
      // Enter sends; Shift+Enter inserts a newline (chat convention).
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        submitPrompt();
      }
    });
  }

  if (chatSearch) {
    chatSearch.addEventListener("input", () => {
      searchQuery = chatSearch.value || "";
      renderConversations();
    });
    // Esc clears the filter and returns focus to the list.
    chatSearch.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && chatSearch.value) {
        event.stopPropagation();
        chatSearch.value = "";
        searchQuery = "";
        renderConversations();
      }
    });
  }

  if (avatarInput) {
    avatarInput.addEventListener("change", () => {
      // Snapshot before clearing value — resetting .value empties the live FileList.
      const files = Array.from(avatarInput.files || []);
      avatarInput.value = "";
      handleAvatarFile(files);
    });
  }

  if (attachInput) {
    attachInput.addEventListener("change", () => {
      const files = Array.from(attachInput.files || []);
      attachInput.value = "";
      addAttachmentFiles(files);
    });
  }

  // Paste an image straight into the composer (e.g. a screenshot).
  if (promptLine) {
    promptLine.addEventListener("paste", (event) => {
      const files = event.clipboardData && event.clipboardData.files;
      if (!files || !files.length) return;
      const images = Array.from(files).filter((file) => file.type && file.type.startsWith("image/"));
      if (images.length) {
        event.preventDefault();
        addAttachmentFiles(images);
      }
    });
  }

  // Drag-and-drop image files anywhere onto the document page.
  if (documentPage) {
    documentPage.addEventListener("dragover", (event) => {
      if (event.dataTransfer && Array.from(event.dataTransfer.types || []).includes("Files")) {
        event.preventDefault();
      }
    });
    documentPage.addEventListener("drop", (event) => {
      const files = event.dataTransfer && event.dataTransfer.files;
      if (!files || !files.length) return;
      const images = Array.from(files).filter((file) => file.type && file.type.startsWith("image/"));
      if (images.length) {
        event.preventDefault();
        addAttachmentFiles(images);
      }
    });
  }

  // Clicking blank document space focuses the input and drops the caret at the end.
  if (documentPage && promptLine) {
    documentPage.addEventListener("click", (event) => {
      if (event.target.closest("[data-action], .document-transcript")) return;
      if (String(window.getSelection())) return;
      promptLine.focus();
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(promptLine);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    });
  }

  window.selectConversation = selectConversation;
  window.renderConversations = renderConversations;
  window.applyHostState = applyHostState;

  window.addEventListener("message", (event) => {
    // Only trust the embedding host frame, and only messages marked as ours.
    // event.source identifies the exact window; message.source is a spoofable
    // payload string and is treated as a marker, not as authentication.
    if (event.source !== window.parent) return;
    const message = event.data || {};
    if (message.source !== HOST_SOURCE) return;

    // Pin outbound replies to the verified host origin.
    if (event.origin && event.origin !== "null") hostOrigin = event.origin;

    if (message.type === "host-state") {
      applyHostState(message.state);
    } else if (message.type === "conversation-switch") {
      // Host-initiated switch: apply silently so we don't echo a user-action event back.
      selectConversation(message.conversation || message.conversationId, { silent: true });
    } else if (message.type === "submit-result") {
      if (message.ok === false) {
        // The prompt never reached the host composer, so nothing is generating —
        // clear the optimistic thinking window along with showing the warning.
        optimisticThinkingUntil = 0;
        reflectGenerating(false);
        showToast(message.reason === "composer-not-found"
          ? "Couldn't find the message box on this page."
          : "The message may not have sent — couldn't confirm it on the page.");
      } else {
        // A later attempt confirmed the send — clear any stale failure toast.
        pendingSendNeedle = "";
        const toast = document.querySelector(".skin-toast");
        if (toast) toast.classList.remove("is-visible");
      }
    } else if (message.type === "selection-result" && message.ok === false) {
      const name = message.control === "effort" ? "reasoning option"
        : message.control === "surface" ? "surface switcher" : "model";
      if (message.control === "model" || message.control === "effort") {
        rejectedSelections.add(selectionFailureKey(message.control, message.label || name));
      }
      showToast(message.reason === "selector-not-found"
        ? `The ${currentProvider} ${name} control is not available for this account.`
        : `Couldn't find “${message.label || name}” in the current ${currentProvider} menu. Pick it again to retry.`);
    } else if (message.type === "selection-result" && message.ok === true) {
      rejectedSelections.delete(selectionFailureKey(message.control, message.label || ""));
    } else if (message.type === "voice-result" && message.ok === false) {
      showToast(`${currentProvider} voice mode isn't available in this browser or plan.`);
    }
  });

  window.addEventListener("load", () => {
    loadStored();
    loadImageControlPreference();
    loadTierPreference();
    renderConversations(conversations, activeConversationId);
    // Initialise reasoning state for the default model before any host sync.
    lastModelLabel = currentModelLabel();
    currentEffortLabel = defaultEffortFor(currentModelEntry());
    toggleOn = defaultToggleFor(currentModelEntry());
    syncEffortControl();
    syncModelAvailability();
    if (promptLine) promptLine.focus({ preventScroll: true });
    setupOverscrollHistoryLoader();
    setupConversationListLoader();
    notifyHost("ready");
  });

  try {
    if (typeof chrome !== "undefined" && chrome.storage?.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        // Preferences live in "local"; capability snapshots in "session".
        if (area !== "local" && area !== "session") return;
        if (area === "session") {
          if (changes[CAPABILITIES_KEY]) applyDetectedCapabilities(changes[CAPABILITIES_KEY].newValue);
          return;
        }
        if (changes[IMAGE_CONTROL_KEY]) {
          const mode = normalizeImageControl(changes[IMAGE_CONTROL_KEY].newValue);
          applyImageControl(mode);
          lastImageControl = mode;
        }
        if (changes[TIERS_KEY]) {
          hasExplicitTiers = true;
          applyTiers(changes[TIERS_KEY].newValue);
        } else if (changes[LEGACY_CHATGPT_PRO_KEY] && !hasExplicitTiers) {
          // Defensive path for the legacy boolean flipping on its own: honour it
          // only while no explicit tier selection has ever been stored.
          applyTiers({ ...providerTiers, ChatGPT: changes[LEGACY_CHATGPT_PRO_KEY].newValue === true ? "Pro" : "Free" });
        }
        if (changes[PLAN_MODE_KEY]) applyPlanModes(changes[PLAN_MODE_KEY].newValue);
        if (changes[CAPABILITIES_KEY]) applyDetectedCapabilities(changes[CAPABILITIES_KEY].newValue);
      });
    }
  } catch {
    /* storage unavailable outside the extension */
  }
})();
