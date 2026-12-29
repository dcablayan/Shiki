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
  const nativeFeaturesButton = document.querySelector('[data-action="native-features"]');
  const nativeFeaturesPlaceholder = document.querySelector("[data-native-features-placeholder]");
  let nativeFeatureItems = [];
  const startupScreen = document.querySelector("[data-startup-screen]");
  const workspace = document.querySelector(".browser-window");
  let startupComplete = false;
  let waitingForStreamEnd = false;
  let startupTimer = 0;
  let pendingModelSelection = "";
  let chatSettingPending = null;
  const pendingToggles = new Map();
  let settingSequence = 0;
  let chatSettingTimer = 0;
  let modelSelectionTimer = 0;
  // "Thinking…" indicator shown between the transcript and composer while the
  // model is working. `optimisticThinkingUntil` keeps it up for a short window
  // right after the user sends, before the host's generating signal arrives;
  // `sawGeneratingSignal` records that the signal did arrive, so the indicator
  // can drop the moment it ends instead of waiting out the optimistic window.
  const thinkingEl = document.querySelector("[data-thinking]");
  let optimisticThinkingUntil = 0;
  let sawGeneratingSignal = false;
  let streamingCaret = null;
  let streamingCaretAnimationTime = null;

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
  const LIBRARY_ALIAS_KEY = "shikiLibraryAliases";
  let libraryAliases = {};
  const HIDDEN_KEY = "shikiHiddenChats";
  let aliases = {};
  let hiddenIds = new Set();
  let editingId = "";
  // A pending handoff belongs to one frame and one conversation. A late
  // result may neither clear a newer draft nor restore text into another chat.
  let pendingSend = null;
  let restoredSend = null;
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
  // (ChatGPT) before the first host sync arrives.
  let currentProvider = "ChatGPT";
  let openMenuEl = null;
  let openMenuTrigger = null;
  let toastTimer = 0;
  const titleRow = document.querySelector(".tabs-title-row");

  // Static provider data is now a fallback only. In Auto mode the host page's
  // discovered choices are authoritative, so rollouts and workspace policy are
  // reflected without requiring a new Shiki release.
  const PROVIDER_MODELS = Object.fromEntries(
    Object.entries(PROVIDER_CONFIG).map(([provider, config]) => [provider, config.models || []])
  );
  if (!PROVIDER_MODELS.AI) PROVIDER_MODELS.AI = [{ label: "Default", minTier: "Free", efforts: [] }];

  // Native effort readings remain authoritative even when a later menu scan
  // omits the active level. Keep that observation scoped to its provider/model.
  let currentEffortLabel = "";
  let observedEffort = null;
  const toggleStates = new Map();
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
    const active = currentModelLabel();
    const current = ADAPTERS?.liveOnlyModel?.(prov, active) && !capabilities?.models?.includes(active) ? [] : [active].filter(Boolean);
    // Limit fallback choices to the identified surface. Combined ChatGPT
    // accounts have no tabs. An observed native row always takes precedence.
    const surface = capabilities?.activeSurface;
    const fallback = (currentPlanMode(prov) === "Auto" ? modelsForProvider(prov) : modelsForTier(prov, currentTier(prov)))
      .filter((model) => !surface || !model.surfaces || model.surfaces.includes(surface))
      .map((model) => model.label);
    if (usingDetectedCapabilities(prov)) {
      // No native control at all → only the model the host reports as active.
      if (!capabilities.nativeControl && !capabilities.modelSelector) {
        return current;
      }
      // A partial model scan merges the catalog. In Auto mode the account tier
      // is often hidden, so retain every known option as explicitly unverified;
      // manual plan mode remains tier-filtered.
      const observed = capabilities.models || [];
      const preset = prov === "ChatGPT" && ADAPTERS?.chatProPreset?.(capabilities);
      return mergeOptions(
        current,
        preset ? [...observed, "GPT-6.3 Pro"] : observed,
        fallback,
        capabilities.modelsVerified === true
      );
    }
    // A manual tier can narrow the public catalog, but cannot infer eligibility
    // for a limited rollout. Only this page's live selector supplies such rows.
    const liveOnly = (capabilities?.models || [])
      .filter((label) => ADAPTERS?.liveOnlyModel?.(prov, label));
    return liveOnly.length ? mergeOptions(liveOnly, [], fallback, false) : fallback;
  }

  function selectionFailureKey(control, label, prov = currentProvider) {
    return `${prov}\n${control}\n${normLabel(label)}`;
  }

  function menuOptionSpecs(labels, kind, activeLabel = "") {
    const snapshot = capabilitiesFor();
    const modelScoped = kind === "efforts" || kind === "toggles";
    const capabilities = modelScoped && snapshot?.effortModel
      && normLabel(snapshot.effortModel) !== normLabel(currentModelLabel()) ? null : snapshot;
    const control = kind === "models" ? "model" : "effort";
    return (labels || []).map((label) => {
      if (currentProvider === "ChatGPT" && kind === "models" && label === "GPT-6.3 Pro"
        && ADAPTERS?.chatProPreset?.(capabilities)) return { label, title: t("chatProReasoning") };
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
    return list.find((m) => normLabel(m.label) === n) || null;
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
    const active = observedEffort?.provider === currentProvider
      && normLabel(observedEffort.model) === normLabel(entry?.label) ? [observedEffort.label] : [];
    if (usingDetectedCapabilities() && capabilities
      && (!capabilities.effortModel || normLabel(capabilities.effortModel) === normLabel(entry?.label))) {
      const fallback = effortsForTier(entry, fallbackTier());
      const merged = mergeOptions(active, capabilities.efforts || [], fallback, capabilities.effortsVerified === true);
      if (currentProvider !== "ChatGPT") return merged;
      // Keep the slider order stable when the active level changes.
      return PROVIDER_CONFIG.ChatGPT.effortLabels.filter((name) => merged.includes(name));
    }
    return mergeOptions(active, [], effortsForTier(entry, currentPlanMode() === "Auto" ? fallbackTier() : effectiveTierFor(entry)), false);
  }

  function togglesFor(entry) {
    const capabilities = capabilitiesFor();
    const config = PROVIDER_CONFIG[currentProvider] || {};
    if (currentProvider === "ChatGPT") {
      if (capabilities?.effortModel && normLabel(capabilities.effortModel) !== normLabel(entry?.label)) return [];
      return (config.toggles || []).filter((name) => typeof capabilities?.toggleStates?.[name] === "boolean");
    }
    const fallback = [];
    if (entry?.toggle) fallback.push(entry.toggle);
    if (config.togglesAlwaysPresent) fallback.push(...(config.toggles || []));
    if (usingDetectedCapabilities() && capabilities
      && (!capabilities.effortModel || normLabel(capabilities.effortModel) === normLabel(entry?.label))) {
      if (currentPlanMode() === "Auto" && !entry?.thinkingRequired && entry?.toggle) fallback.push(...(config.toggles || []));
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
    // A discovered list establishes available choices, not the active effort.
    // New models may have a different default; wait for the native reading.
    return "";
  }

  // Defaults and scan timestamps belong to the active provider/model only.
  function resetToggleStates(entry) {
    toggleStates.clear();
    pendingToggles.clear();
    if (entry?.toggle) toggleStates.set(entry.toggle, !!entry.toggleDefault);
    lastAppliedToggleStateAt = 0;
  }

  // Reflect current reasoning state onto the effort control, and disable it for
  // models that expose no reasoning options (e.g. Opus 3).
  function syncEffortControl(hostSnapshot = null) {
    if (!effortButton) return;
    const entry = currentModelEntry();
    const items = effortItemsFor(entry);
    const efforts = selectableLevelsFor(entry);
    const hasEfforts = efforts.length > 0;
    const toggles = togglesFor(entry);
    // Session storage is shared between tabs. Only this tab's own host
    // readings may replace the active chat's checked states.
    if (hostSnapshot?.toggleStates && Number(hostSnapshot.updatedAt) > lastAppliedToggleStateAt
      && (!hostSnapshot.effortModel || normLabel(hostSnapshot.effortModel) === normLabel(entry?.label))) {
      for (const name of toggles) {
        const value = hostSnapshot.toggleStates[name];
        if (typeof value === "boolean") toggleStates.set(name, value);
      }
      lastAppliedToggleStateAt = Number(hostSnapshot.updatedAt);
    }
    const labelSpan = effortButton.querySelector(".control-label");
    // Preview only a reversible change. The underlying Map continues to hold
    // the last confirmed state, including any newer reading from this tab.
    const preview = currentProvider === "ChatGPT" && chatSettingPending?.toggle;
    const checked = (name) => preview?.name === name ? preview.on : toggleStates.get(name);
    const persistent = toggles.includes("Persistent mode") && checked("Persistent mode");
    effortButton.dataset.persistent = String(!!persistent);

    if (!items.length) {
      effortButton.disabled = true;
      effortButton.setAttribute("aria-label", t("noReasoningOptions"));
      effortButton.removeAttribute("title");
      if (labelSpan) labelSpan.textContent = "";
      return;
    }
    effortButton.disabled = waitingForStreamEnd || (currentProvider === "ChatGPT" && !!chatSettingPending);

    if (hasEfforts && !efforts.includes(currentEffortLabel)) {
      currentEffortLabel = defaultEffortFor(entry);
    }
    if (!hasEfforts) currentEffortLabel = "";

    const parts = [];
    if (hasEfforts && currentEffortLabel && !persistent) parts.push(currentEffortLabel);
    for (const name of toggles) parts.push(`${name} ${checked(name) ? "on" : "off"}`);
    const desc = parts.join(" · ") || t("reasoning");

    if (labelSpan) {
      const pendingLabel = preview && preview.name !== "Persistent mode"
        ? preview.name + " " + t(preview.on ? "on" : "off") : "";
      labelSpan.textContent = pendingLabel || (persistent ? "∞ " + t("nativePersistent") : parts[0] || t("reasoning"));
    }
    const accessibleLabel = parts.length ? `${t("reasoning")}: ${desc}` : t("reasoning");
    effortButton.setAttribute("aria-label", accessibleLabel);
    effortButton.title = accessibleLabel;
    effortButton.dataset.effortLevel = normLabel(currentEffortLabel);
    // A user may have reopened the menu while a switch was being confirmed.
    if (openMenuTrigger === effortButton && openMenuEl) {
      openMenuEl.setAttribute("aria-label", accessibleLabel);
      for (const option of openMenuEl.querySelectorAll('[role="menuitemcheckbox"]')) {
        const name = option.firstElementChild?.textContent;
        if (toggles.includes(name)) option.setAttribute("aria-checked", String(!!toggleStates.get(name)));
      }
    }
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
    const providerConfig = PROVIDER_CONFIG[currentProvider] || PROVIDER_CONFIG.AI || {};
    const selectorKind = capabilities?.selectorKind || providerConfig.selectorKind || "model";
    const selectorLabel = capabilities?.selectorLabel || providerConfig.selectorLabel || selectorKind;
    const selectorTitle = selectorLabel.charAt(0).toUpperCase() + selectorLabel.slice(1);
    const automaticPlan = currentPlanMode() !== "Auto"
      && !(selectorKind === "mode" ? modesForMenu() : modelLabelsForMenu()).length;
    const pickerAvailable = !automaticPlan && !(usingDetectedCapabilities() && !capabilities.modelSelector);

    if (!pickerAvailable && openMenuTrigger === modelButton) closeMenu();
    modelButton.disabled = !pickerAvailable || !!pendingModelSelection || waitingForStreamEnd;
    modelButton.setAttribute("aria-haspopup", pickerAvailable ? "menu" : "false");
    modelButton.setAttribute("aria-busy", String(!!pendingModelSelection || waitingForStreamEnd));
    modelButton.dataset.selectorKind = selectorKind;

    if (flag) flag.hidden = !outsideTier;
    const availability = ADAPTERS?.availabilityFor ? ADAPTERS.availabilityFor(capabilities) : "unknown";
    if (pendingModelSelection) {
      // A restricted option can disappear during confirmation. Keep its
      // name out of any pending status that could outlive the original account.
      modelButton.title = ADAPTERS?.liveOnlyModel?.(currentProvider, pendingModelSelection)
        ? t("selectModel") : t("switchingModel", [pendingModelSelection]);
      modelButton.setAttribute("aria-label", modelButton.title);
    } else if (automaticPlan) {
      modelButton.title = t("automaticModelPlan", [currentProvider, currentTier()]);
      modelButton.setAttribute("aria-label", label && label !== currentProvider ? `${label}. ${modelButton.title}` : modelButton.title);
    } else if (outsideTier) {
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
    const sanitized = { ...detectedCapabilities };
    if (next && typeof next === "object") {
      Object.entries(next).forEach(([provider, snapshot]) => {
        const accepted = ADAPTERS?.sanitizeCapabilitySnapshot
          ? ADAPTERS.sanitizeCapabilitySnapshot(provider, snapshot, EXTENSION_VERSION)
          : snapshot;
        if (!accepted) return;
        // A storage callback can arrive after a newer live host snapshot.
        // Keep freshness per provider, replacing complete snapshots so removed
        // native choices are not merged back from the previous menu.
        if (sanitized[provider]?.scanned && provider === currentProvider) return;
        const previousAt = Number(sanitized[provider]?.updatedAt);
        const incomingAt = Number(accepted.updatedAt);
        if (Number.isFinite(previousAt) && previousAt > 0
          && (!Number.isFinite(incomingAt) || incomingAt < previousAt)) return;
        sanitized[provider] = accepted;
      });
    }
    detectedCapabilities = sanitized;
    syncEffortControl();
    syncModelAvailability();
    syncSurfaceControl();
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

  // Images receive a real source only after the initial scroll has placed
  // them in view. Keep the same box before and after decode.
  const pendingImages = new WeakMap();
  const localImages = new Map();
  let activeImageBatch = null;
  let imageBatchTimeout = 0;
  let priorityImageChosen = false;
  const imageObserver = typeof IntersectionObserver === "function"
    ? new IntersectionObserver(showVisibleImages, { threshold: 0.00001 })
    : null;

  function requestImageBatch() {
    if (activeImageBatch) return;
    const ids = [];
    for (const [id, elements] of localImages) {
      if (elements.some((img) => img.isConnected)) ids.push(id);
      else localImages.delete(id);
      if (ids.length === 6) break;
    }
    if (!ids.length) return;
    activeImageBatch = ids;
    // A handoff can briefly interrupt parent messages. An abandoned batch
    // cannot hold newer, visible images in the queue forever.
    imageBatchTimeout = window.setTimeout(() => applyImageBatch({ ids }), 12000);
    notifyHost("request-images", { ids });
  }

  function applyImageBatch(message) {
    if (!activeImageBatch || message.ids?.length !== activeImageBatch.length
      || !activeImageBatch.every((id, index) => id === message.ids[index])) return;
    window.clearTimeout(imageBatchTimeout);
    for (const id of activeImageBatch) {
      const src = message.images?.find((image) => image.id === id)?.src;
      for (const img of localImages.get(id) || []) {
        if (img.isConnected && /^data:image\//i.test(src || "")) img.src = src;
        img.removeAttribute("aria-busy");
      }
      localImages.delete(id);
    }
    activeImageBatch = null;
    requestImageBatch();
  }

  function showVisibleImages(entries) {
    const visible = [];
    for (const entry of entries) {
      const img = entry.target;
      if (img.isConnected && (!entry.isIntersecting || !entry.intersectionRect.width || !entry.intersectionRect.height)) continue;
      imageObserver?.unobserve(img);
      if (!img.isConnected) continue;
      const image = pendingImages.get(img);
      if (!image) continue;
      pendingImages.delete(img);
      visible.push({ img, image, rect: entry.intersectionRect, width: entry.boundingClientRect.width });
    }
    visible.sort((a, b) => b.rect.width * b.rect.height - a.rect.width * a.rect.height);
    for (const { img, image, width } of visible) {
      if (image.src.startsWith("shiki-image:")) {
        const targets = localImages.get(image.src) || [];
        targets.push(img);
        localImages.set(image.src, targets);
        img.setAttribute("aria-busy", "true");
        continue;
      }
      if (!priorityImageChosen && /^https:/i.test(image.src)) {
        priorityImageChosen = true;
        img.fetchPriority = "high";
      }
      if (image.srcset && width > 0) {
        img.sizes = Math.ceil(width) + "px";
        img.srcset = image.srcset;
      }
      img.src = image.src;
    }
    requestImageBatch();
  }

  function releaseTranscriptImages(container) {
    if (!imageObserver || !container?.childElementCount) return;
    for (const img of container.querySelectorAll("img:not([src])")) {
      imageObserver.unobserve(img);
      pendingImages.delete(img);
    }
  }

  function appendTranscriptImage(parent, item, inline = false) {
    const image = typeof item === "string" ? { src: item } : item;
    if (!isRenderableImageSrc(image?.src) && !/^shiki-image:\d+$/.test(image?.src)) return;
    const img = document.createElement("img");
    if (inline) img.className = "doc-image";
    img.alt = image.alt || "";
    img.referrerPolicy = "no-referrer";
    img.decoding = "async";
    const known = image.width > 0 && image.height > 0;
    const width = known ? image.width : 640;
    const height = known ? image.height : 480;
    const scale = inline ? 1 : Math.min(1, 360 / Math.max(width, height));
    img.width = Math.max(1, Math.round(width * scale));
    img.height = Math.max(1, Math.round(height * scale));
    img.style.aspectRatio = width + " / " + height;
    parent.appendChild(img);
    if (imageObserver) {
      pendingImages.set(img, image);
      imageObserver.observe(img);
    } else if (image.src.startsWith("shiki-image:")) {
      requestAnimationFrame(() => {
        const rect = img.getBoundingClientRect();
        pendingImages.set(img, image);
        showVisibleImages([{ target: img, isIntersecting: true, intersectionRect: rect, boundingClientRect: rect }]);
      });
    } else {
      img.loading = "lazy";
      img.src = image.src;
    }
  }

  // Only render image sources the extension CSP permits (data:/https:/blob:).
  function isRenderableImageSrc(src) {
    return /^(data:image\/|https:\/\/|blob:)/i.test(String(src || "").trim());
  }

  // Preview a new avatar while Chrome acknowledges the local change.
  async function handleAvatarFile(fileList) {
    const file = fileList?.[0];
    if (!file || avatarInput?.disabled) return;
    if (avatarInput) avatarInput.disabled = true;
    const prior = appliedProfileImage;
    try {
      const result = await readImageFile(file, MAX_AVATAR_BYTES);
      if (!result) return showToast(t("imageReadFailed"));
      if (result.error === "too-large") return showToast(t("imageTooLarge"));
      applyProfileImage(result.dataUrl);
      if (globalThis.chrome?.storage?.local) await chrome.storage.local.set({ [PROFILE_STORAGE_KEY]: result.dataUrl });
      showToast(t("profileUpdated"));
    } catch {
      applyProfileImage(prior);
      showToast(t("preferenceFailed"));
    } finally {
      if (avatarInput) avatarInput.disabled = false;
    }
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

  function showToast(message, notice = "") {
    let toast = document.querySelector(".skin-toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.className = "skin-toast";
      toast.setAttribute("role", "status");
      document.body.appendChild(toast);
    }
    toast.dataset.notice = notice;
    toast.textContent = message;
    // force reflow so the transition replays on repeat failures
    void toast.offsetWidth;
    toast.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), 4200);
  }

  function finishStartup(limited = false) {
    if (startupComplete) return;
    startupComplete = true;
    window.clearTimeout(startupTimer);
    if (startupScreen) startupScreen.hidden = true;
    if (workspace) {
      workspace.inert = false;
      workspace.setAttribute("aria-busy", "false");
    }
    // Do not promote an older image the user only encounters after scrolling.
    requestAnimationFrame(() => requestAnimationFrame(() => { priorityImageChosen = true; }));
    if (limited) showToast(t("startupStillLoading"));
    if (!document.hidden && document.hasFocus() && !globalThis.ShikiLibrary?.covered()) promptLine?.focus({ preventScroll: true });
  }

  function applyStartupState(startup) {
    const streaming = startup?.status === "streaming";
    if (waitingForStreamEnd !== streaming) {
      waitingForStreamEnd = streaming;
      syncModelAvailability();
      syncEffortControl();
    }
    // Old content scripts can still send a useful first snapshot during an
    // extension update. New hosts explicitly gate on live readiness, not cache.
    if (!startup || streaming || startup.status === "ready" || startup.status === "limited") {
      finishStartup(startup?.status === "limited");
    }
  }

  function setModelSelectionPending(label = "") {
    pendingModelSelection = label;
    window.clearTimeout(modelSelectionTimer);
    if (label) {
      document.querySelector(".skin-toast")?.classList.remove("is-visible");
      // The host's bounded switch finishes within 12s. Recover the control if
      // its content script disappears without sending a terminal result.
      modelSelectionTimer = window.setTimeout(() => {
        pendingModelSelection = "";
        syncModelAvailability();
        showToast(t("modelSwitchUnconfirmed"));
      }, 14000);
    }
    syncModelAvailability();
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

  // Sidebar edits operate on the extension's local list only. Serialize writes
  // per collection and keep newer changes separate from in-flight snapshots.
  const sidebarWrites = new Map();
  const isAliasKey = key => key === ALIAS_KEY || key === LIBRARY_ALIAS_KEY;

  function setSidebarValue(key, value) {
    if (key === PINNED_KEY) pinnedIds = new Set(Array.isArray(value) ? value : []);
    if (key === HIDDEN_KEY) hiddenIds = new Set(Array.isArray(value) ? value : []);
    if (isAliasKey(key)) {
      const names = value && typeof value === "object" ? { ...value } : {};
      if (key === ALIAS_KEY) aliases = names;
      else libraryAliases = names;
    }
  }

  function mergeSidebarValue(key, value, changes) {
    if (isAliasKey(key)) {
      const next = { ...value };
      for (const [id, text] of changes) {
        if (text) next[id] = text;
        else delete next[id];
      }
      return next;
    }
    const next = new Set(value);
    for (const [id, on] of changes) {
      if (on) next.add(id);
      else next.delete(id);
    }
    return Array.from(next);
  }

  async function editSidebar(key, id, value) {
    if (!id) return;
    let queue = sidebarWrites.get(key);
    const idle = !queue;
    if (!queue) {
      const saved = isAliasKey(key) ? (key === ALIAS_KEY ? aliases : libraryAliases) : Array.from(key === PINNED_KEY ? pinnedIds : hiddenIds);
      queue = { saved, changes: new Map() };
      sidebarWrites.set(key, queue);
    }
    queue.changes.set(id, value);
    const preview = () => {
      setSidebarValue(key, mergeSidebarValue(key, queue.saved, queue.changes));
      renderConversations();
    };
    preview();
    if (!idle) return;
    const toast = document.querySelector(".skin-toast");
    if (toast?.textContent === t("preferenceFailed")) toast.classList.remove("is-visible");
    conversationList?.setAttribute("aria-busy", "true");
    const storage = globalThis.chrome?.storage?.local;
    while (queue.changes.size) {
      const batch = queue.changes;
      queue.changes = new Map();
      const next = mergeSidebarValue(key, queue.saved, batch);
      // Keep the in-flight change in the preview until its outcome is known.
      const previous = queue.saved;
      queue.saved = next;
      let slow = false;
      const timer = window.setTimeout(() => { slow = true; showToast(t("checkingPreference")); }, 1800);
      let failed = false;
      try {
        if (storage) await storage.set({ [key]: next });
        else localStorage.setItem(key, JSON.stringify(next));
      } catch {
        failed = true;
        queue.saved = previous;
      } finally {
        window.clearTimeout(timer);
      }
      if (storage && (slow || failed)) {
        try {
          const stored = await storage.get({ [key]: isAliasKey(key) ? {} : [] });
          queue.saved = stored[key];
          failed = JSON.stringify(queue.saved) !== JSON.stringify(next);
        } catch { /* keep the last confirmed collection */ }
      }
      if (slow) {
        const notice = document.querySelector(".skin-toast");
        if (notice?.textContent === t("checkingPreference")) notice.classList.remove("is-visible");
      }
      if (failed && Array.from(batch.keys()).some((id) => !queue.changes.has(id))) showToast(t("preferenceFailed"));
      preview();
    }
    sidebarWrites.delete(key);
    if (!sidebarWrites.size) conversationList?.setAttribute("aria-busy", "false");
  }

  function loadStored() {
    const defaults = {
      [PINNED_KEY]: [], [HIDDEN_KEY]: [], [ALIAS_KEY]: {}, [LIBRARY_ALIAS_KEY]: {}, [IMAGE_CONTROL_KEY]: "composer",
      [TIERS_KEY]: null, [LEGACY_CHATGPT_PRO_KEY]: false, [PLAN_MODE_KEY]: {}
    };
    const apply = (data) => {
      for (const key of [PINNED_KEY, HIDDEN_KEY, ALIAS_KEY, LIBRARY_ALIAS_KEY]) {
        if (!sidebarWrites.has(key)) setSidebarValue(key, data[key]);
      }
      const tiers = data[TIERS_KEY];
      hasExplicitTiers = !!tiers && typeof tiers === "object";
      applyTiers(hasExplicitTiers ? tiers : data[LEGACY_CHATGPT_PRO_KEY] === true ? { ChatGPT: "Pro" } : {});
      applyPlanModes(data[PLAN_MODE_KEY]);
      lastImageControl = normalizeImageControl(data[IMAGE_CONTROL_KEY]);
      applyImageControl(lastImageControl);
      renderConversations();
    };
    if (globalThis.chrome?.storage?.local) {
      try {
        chrome.storage.local.get(defaults, (result) => apply(chrome.runtime.lastError ? defaults : result || defaults));
      } catch { apply(defaults); }
      try {
        capabilityStorage?.get({ [CAPABILITIES_KEY]: {} }, (result) => {
          if (!chrome.runtime.lastError) applyDetectedCapabilities(result?.[CAPABILITIES_KEY]);
        });
      } catch { /* the parent still supplies live controls */ }
      return;
    }
    const read = (key, fallback) => {
      try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
      catch { return fallback; }
    };
    const values = Object.fromEntries(Object.entries(defaults).map(([key, fallback]) => [key, read(key, fallback)]));
    try { values[IMAGE_CONTROL_KEY] = localStorage.getItem(IMAGE_CONTROL_KEY); } catch { /* use default */ }
    apply(values);
    applyDetectedCapabilities(read(CAPABILITIES_KEY, {}));
  }

  function togglePin(id) {
    editSidebar(PINNED_KEY, id, !pinnedIds.has(id));
  }

  // A path such as / or /chat can exist on several providers. A legacy
  // public alias without a provider cannot be safely attributed to one site.
  const publicAliasId = id => currentProvider + ":" + id;
  function publicLabel(id) {
    const index = conversations.findIndex(item => item.id === id);
    return libraryAliases[publicAliasId(id)] || (index < 0 ? t("untitled") : t("documentNumber", [index + 1]));
  }

  function displayLabel(conversation) {
    const id = conversation.id;
    if (library.isPublic()) return publicLabel(id);
    return (id && aliases[id]) || conversation.label || conversation.title || "Conversation";
  }

  // "Remove from list" hides a chat from the Shiki sidebar only — it does NOT
  // delete the conversation on the underlying provider, so it's non-destructive
  // and reversible (by clearing the stored hidden set).
  function removeConversation(id) {
    editSidebar(HIDDEN_KEY, id, true);
  }

  // Inline rename: overlay a text field on top of the row. The overlay lives on
  // the (positioned) sidebar, not inside the row <button>, so we don't nest an
  // interactive field inside a button.
  function startRename(conversation, rowEl) {
    if (!conversationList || !rowEl) return;
    closeMenu();
    const aliasKey = library.isPublic() ? LIBRARY_ALIAS_KEY : ALIAS_KEY;
    const aliasId = library.isPublic() ? publicAliasId(conversation.id) : conversation.id;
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
      if (commit) editSidebar(aliasKey, aliasId, value.trim());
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
    const trigger = rowEl.querySelector('[data-action="conversation-menu"]') || document.activeElement;

    const pinned = pinnedIds.has(conversation.id);
    const menu = document.createElement("div");
    menu.className = "skin-menu row-menu";
    menu.setAttribute("role", "menu");
    menu.tabIndex = -1;
    menu.setAttribute("aria-label", trigger.getAttribute("aria-label") || t("moreOptions"));

    const addItem = (label, onSelect, danger) => {
      const option = document.createElement("button");
      option.type = "button";
      option.className = `skin-menu-item${danger ? " is-danger" : ""}`;
      option.setAttribute("role", "menuitem");
      option.tabIndex = -1;
      option.textContent = label;
      option.addEventListener("click", (event) => {
        event.stopPropagation();
        closeMenu(true);
        onSelect();
      });
      menu.appendChild(option);
    };

    addItem(t("rename"), () => startRename(conversation, rowEl));
    addItem(pinned ? t("unpin") : t("pin"), () => togglePin(conversation.id));
    addItem("Remove from list", () => removeConversation(conversation.id), true);

    // Portal outside the scrollable list so every action remains reachable.
    document.body.appendChild(menu);
    const anchor = rowEl.getBoundingClientRect();
    const bounds = menu.getBoundingClientRect();
    const scale = bounds.width / menu.offsetWidth || 1;
    const margin = 8;
    const left = Math.max(margin, Math.min(anchor.right - bounds.width, window.innerWidth - bounds.width - margin));
    const below = anchor.bottom + 4;
    const top = below + bounds.height <= window.innerHeight - margin
      ? below : Math.max(margin, anchor.top - bounds.height - 4);
    menu.style.left = `${left / scale}px`;
    menu.style.top = `${top / scale}px`;
    openMenuEl = menu;
    openMenuTrigger = trigger;
    trigger.setAttribute("aria-haspopup", "menu");
    trigger.setAttribute("aria-expanded", "true");
    menu.querySelector("button:not(:disabled)")?.focus({ preventScroll: true });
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
    // Keep a portaled row menu anchored to the same live row during background sync.
    if (openMenuEl?.classList.contains("row-menu")) return;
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
      empty.textContent = library.isPublic() ? t("noDocuments") : query ? "No chats found" : "No conversations yet";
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
      if (regular.length) addGroupLabel(library.isPublic() ? t("documents") : "Chats");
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
    const shownTitle = library.title() || (library.isPublic() ? publicLabel(next.id)
      : (next.id && aliases[next.id]) || next.title || next.label || t("conversationName"));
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

    if (!options.silent && next.id !== lastSyncedConversationId) {
      library.switching();
      renderedMessages = [];
      imageObserver?.disconnect();
      if (documentContent) documentContent.textContent = "";
      if (pendingSend) finishSend({ requestId: pendingSend.requestId, reason: "cancelled" });
      restoredSend = null;
      scrollToBottomOnLoad = true;
      pendingSwitchId = next.id;
      notifyHost("switch-conversation", { conversationId: next.id, conversation: next });
    }

    return next;
  }

  function applyHostState(state = {}) {
    const previousProvider = currentProvider;
    if (state.provider) currentProvider = state.provider;
    if (state.nativeFeatures !== undefined || previousProvider !== currentProvider) syncNativeFeatures(state.nativeFeatures);
    let hostSnapshot = null;
    if (state.capabilities && typeof state.capabilities === "object") {
      const accepted = ADAPTERS?.sanitizeCapabilitySnapshot
        ? ADAPTERS.sanitizeCapabilitySnapshot(currentProvider, state.capabilities, EXTENSION_VERSION, true)
        : state.capabilities;
      hostSnapshot = accepted;
      if (currentProvider === "ChatGPT" && accepted && openMenuEl) {
        const prev = capabilitiesFor();
        const lostOption = prev?.models?.some((label) => ADAPTERS.liveOnlyModel(currentProvider, label) && !accepted.models.includes(label));
        const persistentChanged = prev?.toggleStates?.["Persistent mode"] !== accepted.toggleStates?.["Persistent mode"];
        if ((openMenuTrigger === modelButton && lostOption)
          || (persistentChanged && (openMenuTrigger === effortButton || openMenuTrigger === nativeFeaturesButton))) closeMenu(true);
      }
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
      const label = state.model.label || state.model.id || currentModelLabel() || "ChatGPT";
      updateSelector(modelButton, label, "modelId", state.model.id || normLabel(label).replace(/[^a-z0-9.]+/g, "-"));
    }

    // Model changes discard the previous model's effort observation. A fresh
    // native reading below takes precedence over the catalog's default.
    const modelLabelNow = currentModelLabel();
    if (modelLabelNow !== lastModelLabel || previousProvider !== currentProvider) {
      const entry = findModelEntry(currentProvider, modelLabelNow);
      observedEffort = null;
      currentEffortLabel = defaultEffortFor(entry);
      resetToggleStates(entry);
      lastModelLabel = modelLabelNow;
    }
    if (state.effort?.label) {
      const incoming = String(state.effort.label);
      const canonical = ADAPTERS?.recognizeEfforts?.(currentProvider, [incoming])[0] || incoming;
      const available = effortItemsFor(currentModelEntry()).find((item) => normLabel(item) === normLabel(canonical)) || canonical;
      if (!togglesFor(currentModelEntry()).includes(available)) {
        observedEffort = { provider: currentProvider, model: modelLabelNow, label: available };
        currentEffortLabel = available;
      }
    }
    syncEffortControl(hostSnapshot);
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
      imageObserver?.disconnect();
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
      imageObserver?.disconnect();
      if (documentContent) documentContent.textContent = "";
      globalThis.ShikiLibrary?.openDocument(currentProvider, incomingId, state.historyTraversal);
      lastSyncedConversationId = incomingId;
      restoredSend = null;
      scrollToBottomOnLoad = true;
      pendingSwitchId = "";
    }

    if (hostCaughtUp && state.conversation) globalThis.ShikiLibrary?.rememberTitle(state.conversation.title);
    if (Array.isArray(state.messages) && hostCaughtUp) {
      if (globalThis.ShikiLibrary) globalThis.ShikiLibrary.updateMessages(state.messages, !!state.generating, state.replyComplete);
      else renderDocumentContent(state.messages);
    }

    if (hostCaughtUp) {
      selectConversation(state.conversation || state.activeConversationId || activeConversationId, { silent: true });
    } else {
      renderConversations(conversations, pendingSwitchId || state.activeConversationId || state.conversation?.id || activeConversationId);
    }

    reflectGenerating(!!state.generating);
    applyStartupState(state.startup);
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
        appendTranscriptImage(wrap, block, true);
      } else {
        const p = document.createElement("p");
        p.dataset.author = role;
        appendInlineRuns(p, block.runs);
        wrap.appendChild(p);
      }
    });
  }

  // Preserve the full structure and inline marks: formatting, link targets and
  // same-length image changes can all arrive before the visible text changes.
  function blocksFingerprint(blocks) {
    return blocks && blocks.length ? JSON.stringify(blocks) : "";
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
    images.forEach((image) => appendTranscriptImage(gallery, image));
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
        // At the quote-depth limit, consume remaining markers as literal text
        // instead of leaving the same line unhandled on every outer pass.
        && !(depth < 6 && /^\s{0,3}>/.test(lines[i]))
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
    if (streamingCaret && wrap.contains(streamingCaret)) {
      streamingCaretAnimationTime = streamingCaret.getAnimations?.()[0]?.currentTime ?? null;
      streamingCaret.remove();
    }
    wrap.textContent = "";
    wrap.removeAttribute?.("data-expanded");
    wrap.classList?.remove?.("folded-turn", "current-cell");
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

  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

  // Ease scroll correction after prepending so the viewport doesn't snap abruptly.
  function smoothScrollBy(scroller, delta, onDone) {
    if (!scroller || !delta) {
      onDone?.();
      return;
    }
    if (reducedMotionQuery.matches || Math.abs(delta) < 3) {
      scroller.scrollTop += delta;
      onDone?.();
      return;
    }
    const start = scroller.scrollTop;
    const duration = Math.min(320, 100 + Math.abs(delta) * 0.12);
    const t0 = performance.now();
    (function frame(now) {
      // Honor changes made while this correction is already animating.
      const p = reducedMotionQuery.matches ? 1 : Math.min(1, (now - t0) / duration);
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
    globalThis.ShikiLibrary?.decorateRows(next);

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
      blockKey: ""
    });
  }

  // Follow the actual conversation, not blank space from the document's minimum
  // page height. Rectangles include CSS zoom; scroll offsets do not.
  function scrollToConversationEnd(scroller) {
    const tail = globalThis.ShikiLibrary?.tail() || document.querySelector(".composer");
    if (!scroller || !tail) return;
    const viewport = scroller.getBoundingClientRect();
    const scale = viewport.height / scroller.offsetHeight || 1;
    const delta = (tail.getBoundingClientRect().bottom - viewport.bottom) / scale + 32;
    scroller.scrollTop = Math.max(0, scroller.scrollTop + delta);
  }

  function nearBottom(scroller, threshold = 140) {
    const tail = globalThis.ShikiLibrary?.tail() || document.querySelector(".composer");
    if (tail) {
      const viewport = scroller.getBoundingClientRect();
      const scale = viewport.height / scroller.offsetHeight || 1;
      return tail.getBoundingClientRect().bottom - viewport.bottom < threshold * scale;
    }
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
        requestAnimationFrame(() => { scrollToConversationEnd(scroller); });
      }
    }
  }

  // A blinking caret trailing the streaming reply, placed at the end of the last
  // assistant turn while the model is actively emitting text.
  function updateStreamingCaret(active) {
    if (!documentContent) return;
    const last = documentContent.lastElementChild;
    if (!active || !last || last.dataset.author !== "assistant") {
      streamingCaret?.remove();
      streamingCaret = null;
      streamingCaretAnimationTime = null;
      return;
    }
    const tail = last.lastElementChild;
    const host = tail && tail !== streamingCaret ? tail : last;
    if (!streamingCaret) {
      streamingCaret = document.createElement("span");
      streamingCaret.className = "stream-caret";
      streamingCaret.setAttribute("aria-hidden", "true");
    }
    if (streamingCaret.parentElement !== host) {
      const animationTime = streamingCaretAnimationTime
        ?? streamingCaret.getAnimations?.()[0]?.currentTime;
      host.appendChild(streamingCaret);
      const animation = streamingCaret.getAnimations?.()[0];
      if (animation && typeof animationTime === "number") animation.currentTime = animationTime;
      streamingCaretAnimationTime = null;
    }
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
    const optimistic = !!pendingSend || Date.now() < optimisticThinkingUntil;
    const live = !globalThis.ShikiLibrary?.quiet();
    setThinking(live && (generating || optimistic) && !assistantReplying);
    updateStreamingCaret(live && generating && assistantReplying);
    if (!generating && assistantReplying) optimisticThinkingUntil = 0;
  }

  // Reconcile the transcript against host state instead of clearing + rebuilding
  // it on every sync. Unchanged messages are left in place, the streaming (last)
  // message is updated in place, and genuinely new messages fade in. This removes
  // the choppy full redraw while the model is responding.
  function sameRenderedMessage(a, b) {
    if (!a || !b || a.author !== b.author || a.text !== b.text || a.blockKey !== b.blockKey) return false;
    if (a.turnId && b.turnId && a.turnId !== b.turnId) return false;
    if (a.images === b.images) return true;
    return !!a.images && !!b.images && a.images.length === b.images.length
      && a.images.every((image, index) => {
        const other = b.images[index];
        return image.src === other.src && image.alt === other.alt && image.width === other.width
          && image.height === other.height && image.srcset === other.srcset;
      });
  }

  function messagesTailMatch(prev, next) {
    if (!prev.length || next.length <= prev.length) return false;
    const offset = next.length - prev.length;
    return prev.every((message, index) => sameRenderedMessage(message, next[index + offset]));
  }

  function renderDocumentContent(messages) {
    if (!documentContent) return;
    const scroller = document.querySelector(".editor-body");
    const next = (messages || []).slice(-200).map((message) => {
      const images = Array.isArray(message.images) && message.images.length ? message.images : null;
      return {
        author: message.author === "user" ? "user" : "assistant",
        text: message.text || "",
        turnId: message.turnId,
        blocks: Array.isArray(message.blocks) && message.blocks.length ? message.blocks : null,
        blockKey: Array.isArray(message.blocks) && message.blocks.length
          ? blocksFingerprint(message.blocks)
          : "",
        images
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
      while (common < max && sameRenderedMessage(renderedMessages[common], next[common])) common++;

      // Identical to what's shown → do nothing (kills the periodic flicker).
      if (common === renderedMessages.length && common === next.length) return;
      // Preserve only a pending user echo while the provider accepts the send.
      // A removed assistant turn is authoritative (for example, regeneration).
      const lastShown = renderedMessages[renderedMessages.length - 1];
      if (common === next.length && renderedMessages.length - next.length === 1
        && lastShown.author === "user" && Date.now() < optimisticThinkingUntil) return;
    }

    const stick = !forceRebuild && scroller ? nearBottom(scroller) : false;
    const hadContent = renderedMessages.length > 0;
    const nodes = documentContent.children;

    // When the 200-turn window advances, retain the overlapping DOM (including
    // loaded images and selection) only after checking the entire overlap.
    let dropped = 0;
    if (!forceRebuild && !common && next.length === 200 && renderedMessages.length >= next.length
      && nodes.length === renderedMessages.length) {
      const offset = renderedMessages.findIndex((item) => sameRenderedMessage(item, next[0]));
      if (offset > 0 && renderedMessages.length - offset <= next.length
        && renderedMessages.slice(offset).every((item, i) => sameRenderedMessage(item, next[i]))) {
        dropped = offset;
        common = renderedMessages.length - dropped;
        for (let i = 0; i < dropped; i++) {
          if (renderedMessages[i].images) releaseTranscriptImages(nodes[0]);
          nodes[0].remove();
        }
      }
    }

    for (let i = common; i < next.length; i++) {
      if (i < nodes.length) {
        // An earlier edit does not require rebuilding every following reply.
        if (!forceRebuild && sameRenderedMessage(renderedMessages[i + dropped], next[i])) continue;
        // Update in place — no remove/re-add, so streaming text doesn't flicker.
        if (renderedMessages[i + dropped]?.images) releaseTranscriptImages(nodes[i]);
        nodes[i].dataset.author = next[i].author;
        fillMessageNode(nodes[i], next[i].author, next[i]);
      } else {
        // New message: animate only after the first population (avoid a bulk fade
        // when the transcript first loads).
        documentContent.appendChild(buildMessageNode(next[i].author, next[i], hadContent));
      }
    }
    while (nodes.length > next.length) {
      if (renderedMessages[nodes.length - 1 + dropped]?.images) releaseTranscriptImages(documentContent.lastElementChild);
      documentContent.lastElementChild.remove();
    }

    renderedMessages = next;
    globalThis.ShikiLibrary?.decorateRows(next);
    if (scrollToBottomOnLoad && scroller) {
      scrollToConversationEnd(scroller);
      scrollToBottomOnLoad = false;
    } else if (stick && scroller) {
      scrollToConversationEnd(scroller);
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

  // A frame can be rebuilt between dispatch and the provider's receipt.
  // Persist only draft material, never timers, DOM references or retry actions.
  let otherComposers = [];
  const swapComposer = document.getElementById("swapComposer");

  function refreshComposers() {
    swapComposer.hidden = !otherComposers.length;
    swapComposer.textContent = t("switchDraft", [otherComposers.length]);
    swapComposer.setAttribute("aria-label", swapComposer.textContent);
  }

  function composerSnapshot() {
    const items = [{ text: promptLine.textContent, images: pendingAttachments,
      requestId: restoredSend?.text === promptLine.textContent ? restoredSend.requestId : null }, ...otherComposers];
    if (pendingSend && !pendingSend.annotation) {
      const { text, images, requestId } = pendingSend;
      items.push({ text, images, requestId });
    }
    return items;
  }

  function loadComposer({ text, images, requestId }) {
    promptLine.textContent = text;
    pendingAttachments = images;
    restoredSend = requestId ? { requestId, text, conversation: lastSyncedConversationId } : null;
    renderAttachments();
    refreshComposers();
  }

  function restoreComposers(items) {
    const drafts = items.filter(item => item.text || item.images.length);
    otherComposers = drafts.slice(1);
    if (drafts.length) loadComposer(drafts[0]);
    else refreshComposers();
  }

  swapComposer.onclick = () => {
    const next = otherComposers.shift();
    if (!next) return;
    const current = composerSnapshot()[0];
    if (current.text || current.images.length) otherComposers.push(current);
    loadComposer(next);
    promptLine.focus();
  };

  function clearSendNotice() {
    document.querySelector('.skin-toast[data-notice="send"]')?.classList.remove("is-visible");
  }

  function finishSend(message) {
    const draft = pendingSend;
    if (!draft && message.ok && restoredSend && restoredSend.requestId === message.requestId) {
      clearSendNotice();
      if (restoredSend.conversation === lastSyncedConversationId && !pendingAttachments.length
        && promptLine.textContent === restoredSend.text) promptLine.textContent = "";
      restoredSend = null;
      globalThis.ShikiLibrary?.rememberCover();
      if (message.reconciled) notifyHost("send-reconciled", { requestId: message.requestId });
      return;
    }
    if (!draft || message.requestId !== draft.requestId) {
      if (message.ok && otherComposers.some(item => item.requestId === message.requestId)) {
        if (!draft) clearSendNotice();
        otherComposers = otherComposers.filter(item => item.requestId !== message.requestId);
        refreshComposers();
        globalThis.ShikiLibrary?.rememberCover();
        if (message.reconciled) notifyHost("send-reconciled", { requestId: message.requestId });
        return;
      }
      if (message.ok && globalThis.ShikiLibrary?.acknowledge(message.requestId)) {
        if (!draft) clearSendNotice();
        notifyHost("send-reconciled", { requestId: message.requestId });
      }
      return;
    }
    clearSendNotice();
    pendingSend = null;
    window.clearTimeout(draft.timer);
    promptLine.setAttribute("aria-busy", "false");
    const label = thinkingEl?.querySelector(".doc-thinking-label");
    if (label) label.textContent = t("thinking");
    globalThis.ShikiLibrary?.sendResult(message);
    if (message.ok && !message.reconciled) {
      globalThis.ShikiLibrary?.rememberCover();
      return;
    }
    optimisticThinkingUntil = 0;
    reflectGenerating(false);
    if (draft.conversation !== lastSyncedConversationId || message.reason === "cancelled") return;
    if (draft.echo && documentContent?.lastElementChild === draft.echo && renderedMessages.at(-1) === draft.row) {
      if (draft.images.length) releaseTranscriptImages(draft.echo);
      draft.echo.remove();
      renderedMessages.pop();
    }
    // A retry that found the original turn only needs to remove its own echo.
    if (message.ok) return;
    const error = globalThis.ShikiLibrary?.isPublic() ? "checkDocument"
      : message.reason === "composer-not-found" ? "sendUnavailable" : "sendUnconfirmed";
    if (draft.annotation) {
      showToast(t(error), "send");
      return;
    }
    // Do not overwrite text or files staged while waiting for a slow host.
    const restore = !promptLine.textContent.trim() && !pendingAttachments.length;
    if (restore && message.reason === "send-failed" && !draft.images.length) {
      restoredSend = { requestId: draft.requestId, text: draft.text, conversation: draft.conversation };
    }
    if (restore) {
      promptLine.textContent = draft.text;
      pendingAttachments = draft.images;
      renderAttachments();
    } else {
      otherComposers.push({ text: draft.text, images: draft.images, requestId: draft.requestId });
      refreshComposers();
    }
    globalThis.ShikiLibrary?.rememberCover();
    showToast(t(error), "send");
  }

  function submitPrompt(annotation = "") {
    if (!promptLine || globalThis.ShikiLibrary?.covered()) return;
    if (pendingSend) return showToast(t("sending"), "send");
    if (chatSettingPending || (currentProvider === "ChatGPT" && pendingModelSelection)) {
      showToast(t("settingPending"));
      return;
    }
    const text = annotation || promptLine.textContent.replace(/\u200B/g, "").trim();
    const images = annotation ? [] : pendingAttachments.slice();
    if (!text && !images.length) return;
    clearSendNotice();
    restoredSend = null;
    const requestId = crypto.randomUUID();
    appendMessage("user", text, images);
    const preparation = globalThis.ShikiLibrary?.sent(requestId, text, !!annotation, renderedMessages.at(-1));
    const timeout = images.length ? 34000 : 9000;
    pendingSend = {
      requestId, text, images, annotation, conversation: lastSyncedConversationId,
      echo: documentContent?.lastElementChild, row: renderedMessages.at(-1),
      timer: window.setTimeout(() => finishSend({ requestId, reason: "send-failed" }), timeout)
    };
    promptLine.setAttribute("aria-busy", "true");
    if (!annotation) {
      promptLine.textContent = "";
      clearAttachments();
    }
    const label = thinkingEl?.querySelector(".doc-thinking-label");
    if (label) label.textContent = t("sending");
    optimisticThinkingUntil = Date.now() + 6000;
    sawGeneratingSignal = false;
    reflectGenerating(false);
    // A first comment needs its tab marker before a synchronous provider
    // navigation. Never dispatch a request cancelled during preparation.
    const dispatch = () => {
      if (pendingSend?.requestId !== requestId || pendingSend.conversation !== lastSyncedConversationId) return;
      notifyHost("submit-prompt", {
        requestId, text,
        images: images.map((att) => ({ name: att.name, type: att.type, dataUrl: att.dataUrl }))
      });
    };
    if (preparation) preparation.then(dispatch);
    else dispatch();
    return requestId;
  }

  function closeMenu(restoreFocus = false) {
    if (openMenuEl) {
      openMenuEl.remove();
      openMenuEl = null;
    }
    const trigger = openMenuTrigger;
    openMenuTrigger = null;
    if (trigger) {
      trigger.setAttribute("aria-expanded", "false");
      if (restoreFocus && trigger.isConnected) trigger.focus({ preventScroll: true });
    }
  }

  function visibleMenuButtons(menu) {
    return Array.from(menu.querySelectorAll("button:not(:disabled)"))
      .filter((button) => !button.closest("[hidden]"));
  }

  // `isChecked` is a predicate so a menu can mark several items independently
  // (e.g. a selected reasoning level plus an on/off thinking toggle).
  // `sections` is either a flat array of item strings, or an array of
  // { title, items, collapsed? } groups. Optional disclosure keeps older
  // models reachable without making the everyday picker a long scroll.
  function openMenu(align, sections, isChecked, onSelect) {
    const trigger = document.activeElement;
    closeMenu();
    if (!titleRow) return;
    const menu = document.createElement("div");
    menu.className = "skin-menu";
    menu.setAttribute("role", "menu");
    menu.tabIndex = -1;
    menu.setAttribute("aria-label", trigger.getAttribute("aria-label") || t("selectModel"));
    menu.style[align] = "0";
    const grouped = Array.isArray(sections) && sections.length
      && typeof sections[0] === "object" && sections[0] !== null && Array.isArray(sections[0].items)
      ? sections
      : [{ title: "", items: sections || [] }];
    const populated = grouped.filter((section) => section.items && section.items.length);
    if (!populated.length) return;
    populated.forEach((section, sectionIndex) => {
      let itemContainer = menu;
      if (section.collapsed) {
        const disclosure = document.createElement("button");
        disclosure.type = "button";
        disclosure.className = "skin-menu-item skin-menu-disclosure";
        disclosure.setAttribute("role", "menuitem");
        disclosure.setAttribute("aria-expanded", "false");
        disclosure.tabIndex = -1;
        const label = document.createElement("span");
        label.className = "skin-menu-item-label";
        label.textContent = section.title;
        disclosure.appendChild(label);
        const count = document.createElement("span");
        count.className = "skin-menu-item-status";
        count.textContent = String(section.items.length);
        disclosure.appendChild(count);
        itemContainer = document.createElement("div");
        itemContainer.className = "skin-menu-group";
        itemContainer.id = `skin-menu-section-${sectionIndex}`;
        itemContainer.setAttribute("role", "group");
        itemContainer.setAttribute("aria-label", section.title);
        itemContainer.hidden = true;
        disclosure.setAttribute("aria-controls", itemContainer.id);
        disclosure.addEventListener("click", (event) => {
          event.stopPropagation();
          itemContainer.hidden = !itemContainer.hidden;
          disclosure.setAttribute("aria-expanded", String(!itemContainer.hidden));
          disclosure.focus({ preventScroll: true });
          const revealTarget = itemContainer.hidden ? disclosure : itemContainer.firstElementChild || disclosure;
          revealTarget.scrollIntoView({ block: "nearest" });
        });
        menu.appendChild(disclosure);
        menu.appendChild(itemContainer);
      } else if (section.title && populated.length > 1) {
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
        option.setAttribute("role", "menuitemcheckbox");
        option.tabIndex = -1;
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
            closeMenu(true);
            onSelect(label);
          });
        }
        itemContainer.appendChild(option);
      });
    });
    titleRow.appendChild(menu);
    openMenuEl = menu;
    openMenuTrigger = trigger;
    trigger.setAttribute("aria-haspopup", "menu");
    trigger.setAttribute("aria-expanded", "true");
    const visibleOptions = visibleMenuButtons(menu);
    const selected = visibleOptions.find((button) => button.getAttribute("aria-checked") === "true");
    const initial = selected || visibleOptions[0] || menu;
    initial.focus({ preventScroll: true });
    initial.scrollIntoView({ block: "nearest" });
  }

  function nativeFeaturesFor(provider, features) {
    if (provider !== "ChatGPT" || !Array.isArray(features?.items)) return [];
    const labels = { health: "nativeHealth", dot: "nativeYourDot", interactive: "nativeInteractiveResponse",
      skydive: "nativeSkydive", persistent: "nativePersistent" };
    const seen = new Set();
    return features.items.flatMap((item) => {
      if (!Object.hasOwn(labels, item?.id) || seen.has(item.id)) return [];
      seen.add(item.id);
      // Interactive UI is a property of the current response, not a standing
      // entitlement. Never offer a stale response action on an empty thread.
      if (item.id === "interactive" && !(features.interactiveCount > 0 && item.available === true)) return [];
      return [{ id: item.id, label: t(labels[item.id]), available: item.available === true }];
    });
  }

  function syncNativeFeatures(features) {
    const items = nativeFeaturesFor(currentProvider, features);
    if (JSON.stringify(items) !== JSON.stringify(nativeFeatureItems)
      && openMenuEl?.classList.contains("native-features-menu")) closeMenu(true);
    nativeFeatureItems = items;
    if (nativeFeaturesButton) nativeFeaturesButton.hidden = !items.length;
    if (nativeFeaturesPlaceholder) nativeFeaturesPlaceholder.hidden = !!items.length;
  }

  function openNativeFeaturesMenu(trigger) {
    if (!trigger || !nativeFeatureItems.length) return;
    closeMenu();
    const menu = document.createElement("div");
    menu.className = "skin-menu native-features-menu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", t("nativeFeaturesMenu"));
    menu.tabIndex = -1;
    nativeFeatureItems.forEach((item) => {
      const option = document.createElement("button");
      option.type = "button";
      option.className = "skin-menu-item";
      option.setAttribute("role", "menuitem");
      option.tabIndex = -1;
      option.textContent = item.label;
      if (item.id === "persistent" && togglesFor(currentModelEntry()).includes("Persistent mode")) {
        option.setAttribute("role", "menuitemcheckbox");
        option.setAttribute("aria-checked", String(!!toggleStates.get("Persistent mode")));
      }
      option.disabled = !item.available || (item.id === "persistent" && !!chatSettingPending);
      option.title = t(item.available ? "nativeFeatureOpen" : "nativeFeatureUnavailable");
      option.addEventListener("click", (event) => {
        event.stopPropagation();
        // Recheck live availability in case a host update removed the feature
        // between the menu opening and this activation.
        if (!nativeFeatureItems.some((current) => current.id === item.id && current.available)) return;
        closeMenu(true);
        if (item.id === "persistent" && option.getAttribute("role") === "menuitemcheckbox") {
          const on = option.getAttribute("aria-checked") !== "true";
          selectChatSetting("Persistent mode", { name: "Persistent mode", on });
        } else {
          notifyHost("open-native-feature", { feature: item.id });
        }
      });
      menu.appendChild(option);
    });
    document.body.appendChild(menu);
    const anchor = trigger.getBoundingClientRect();
    const bounds = menu.getBoundingClientRect();
    const scale = bounds.width / menu.offsetWidth || 1;
    const margin = 8;
    const left = Math.max(margin, Math.min(anchor.left, window.innerWidth - bounds.width - margin));
    const below = anchor.bottom + 8;
    const top = below + bounds.height <= window.innerHeight - margin
      ? below : Math.max(margin, anchor.top - bounds.height - 8);
    menu.style.left = `${left / scale}px`;
    menu.style.top = `${top / scale}px`;
    openMenuEl = menu;
    openMenuTrigger = trigger;
    trigger.setAttribute("aria-expanded", "true");
    (menu.querySelector("button:not(:disabled)") || menu).focus({ preventScroll: true });
  }

  function showDesktopFeature(feature) {
    if (currentProvider !== "ChatGPT" || !["persistent", "skydive"].includes(feature)) return;
    const dialog = document.getElementById("desktop-feature");
    const persistent = feature === "persistent";
    dialog.querySelector("h2").textContent = t(persistent ? "nativePersistent" : "nativeSkydive");
    dialog.querySelector("p").textContent = t(persistent ? "desktopPersistentHelp" : "desktopSkydiveHelp");
    const link = dialog.querySelector("a");
    link.textContent = t(persistent ? "openDesktopSettings" : "openDesktopChat");
    // Public app destinations only. No thread ID, prompt or account data.
    link.href = persistent ? "codex://settings" : "codex://threads/new";
    closeMenu();
    if (!dialog.open) dialog.showModal();
  }

  function setChatSettingPending(pending) {
    chatSettingPending = pending;
    window.clearTimeout(chatSettingTimer);
    if (pending) {
      chatSettingTimer = window.setTimeout(() => {
        if (chatSettingPending !== pending) return;
        setChatSettingPending(null);
        // Do not replay an uncertain click. The next selection also reads
        // the native switch before deciding whether a press is necessary.
        notifyHost("discover-capabilities");
        showToast(t("toggleSwitchUnconfirmed", [pending.label]));
      }, 15000);
    }
    effortButton?.setAttribute("aria-busy", String(!!pending));
    syncEffortControl();
  }

  function selectChatSetting(label, toggle) {
    if (chatSettingPending || pendingModelSelection) return;
    const requestId = ++settingSequence;
    setChatSettingPending({ label, toggle, requestId });
    notifyHost("select-effort", { picked: label, toggle, requestId });
  }

  function hideDocsStyle() {
    // Every supported tab observes this shared preference and hides its frame.
    if (typeof chrome !== "undefined" && chrome.storage?.local) {
      chrome.storage.local.set({ [ENABLED_STORAGE_KEY]: false });
    } else {
      notifyHost("toggle-docs-style");
    }
  }

  function handleAction(control, event) {
    const action = control.dataset.action;

    if (action === "open-settings") {
      flash(control);
      // Open the real extension action popup, sharing its full settings and
      // storage-backed on/off control even while the disguise is hidden.
      if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
        chrome.runtime.sendMessage({ type: "open-settings" }).then((result) => {
          if (!result?.ok) showToast(t("openSettingsFailed"));
        }).catch(() => showToast(t("openSettingsFailed")));
      } else {
        showToast(t("openSettingsFailed"));
      }
      event.stopPropagation();
      return;
    }

    if (action === "native-features") {
      openNativeFeaturesMenu(control);
      event.stopPropagation();
      return;
    }

    if (action === "change-avatar") {
      if (avatarInput) avatarInput.click();
      event.stopPropagation();
      return;
    }

    if (action === "toggle-docs-style") {
      flash(control);
      hideDocsStyle();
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
      globalThis.ShikiLibrary?.switching(true);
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
      if (modelButton?.disabled) return;
      flash(control);
      const capabilities = capabilitiesFor();
      const config = PROVIDER_CONFIG[currentProvider] || PROVIDER_CONFIG.AI || {};
      const selectorKind = capabilities?.selectorKind || config.selectorKind || "model";
      if (selectorKind === "mode") {
        const modes = modesForMenu();
        // The closed control updates before the next full menu scan. Use
        // the toolbar's current reading when the user immediately reopens it.
        const active = modes.includes(currentEffortLabel) ? currentEffortLabel : capabilities?.activeMode;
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
      const confirmedModels = usingDetectedCapabilities() ? [current, ...(capabilities?.models || [])] : [];
      const groups = ADAPTERS?.groupModelChoices?.(currentProvider, labels, current, confirmedModels)
        || { current: labels, older: [] };
      openMenu("left", [
        { title: "", items: menuOptionSpecs(groups.current, "models", current) },
        { title: t("menuOlderModels"), collapsed: true, items: menuOptionSpecs(groups.older, "models", current) }
      ], (item) => normLabel(item) === normLabel(current), (label) => {
        if (pendingModelSelection || normLabel(label) === normLabel(current)) return;
        // The provider page is authoritative. Do not optimistically change the
        // label/reasoning state: if its menu has drifted or the model is gated,
        // Shiki must keep showing the model that is actually active.
        setModelSelectionPending(label);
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
      const persistent = toggles.includes("Persistent mode") && toggleStates.get("Persistent mode");
      const reasoning = persistent ? [] : effortsFor(entry).filter((label) => !modes.some((mode) => normLabel(mode) === normLabel(label)));
      openMenu(
        "right",
        [
          { title: t("menuModes"), items: menuOptionSpecs(modes, "modes", capabilitiesFor()?.activeMode || "") },
          { title: t("menuReasoning"), items: menuOptionSpecs(reasoning, "efforts", currentEffortLabel) },
          { title: t("menuFeatures"), items: menuOptionSpecs(toggles, "toggles") }
        ],
        (item) => (toggles.includes(item) ? !!toggleStates.get(item) : normLabel(item) === normLabel(currentEffortLabel)),
        (label) => {
          // The toggle flips independently; any other item sets the reasoning level.
          const isToggle = toggles.includes(label);
          if (currentProvider === "ChatGPT") {
            if (!isToggle && normLabel(label) === normLabel(currentEffortLabel)) return;
            selectChatSetting(label, isToggle ? { name: label, on: !toggleStates.get(label) } : null);
            return;
          }
          if (isToggle) {
            if (currentProvider === "DeepSeek") pendingToggles.set(label, ++settingSequence);
            toggleStates.set(label, !toggleStates.get(label));
          } else {
            if (normLabel(label) === normLabel(currentEffortLabel)) return;
            currentEffortLabel = label;
          }
          syncEffortControl();
          notifyHost("select-effort", {
            picked: label,
            label: currentEffortLabel,
            effortLevel: normLabel(currentEffortLabel),
            requestId: isToggle ? pendingToggles.get(label) : undefined,
            toggle: isToggle ? { name: label, on: toggleStates.get(label) } : null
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
      if (control === openMenuTrigger && control.dataset.action === "native-features") {
        closeMenu(true);
        event.stopPropagation();
        return;
      }
      if (openMenuEl && !openMenuEl.contains(control)) closeMenu();
      handleAction(control, event);
      return;
    }
    // Click outside an open menu (and not on its trigger) closes it.
    if (openMenuEl && !event.target.closest(".skin-menu")) {
      closeMenu();
    }
  });

  // A floating row menu should never linger away from its scrolled anchor.
  document.addEventListener("scroll", (event) => {
    if ((openMenuEl?.classList.contains("row-menu") || openMenuEl?.classList.contains("native-features-menu"))
      && !openMenuEl.contains(event.target)) closeMenu();
  }, true);
  window.addEventListener("resize", () => closeMenu());

  // Real <button> controls handle Enter/Space natively; the faux-button spans
  // (pin toggle, row menu) need it wired up explicitly for keyboard users.
  document.addEventListener("keydown", (event) => {
    if (openMenuEl && openMenuEl.contains(event.target)) {
      if (event.key === "Escape" || event.key === "Tab") {
        if (event.key === "Escape") event.preventDefault();
        closeMenu(true);
        return;
      }
      if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
        event.preventDefault();
        const options = visibleMenuButtons(openMenuEl);
        if (!options.length) return;
        const current = options.indexOf(document.activeElement);
        const next = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1
          : (current + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length;
        options[next].focus({ preventScroll: true });
        options[next].scrollIntoView({ block: "nearest" });
        return;
      }
    }
    if (event.key !== "Enter" && event.key !== " " && event.key !== "Spacebar") return;
    const control = event.target.closest('[data-action][role="button"]');
    if (!control) return;
    event.preventDefault();
    handleAction(control, event);
  });

  if (promptLine) {
    promptLine.addEventListener("input", () => {
      // An edit owns the draft, even when the user retypes the same words.
      if (restoredSend) restoredSend.text = null;
    });
    promptLine.addEventListener("keydown", (event) => {
      // Enter sends; Shift+Enter inserts a newline (chat convention).
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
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
      if (event.target.closest("button, [data-action], .document-transcript")) return;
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

  // Notes live in the extension frame. Explicit questions use the same
  // submission and confirmation path as the standard composer.
  const library = globalThis.ShikiLibrary;
  library.connect({
    notifyHost, closeMenu, showToast, submitPrompt, renderDocumentContent, reflectGenerating, finishStartup,
    refreshLabels() {
      if (editingId) conversationList.querySelector(".tab-rename-input")?.blur();
      lastConversationRenderKey = "";
      lastSelectedConversationKey = "";
      selectConversation(conversations.find((item) => item.id === activeConversationId)
        || { id: activeConversationId, title: library.currentTitle() }, { silent: true });
    },
    resumeDocument() {
      pendingSwitchId = "";
      notifyHost("ready");
    },
    resetDraft() {
      if (pendingSend) finishSend({ requestId: pendingSend.requestId, reason: "cancelled" });
      clearAttachments();
      promptLine.textContent = "";
      otherComposers = [];
      refreshComposers();
    },
    renderedRows: () => renderedMessages,
    conversationIds: () => conversations.map(item => item.id),
    composerSnapshot, restoreComposers,
    provider: () => currentProvider
  });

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

    if (message.requestId && (message.control === "effort" || message.feature === "persistent")) {
      if (currentProvider === "DeepSeek") {
        if (pendingToggles.get(message.label) !== message.requestId) return;
        if (message.type === "selection-result") pendingToggles.delete(message.label);
      } else if (chatSettingPending?.requestId !== message.requestId) return;
    }
    if (message.type === "host-state") {
      applyHostState(message.state);
    } else if (message.type === "refresh-title" && globalThis.ShikiLibrary) {
      globalThis.ShikiLibrary.refreshTitle();
    } else if (message.type === "privacy-key" && globalThis.ShikiLibrary) {
      globalThis.ShikiLibrary.toggleCover();
    } else if (message.type === "images-result") {
      applyImageBatch(message);
    } else if (message.type === "conversation-switch") {
      // Host-initiated switch: apply silently so we don't echo a user-action event back.
      selectConversation(message.conversation || message.conversationId, { silent: true });
    } else if (message.type === "submit-result") {
      finishSend(message);
    } else if (message.type === "selection-pending" && message.control === "model") {
      setModelSelectionPending(message.label || currentModelLabel());
    } else if (message.type === "selection-pending" && message.control === "effort" && currentProvider === "ChatGPT") {
      if (!chatSettingPending) setChatSettingPending({ label: message.label });
    } else if (message.type === "selection-result" && message.ok === false) {
      if (message.control === "effort" && currentProvider === "ChatGPT") setChatSettingPending(null);
      if (message.control === "model") setModelSelectionPending();
      if (message.reason === "cancelled") return;
      if (message.control === "model" && ADAPTERS?.liveOnlyModel?.(currentProvider, message.label)) {
        return showToast(t("modelSwitchUnconfirmed"));
      }
      if (message.reason === "persistent-locked") return showToast(t("persistentLocked"));
      if (message.reason === "setting-unconfirmed") return showToast(t("toggleSwitchUnconfirmed", [message.label]));
      if (message.reason === "toggle-rejected" && message.toggle && togglesFor(currentModelEntry()).includes(message.toggle.name)) {
        toggleStates.set(message.toggle.name, message.toggle.on);
        syncEffortControl();
        showToast(t("toggleSwitchUnconfirmed", [message.toggle.name]));
        return;
      }
      const name = message.control === "effort" ? "reasoning option"
        : message.control === "surface" ? "surface switcher" : "model";
      if (message.reason === "option-not-found" && (message.control === "model" || message.control === "effort")) {
        rejectedSelections.add(selectionFailureKey(message.control, message.label || name));
      }
      showToast(message.reason === "scan-pending" ? t("startupStillLoading")
        : message.reason === "selection-rejected" ? t("modelSwitchUnconfirmed")
        : message.reason === "selector-not-found" ? t("nativeControlUnavailable")
        : t("nativeOptionUnavailable", [message.label || name, currentProvider]));
    } else if (message.type === "selection-result" && message.ok === true) {
      if (message.control === "effort" && currentProvider === "ChatGPT") {
        if (typeof message.on === "boolean") toggleStates.set(message.label, message.on);
        setChatSettingPending(null);
      }
      if (message.control === "model") setModelSelectionPending();
      rejectedSelections.delete(selectionFailureKey(message.control, message.label || ""));
      document.querySelector(".skin-toast")?.classList.remove("is-visible");
    } else if (message.type === "native-feature-result" && message.ok === false) {
      if (message.feature === "persistent") setChatSettingPending(null);
      if (["skydive", "persistent"].includes(message.feature) && message.reason === "not-available") return showDesktopFeature(message.feature);
      showToast(t("nativeFeatureUnavailable"));
    } else if (message.type === "voice-result" && message.ok === false) {
      showToast(`${currentProvider} voice mode isn't available in this browser or plan.`);
    }
  });

  window.addEventListener("load", () => {
    loadStored();
    renderConversations(conversations, activeConversationId);
    // Initialise reasoning state for the default model before any host sync.
    lastModelLabel = currentModelLabel();
    currentEffortLabel = defaultEffortFor(currentModelEntry());
    if (!lastAppliedToggleStateAt) resetToggleStates(currentModelEntry());
    syncEffortControl();
    syncModelAvailability();
    if (!window.parent || window.parent === window) finishStartup();
    else if (!startupComplete) startupTimer = window.setTimeout(() => finishStartup(true), 9000);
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
        for (const key of [PINNED_KEY, HIDDEN_KEY, ALIAS_KEY, LIBRARY_ALIAS_KEY]) {
          if (!changes[key] || sidebarWrites.has(key)) continue;
          setSidebarValue(key, changes[key].newValue);
          renderConversations();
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
