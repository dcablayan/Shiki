const PROFILE_KEY = "shikiProfileImage";
const PROFILE_NAME_KEY = "shikiProfileName";
const PROFILE_FOCUS_KEY = "shikiOpenProfileSettings";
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
const libraryToggle = document.getElementById("libraryToggle");
const formattingButton = document.getElementById("formatting");
const imageControlButton = document.getElementById("imageControl");
const tierButtons = Array.from(document.querySelectorAll("button[data-provider]"));
const status = document.getElementById("status");
const pickAvatarButton = document.getElementById("pickAvatar");
const resetAvatarButton = document.getElementById("resetAvatar");
const avatarFileInput = document.getElementById("avatarFile");
const avatarPreview = document.getElementById("avatarPreview");
const profileNameForm = document.getElementById("profileNameForm");
const profileNameInput = document.getElementById("profileName");
const saveProfileNameButton = document.getElementById("saveProfileName");
const profileNameStatus = document.getElementById("profileNameStatus");
let profileNameDirty = false;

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

function setStatus(message, kind = "") {
  status.classList.toggle("is-notice", !!kind);
  status.classList.toggle("is-error", kind === "error");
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

function reflectImageControl(mode) {
  imageControlButton.textContent = normalizeImageControl(mode) === "insert" ? t("insert") : t("composer");
}

function normalizeImageControl(mode) {
  return mode === "insert" || mode === "toolbar" ? "insert" : "composer";
}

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

// Keep one snapshot for the lifetime of this popup. Storage events refresh
// the last confirmed values across windows without another round of reads.
const preferenceDefaults = {
  shikiLibrary: false,
  [STORAGE_KEY]: true, [RICH_KEY]: true, [IMAGE_CONTROL_KEY]: "composer",
  [TIERS_KEY]: null, [LEGACY_CHATGPT_PRO_KEY]: false, [PLAN_MODE_KEY]: {}, [PROFILE_KEY]: ""
};
const saved = { ...preferenceDefaults };
const preferences = [];
let planHints = {};
let preferenceRevision = 0;

// Each independent setting has one writer. Follow-up clicks preview the latest
// intent immediately, then persist it when the previous write settles.
function bindPreference(buttons, keys, reflect, cycle) {
  let pending = null;
  const paint = () => reflect(pending?.values || saved);
  const update = (changes) => {
    if (!pending && keys.some((key) => changes[key])) paint();
  };
  preferences.push({ buttons, paint, update });

  async function persist() {
    while (pending) {
      const action = pending;
      let slow = false;
      const timer = window.setTimeout(() => {
        slow = true;
        if (pending === action && action.revision === preferenceRevision) setStatus(t("checkingPreference"), "pending");
      }, 1800);
      let ok = false;
      try {
        await chrome.storage.local.set(action.values);
        Object.assign(saved, action.values);
        ok = true;
      } catch {
        // A failed write can race a successful change in another window.
      } finally {
        window.clearTimeout(timer);
      }
      if (slow || !ok) {
        try {
          const current = await chrome.storage.local.get(Object.keys(action.values));
          for (const key of Object.keys(action.values)) saved[key] = current[key] ?? preferenceDefaults[key];
          ok = Object.entries(action.values).every(([key, value]) => JSON.stringify(saved[key]) === JSON.stringify(value));
        } catch { /* retain the last acknowledged value */ }
      }
      if (pending !== action) continue;
      pending = null;
      paint();
      for (const button of buttons) button.setAttribute("aria-busy", "false");
      if (action.revision === preferenceRevision) setStatus(ok ? action.message : t("preferenceFailed"), ok ? "" : "error");
    }
  }

  function submit(action, button) {
    if (!action) return;
    const idle = !pending;
    pending = { ...action, revision: ++preferenceRevision };
    for (const item of buttons) item.setAttribute("aria-busy", String(item === button));
    paint();
    setStatus(t("savingPreference"));
    if (idle) persist();
  }

  for (const button of buttons) {
    button.disabled = true;
    button.addEventListener("click", () => submit(cycle(pending?.values || saved, button), button));
  }
  return submit;
}

bindPreference([toggleButton], [STORAGE_KEY], (values) => reflectEnabled(values[STORAGE_KEY] !== false), (values) => {
  const enabled = values[STORAGE_KEY] === false;
  return { values: { [STORAGE_KEY]: enabled }, message: t(enabled ? "docsEnabled" : "docsHidden") };
});
bindPreference([formattingButton], [RICH_KEY], (values) => reflectFormatting(values[RICH_KEY] !== false), (values) => {
  const on = values[RICH_KEY] === false;
  return { values: { [RICH_KEY]: on }, message: t(on ? "richFormattingOn" : "richFormattingOff") };
});
if (libraryToggle) bindPreference([libraryToggle], ["shikiLibrary"], ({ shikiLibrary }) => {
  libraryToggle.setAttribute("aria-checked", String(shikiLibrary));
  libraryToggle.textContent = t(shikiLibrary ? "on" : "off");
}, ({ shikiLibrary }) => ({
  values: { shikiLibrary: !shikiLibrary }, message: t("libraryMode") + " · " + t(shikiLibrary ? "off" : "on")
}));
bindPreference([imageControlButton], [IMAGE_CONTROL_KEY], (values) => reflectImageControl(values[IMAGE_CONTROL_KEY]), (values) => {
  const next = normalizeImageControl(values[IMAGE_CONTROL_KEY]) === "insert" ? "composer" : "insert";
  return { values: { [IMAGE_CONTROL_KEY]: next }, message: t(next === "insert" ? "useInsertImages" : "imageButtonComposer") };
});
bindPreference(tierButtons, [TIERS_KEY, PLAN_MODE_KEY, LEGACY_CHATGPT_PRO_KEY, CAPABILITIES_KEY], (values) => {
  reflectPlans(normalizeTiers(values[TIERS_KEY], values[LEGACY_CHATGPT_PRO_KEY]), normalizePlanModes(values[PLAN_MODE_KEY]), planHints);
}, (values, button) => {
  const provider = button.dataset.provider;
  const options = ["Auto", ...(PROVIDER_TIERS[provider] || [])];
  if (options.length < 2) return null;
  const tiers = normalizeTiers(values[TIERS_KEY], values[LEGACY_CHATGPT_PRO_KEY]);
  const modes = normalizePlanModes(values[PLAN_MODE_KEY]);
  const next = options[(options.indexOf(modes[provider]) + 1) % options.length];
  modes[provider] = next;
  if (next !== "Auto") tiers[provider] = next;
  return { values: { [TIERS_KEY]: tiers, [PLAN_MODE_KEY]: modes },
    message: next === "Auto" ? t("providerAutoControls", [provider]) : t("providerFallback", [provider, next]) };
});

let avatarRevision = 0;
const saveAvatar = bindPreference([resetAvatarButton], [PROFILE_KEY], (values) => showAvatarPreview(values[PROFILE_KEY]), () => {
  avatarRevision++;
  return { values: { [PROFILE_KEY]: "" }, message: t("profileReset") };
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local") {
    for (const key of Object.keys(preferenceDefaults)) {
      if (changes[key]) saved[key] = changes[key].newValue ?? preferenceDefaults[key];
    }
    if (changes[PROFILE_NAME_KEY] && !profileNameDirty && document.activeElement !== profileNameInput) {
      profileNameInput.value = normalizeProfileName(changes[PROFILE_NAME_KEY].newValue);
    }
  }
  if (changes[CAPABILITIES_KEY] && area === (chrome.storage.session ? "session" : "local")) {
    planHints = sanitizeCapabilities(changes[CAPABILITIES_KEY].newValue);
    if (detectionRequested) refreshDetection();
  }
  for (const pref of preferences) pref.update(changes);
});

// ---- Profile ---------------------------------------------------------------

function normalizeProfileName(value) {
  if (typeof value !== "string") return "";
  return Array.from(value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim()).slice(0, 60).join("");
}

async function saveProfileName(event) {
  event.preventDefault();
  if (saveProfileNameButton.disabled) return;
  const name = normalizeProfileName(profileNameInput.value);
  saveProfileNameButton.disabled = true;
  profileNameStatus.textContent = "";
  try {
    await chrome.storage.local.set({ [PROFILE_NAME_KEY]: name });
    // Preserve an edit made while storage was saving; the saved value still
    // reaches an active voice view through its normal storage listener.
    if (normalizeProfileName(profileNameInput.value) === name) {
      profileNameInput.value = name;
      profileNameDirty = false;
    }
    profileNameStatus.textContent = t("profileNameSaved");
    profileNameStatus.classList.remove("is-error");
  } catch {
    profileNameStatus.textContent = t("profileNameSaveFailed");
    profileNameStatus.classList.add("is-error");
  } finally {
    saveProfileNameButton.disabled = false;
  }
}

function focusRequestedProfile(timestamp) {
  const age = Date.now() - Number(timestamp);
  if (!Number.isFinite(age) || age < 0 || age > 30000) return;
  const preferences = document.querySelector("details.preferences");
  if (preferences) preferences.open = true;
  profileNameInput.focus({ preventScroll: true });
  profileNameForm.scrollIntoView({ block: "nearest" });
}

function showAvatarPreview(url) {
  avatarPreview.style.backgroundImage = url && /^data:image\//i.test(url) ? `url("${url}")` : "";
}

pickAvatarButton.disabled = true;
chrome.storage.local.get({ ...preferenceDefaults, [PROFILE_NAME_KEY]: "" }).then((result) => {
  for (const key of Object.keys(preferenceDefaults)) saved[key] = result[key];
  for (const pref of preferences) {
    pref.paint();
    for (const button of pref.buttons) button.disabled = false;
  }
  pickAvatarButton.disabled = false;
  if (!profileNameDirty) profileNameInput.value = normalizeProfileName(result[PROFILE_NAME_KEY]);
  // Preserve the one-time legacy migration without rereading the full plan map.
  const migrated = {};
  if (!saved[TIERS_KEY] || typeof saved[TIERS_KEY] !== "object") {
    migrated[TIERS_KEY] = normalizeTiers(null, saved[LEGACY_CHATGPT_PRO_KEY] === true);
  }
  if (!saved[PLAN_MODE_KEY] || typeof saved[PLAN_MODE_KEY] !== "object") migrated[PLAN_MODE_KEY] = normalizePlanModes({});
  if (Object.keys(migrated).length) chrome.storage.local.set(migrated).catch(() => {});
}).catch(() => setStatus(t("preferenceFailed"), "error"));

profileNameInput.addEventListener("input", () => {
  profileNameDirty = true;
  profileNameStatus.textContent = "";
});
profileNameForm.addEventListener("submit", saveProfileName);

capabilityStorage.get({ [CAPABILITIES_KEY]: {}, [PROFILE_FOCUS_KEY]: 0 }, (result) => {
  if (chrome.runtime.lastError) return;
  planHints = sanitizeCapabilities(result?.[CAPABILITIES_KEY]);
  for (const pref of preferences) pref.update({ [CAPABILITIES_KEY]: true });
  const timestamp = result?.[PROFILE_FOCUS_KEY];
  if (!timestamp) return;
  // This one-shot hint contains no name or profile data and expires quickly.
  const removed = capabilityStorage.remove(PROFILE_FOCUS_KEY);
  removed?.catch?.(() => {});
  focusRequestedProfile(timestamp);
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

  const revision = ++avatarRevision;
  const reader = new FileReader();
  reader.onload = () => {
    if (revision !== avatarRevision) return;
    const dataUrl = String(reader.result || "");
    if (!/^data:image\//i.test(dataUrl)) {
      setStatus(t("imageReadFailed"));
      return;
    }
    saveAvatar({ values: { [PROFILE_KEY]: dataUrl }, message: t("profileUpdated") }, resetAvatarButton);
  };
  reader.onerror = () => { if (revision === avatarRevision) setStatus(t("imageReadFailed"), "error"); };
  reader.readAsDataURL(file);
});
