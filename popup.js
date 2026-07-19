const PROFILE_KEY = "shikiProfileImage";
const STORAGE_KEY = "shikiDocsSkinEnabled";
const RICH_KEY = "shikiRichFormatting";
const IMAGE_CONTROL_KEY = "shikiImageControl";
const TIERS_KEY = "shikiProviderTiers";
const PLAN_MODE_KEY = "shikiProviderPlanModes";
const CAPABILITIES_KEY = "shikiDetectedCapabilities";
const ADAPTERS = globalThis.ShikiProviderAdapters || null;
const EXTENSION_VERSION = chrome.runtime.getManifest().version;
// Pre-1.3 single ChatGPT-Pro boolean; read once as a migration default.
const LEGACY_CHATGPT_PRO_KEY = "shikiChatgptPro";
const t = globalThis.ShikiI18n?.t || ((key) => key);
// Capability snapshots are session-scoped performance hints; preferences stay
// in storage.local (see content.js).
const capabilityStorage = chrome.storage.session || chrome.storage.local;
// Subscription tiers per provider, lowest → highest. Mirrors PROVIDER_TIERS in
// skin.js; each button cycles through its provider's ladder.
const PROVIDER_TIERS = Object.fromEntries(
  Object.entries(globalThis.ShikiProviderAdapters?.PROVIDERS || {})
    .filter(([provider]) => provider !== "AI")
    .map(([provider, config]) => [provider, config.tiers || ["Free"]])
);
const MAX_AVATAR_BYTES = 1024 * 1024;

function renderProviderPlans() {
  const container = document.getElementById("providerPlans");
  if (!container) return;
  Object.keys(PROVIDER_TIERS).forEach((provider) => {
    const row = document.createElement("div");
    row.className = "row";

    const copy = document.createElement("span");
    copy.className = "plan-copy";
    const label = document.createElement("span");
    label.textContent = t("providerPlanLabel", [provider]);
    const detected = document.createElement("span");
    detected.className = "detected";
    detected.dataset.detectedProvider = provider;
    detected.textContent = t("openSiteToDetect");
    copy.append(label, detected);

    const button = document.createElement("button");
    button.id = `tier${provider.replace(/[^a-z0-9]/gi, "")}`;
    button.type = "button";
    button.className = "pill secondary";
    button.dataset.provider = provider;
    button.textContent = t("auto");
    button.setAttribute("aria-label", t("providerPlanLabel", [provider]));
    row.append(copy, button);
    container.append(row);
  });
}

renderProviderPlans();

const versionEl = document.getElementById("version");
const providerChip = document.getElementById("providerChip");
const toggleButton = document.getElementById("toggle");
const toggleState = document.getElementById("toggleState");
const syncButton = document.getElementById("sync");
const scanStatus = document.getElementById("scanStatus");
const freshnessEl = document.getElementById("freshness");
const dProvider = document.getElementById("dProvider");
const dPlan = document.getElementById("dPlan");
const dModelLabel = document.getElementById("dModelLabel");
const dModel = document.getElementById("dModel");
const dControls = document.getElementById("dControls");
const planExplain = document.getElementById("planExplain");
const cacheNote = document.getElementById("cacheNote");
const formattingButton = document.getElementById("formatting");
const imageControlButton = document.getElementById("imageControl");
const tierButtons = Array.from(document.querySelectorAll("button[data-provider]"));
const status = document.getElementById("status");
const pickAvatarButton = document.getElementById("pickAvatar");
const resetAvatarButton = document.getElementById("resetAvatar");
const avatarFileInput = document.getElementById("avatarFile");
const avatarPreview = document.getElementById("avatarPreview");

if (versionEl) versionEl.textContent = `v${EXTENSION_VERSION}`;
if (freshnessEl) freshnessEl.textContent = t("popupFreshDetecting");
if (providerChip) providerChip.textContent = t("popupNoProvider");

async function activeTab() {
  // Chrome can expose the action popup as the "current window", which contains
  // no tabs. Prefer the last focused browser window, then choose the most recent
  // supported active tab across normal windows as a defensive fallback.
  const queries = [
    { active: true, lastFocusedWindow: true },
    { active: true }
  ];
  for (const query of queries) {
    const tabs = await chrome.tabs.query(query);
    const supported = tabs
      .filter((tab) => {
        try {
          return ADAPTERS?.providerForHost?.(new URL(tab.url || "").hostname) !== "AI";
        } catch {
          return false;
        }
      })
      .sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
    if (supported[0]) return supported[0];
  }
  return null;
}

async function sendToActiveTab(message) {
  const tab = await activeTab();
  if (!tab?.id) throw new Error("No active tab");
  return chrome.tabs.sendMessage(tab.id, message);
}

function setStatus(message) {
  status.textContent = message;
}

function setScanStatus(message, kind) {
  if (!scanStatus) return;
  scanStatus.textContent = message || "";
  scanStatus.classList.toggle("is-ok", kind === "ok");
  scanStatus.classList.toggle("is-error", kind === "error");
}

// ---- Detection card ---------------------------------------------------------

function setFreshness(kind, label) {
  if (!freshnessEl) return;
  freshnessEl.textContent = label;
  freshnessEl.className = `freshness${kind ? ` is-${kind}` : ""}`;
}

function describeControls(capabilities) {
  const availability = ADAPTERS?.availabilityFor ? ADAPTERS.availabilityFor(capabilities) : "unknown";
  if (availability === "confirmed") {
    const config = ADAPTERS?.PROVIDERS?.[capabilities?.provider] || {};
    const incompleteSecondary = ((config.effortLabels || []).length > 0 && capabilities.effortsVerified !== true)
      || ((config.toggles || []).length > 0 && capabilities.togglesVerified !== true)
      || ((config.modes || []).length > 0 && capabilities.modesVerified !== true);
    return incompleteSecondary ? t("popupControlsUncertain") : t("popupControlsFound");
  }
  if (availability === "uncertain") return t("popupControlsUncertain");
  if (availability === "unavailable") return t("popupControlsNotFound");
  return t("popupControlsUnknown");
}

function renderDetection(page, diagnostics) {
  const capabilities = page?.capabilities || null;
  const provider = page?.provider || capabilities?.provider || "";

  if (providerChip) {
    providerChip.textContent = provider || t("popupNoProvider");
    providerChip.classList.toggle("is-idle", !provider);
  }
  // Show the active product surface (ChatGPT Chat/Work, Claude Chat/Cowork)
  // when the provider exposes a surface switcher.
  const surface = capabilities?.activeSurface || "";
  if (dProvider) dProvider.textContent = provider ? (surface ? `${provider} · ${surface}` : provider) : "—";

  const plan = capabilities?.plan;
  if (dPlan) dPlan.textContent = plan?.label || "—";
  if (planExplain) {
    const lowConfidence = plan && plan.confidence !== "high";
    planExplain.hidden = !lowConfidence;
    if (lowConfidence) {
      planExplain.textContent = plan.label === "Not shown on page"
        ? t("popupPlanUnknownExplain")
        : t("popupPlanInferredExplain", [plan.label]);
    }
  }

  const selectorKind = capabilities?.selectorKind || "model";
  if (dModelLabel) dModelLabel.textContent = selectorKind === "mode" ? t("popupMode") : t("popupModel");
  if (dModel) {
    const mode = page?.effort?.label || capabilities?.activeMode || "";
    const model = page?.model?.label || "";
    dModel.textContent = selectorKind === "mode"
      ? (mode || model || "—")
      : [model, mode && mode !== model ? mode : ""].filter(Boolean).join(" · ") || "—";
  }
  if (dControls) {
    if (!capabilities) {
      dControls.textContent = "—";
      dControls.removeAttribute("title");
    } else {
      const counts = [];
      const primary = selectorKind === "mode" ? (capabilities.modes || []) : (capabilities.models || []);
      if (primary.length) counts.push(`${primary.length} ${selectorKind === "mode" ? t("menuModes") : dModelLabel?.textContent || t("popupModel")}`);
      if ((capabilities.efforts || []).length) counts.push(`${capabilities.efforts.length} ${t("menuReasoning")}`);
      if ((capabilities.toggles || []).length) counts.push(`${capabilities.toggles.length} ${t("menuFeatures")}`);
      dControls.textContent = [describeControls(capabilities), ...counts].join(" · ");
      const inventory = [
        ...(capabilities.models || []),
        ...(capabilities.modes || []),
        ...(capabilities.efforts || []),
        ...(capabilities.toggles || [])
      ];
      if (inventory.length) dControls.title = inventory.join(" · ");
      else dControls.removeAttribute("title");
    }
  }

  if (diagnostics && diagnostics.routeSupported === false) {
    setFreshness("unsupported", t("popupFreshUnsupported"));
    setScanStatus(t("popupUnsupportedRoute"));
    return;
  }
  if (!capabilities || capabilities.scanned !== true) {
    setFreshness("", t("popupFreshDetecting"));
    return;
  }
  const ttl = diagnostics?.capabilityTtlMs || 5 * 60 * 1000;
  const freshness = ADAPTERS?.freshnessFor ? ADAPTERS.freshnessFor(capabilities, ttl) : "live";
  if (freshness === "live") setFreshness("live", t("popupFreshLive"));
  else if (freshness === "stale") setFreshness("stale", t("popupFreshStale"));
  else setFreshness("", t("popupFreshDetecting"));
}

function renderCacheNote(diagnostics) {
  if (!cacheNote) return;
  if (!diagnostics?.cache) {
    cacheNote.textContent = "";
    return;
  }
  const cache = diagnostics.cache;
  const parts = [
    t("popupCacheNote", [String(cache.hits || 0), String(cache.misses || 0), String(cache.invalidations || 0)])
  ];
  if (diagnostics.capabilityAgeMs != null) {
    parts.push(t("popupCacheAge", [String(Math.round(diagnostics.capabilityAgeMs / 1000))]));
  }
  cacheNote.textContent = parts.join(" · ");
}

let detectionRequested = false;

async function refreshDetection() {
  detectionRequested = true;
  try {
    const response = await sendToActiveTab({ type: "SHIKI_GET_STATE" });
    renderDetection(response?.page, response?.diagnostics);
    renderCacheNote(response?.diagnostics);
  } catch {
    if (providerChip) {
      providerChip.textContent = t("popupNoProvider");
      providerChip.classList.add("is-idle");
    }
    setFreshness("", "—");
    setScanStatus(t("popupNoTab"));
  }
}

refreshDetection();

// ---- Primary Docs-style switch ---------------------------------------------

function reflectEnabled(enabled) {
  if (!toggleButton) return;
  toggleButton.setAttribute("aria-checked", String(enabled));
  if (toggleState) toggleState.textContent = enabled ? t("docsEnabled") : t("docsHidden");
}

toggleButton.addEventListener("click", async () => {
  try {
    const current = await chrome.storage.local.get({ [STORAGE_KEY]: true });
    const enabled = !Boolean(current[STORAGE_KEY]);
    await chrome.storage.local.set({ [STORAGE_KEY]: enabled });
    reflectEnabled(enabled);
    setStatus(enabled ? t("docsEnabled") : t("docsHidden"));
  } catch {
    setStatus(t("nothingToSync"));
  }
});

chrome.storage.local.get({ [STORAGE_KEY]: true }, (result) => {
  reflectEnabled(result[STORAGE_KEY] !== false);
});

// ---- Rescan -----------------------------------------------------------------

syncButton.addEventListener("click", async () => {
  syncButton.disabled = true;
  setScanStatus(t("popupScanning"));
  try {
    const response = await sendToActiveTab({ type: "SHIKI_REFRESH_CAPABILITIES" });
    if (response?.capabilities) {
      renderDetection(response.page || { capabilities: response.capabilities, provider: response.capabilities.provider }, response.diagnostics);
      renderCacheNote(response.diagnostics);
      setScanStatus(t("popupScanDone"), "ok");
    } else if (response?.diagnostics?.routeSupported === false) {
      renderDetection(null, response.diagnostics);
    } else {
      setScanStatus(t("popupScanFailed"), "error");
    }
  } catch {
    setScanStatus(t("popupScanFailed"), "error");
  } finally {
    syncButton.disabled = false;
  }
});

// ---- Preferences ------------------------------------------------------------

function reflectFormatting(on) {
  formattingButton.textContent = on ? t("on") : t("off");
  formattingButton.setAttribute("aria-checked", String(on));
}

chrome.storage.local.get({ [RICH_KEY]: true }, (result) => {
  reflectFormatting(result[RICH_KEY] !== false);
});

formattingButton.addEventListener("click", () => {
  chrome.storage.local.get({ [RICH_KEY]: true }, (result) => {
    const next = result[RICH_KEY] === false; // flip current value
    chrome.storage.local.set({ [RICH_KEY]: next }, () => {
      reflectFormatting(next);
      setStatus(next ? t("richFormattingOn") : t("richFormattingOff"));
      refreshActiveTab();
    });
  });
});

function reflectImageControl(mode) {
  imageControlButton.textContent = normalizeImageControl(mode) === "insert" ? t("insert") : t("composer");
}

function normalizeImageControl(mode) {
  return mode === "insert" || mode === "toolbar" ? "insert" : "composer";
}

chrome.storage.local.get({ [IMAGE_CONTROL_KEY]: "composer" }, (result) => {
  reflectImageControl(result[IMAGE_CONTROL_KEY]);
});

imageControlButton.addEventListener("click", () => {
  chrome.storage.local.get({ [IMAGE_CONTROL_KEY]: "composer" }, (result) => {
    const current = normalizeImageControl(result[IMAGE_CONTROL_KEY]);
    const next = current === "insert" ? "composer" : "insert";
    chrome.storage.local.set({ [IMAGE_CONTROL_KEY]: next }, () => {
      reflectImageControl(next);
      setStatus(next === "insert" ? t("useInsertImages") : t("imageButtonComposer"));
      refreshActiveTab();
    });
  });
});

// ---- Provider plan overrides (diagnostics section) --------------------------

// Coerce whatever is stored into a full { provider: tier } map, falling back to
// each provider's lowest tier. The legacy ChatGPT-Pro boolean is honoured only
// while no explicit tier selection exists yet.
function normalizeTiers(stored, legacyPro) {
  const tiers = {};
  Object.keys(PROVIDER_TIERS).forEach((provider) => {
    const options = PROVIDER_TIERS[provider];
    const raw = stored && typeof stored === "object" ? String(stored[provider] || "") : "";
    tiers[provider] = options.find((tier) => tier.toLowerCase() === raw.toLowerCase()) || options[0];
  });
  if ((!stored || typeof stored !== "object") && legacyPro) tiers.ChatGPT = "Pro";
  return tiers;
}

function normalizePlanModes(stored) {
  const modes = {};
  Object.keys(PROVIDER_TIERS).forEach((provider) => {
    const options = ["Auto", ...PROVIDER_TIERS[provider]];
    const raw = stored && typeof stored === "object" ? String(stored[provider] || "Auto") : "Auto";
    modes[provider] = options.find((mode) => mode.toLowerCase() === raw.toLowerCase()) || "Auto";
  });
  return modes;
}

function reflectPlans(tiers, modes, capabilities) {
  tierButtons.forEach((button) => {
    const provider = button.dataset.provider;
    const mode = modes[provider] || "Auto";
    const detected = capabilities?.[provider]?.plan?.label || t("openSiteToDetect");
    button.textContent = mode === "Auto" ? t("auto") : (tiers[provider] || mode);
    button.setAttribute("aria-label", `${t("providerPlanLabel", [provider])}: ${button.textContent}. ${t("detectedValue", [detected])}.`);
    const detail = document.querySelector(`[data-detected-provider="${provider}"]`);
    if (detail) detail.textContent = t("detectedValue", [detected]);
  });
}

function sanitizeCapabilities(capabilities) {
  const sanitized = {};
  if (!capabilities || typeof capabilities !== "object") return sanitized;
  Object.entries(capabilities).forEach(([provider, snapshot]) => {
    const accepted = ADAPTERS?.sanitizeCapabilitySnapshot
      ? ADAPTERS.sanitizeCapabilitySnapshot(provider, snapshot, EXTENSION_VERSION)
      : snapshot;
    if (accepted) sanitized[provider] = accepted;
  });
  return sanitized;
}

function loadPlanState(done) {
  chrome.storage.local.get({ [TIERS_KEY]: null, [LEGACY_CHATGPT_PRO_KEY]: false, [PLAN_MODE_KEY]: {} }, (local) => {
    capabilityStorage.get({ [CAPABILITIES_KEY]: {} }, (session) => {
      done(local, sanitizeCapabilities(session[CAPABILITIES_KEY]));
    });
  });
}

loadPlanState((local, capabilities) => {
  const tiers = normalizeTiers(local[TIERS_KEY], local[LEGACY_CHATGPT_PRO_KEY] === true);
  const modes = normalizePlanModes(local[PLAN_MODE_KEY]);
  reflectPlans(tiers, modes, capabilities);
  // One-time migration from the old ChatGPT-Pro toggle to explicit tiers.
  if (!local[TIERS_KEY] || typeof local[TIERS_KEY] !== "object") {
    chrome.storage.local.set({ [TIERS_KEY]: tiers });
  }
  if (!local[PLAN_MODE_KEY] || typeof local[PLAN_MODE_KEY] !== "object") {
    chrome.storage.local.set({ [PLAN_MODE_KEY]: modes });
  }
});

tierButtons.forEach((button) => {
  button.addEventListener("click", () => {
    const provider = button.dataset.provider;
    const options = ["Auto", ...(PROVIDER_TIERS[provider] || [])];
    if (options.length < 2) return;
    loadPlanState((local, capabilities) => {
      const tiers = normalizeTiers(local[TIERS_KEY], local[LEGACY_CHATGPT_PRO_KEY] === true);
      const modes = normalizePlanModes(local[PLAN_MODE_KEY]);
      const next = options[(options.indexOf(modes[provider]) + 1) % options.length];
      modes[provider] = next;
      if (next !== "Auto") tiers[provider] = next;
      chrome.storage.local.set({ [TIERS_KEY]: tiers, [PLAN_MODE_KEY]: modes }, () => {
        reflectPlans(tiers, modes, capabilities);
        setStatus(next === "Auto" ? t("providerAutoControls", [provider]) : t("providerFallback", [provider, next]));
        refreshActiveTab();
      });
    });
  });
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" && area !== "session") return;
  if (changes[STORAGE_KEY] && area === "local") {
    reflectEnabled(changes[STORAGE_KEY].newValue !== false);
  }
  if (!changes[CAPABILITIES_KEY] && !changes[PLAN_MODE_KEY] && !changes[TIERS_KEY]) return;
  loadPlanState((local, capabilities) => {
    reflectPlans(
      normalizeTiers(local[TIERS_KEY], local[LEGACY_CHATGPT_PRO_KEY] === true),
      normalizePlanModes(local[PLAN_MODE_KEY]),
      capabilities
    );
  });
  if (changes[CAPABILITIES_KEY] && detectionRequested) refreshDetection();
});

// ---- Profile picture --------------------------------------------------------

function showAvatarPreview(url) {
  avatarPreview.style.backgroundImage = url && /^data:image\//i.test(url) ? `url("${url}")` : "";
}

async function refreshActiveTab() {
  // Storage already changed; nudge the active tab to re-render immediately.
  try {
    await sendToActiveTab({ type: "SHIKI_SYNC" });
  } catch {
    /* no supported tab open — content scripts pick it up via storage.onChanged */
  }
}

chrome.storage.local.get({ [PROFILE_KEY]: "" }, (result) => {
  showAvatarPreview(result[PROFILE_KEY] || "");
});

pickAvatarButton.addEventListener("click", () => avatarFileInput.click());

avatarFileInput.addEventListener("change", () => {
  const file = avatarFileInput.files && avatarFileInput.files[0];
  avatarFileInput.value = "";
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    setStatus(t("chooseImage"));
    return;
  }
  if (file.size > MAX_AVATAR_BYTES) {
    setStatus(t("imageTooLarge"));
    return;
  }

  const reader = new FileReader();
  reader.onload = () => {
    const dataUrl = String(reader.result || "");
    if (!/^data:image\//i.test(dataUrl)) {
      setStatus(t("imageReadFailed"));
      return;
    }
    chrome.storage.local.set({ [PROFILE_KEY]: dataUrl }, () => {
      showAvatarPreview(dataUrl);
      setStatus(t("profileUpdated"));
      refreshActiveTab();
    });
  };
  reader.onerror = () => setStatus(t("imageReadFailed"));
  reader.readAsDataURL(file);
});

resetAvatarButton.addEventListener("click", () => {
  chrome.storage.local.set({ [PROFILE_KEY]: "" }, () => {
    showAvatarPreview("");
    setStatus(t("profileReset"));
    refreshActiveTab();
  });
});
