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
// Subscription tiers per provider, lowest → highest. Mirrors PROVIDER_TIERS in
// skin.js; each button cycles through its provider's ladder (same interaction
// pattern as the other popup toggles).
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
    button.dataset.provider = provider;
    button.textContent = t("auto");
    button.setAttribute("aria-label", t("providerPlanLabel", [provider]));
    row.append(copy, button);
    container.append(row);
  });
}

renderProviderPlans();

const toggleButton = document.getElementById("toggle");
const syncButton = document.getElementById("sync");
const formattingButton = document.getElementById("formatting");
const imageControlButton = document.getElementById("imageControl");
const tierButtons = Array.from(document.querySelectorAll("button[data-provider]"));
const status = document.getElementById("status");
const pickAvatarButton = document.getElementById("pickAvatar");
const resetAvatarButton = document.getElementById("resetAvatar");
const avatarFileInput = document.getElementById("avatarFile");
const avatarPreview = document.getElementById("avatarPreview");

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

toggleButton.addEventListener("click", async () => {
  try {
    const current = await chrome.storage.local.get({ [STORAGE_KEY]: true });
    const enabled = !Boolean(current[STORAGE_KEY]);
    await chrome.storage.local.set({ [STORAGE_KEY]: enabled });
    setStatus(enabled ? t("docsEnabled") : t("docsHidden"));
  } catch {
    setStatus(t("nothingToSync"));
  }
});

chrome.storage.local.get({ [STORAGE_KEY]: true }, (result) => {
  setStatus(result[STORAGE_KEY] === false ? t("docsHidden") : t("docsEnabled"));
});

syncButton.addEventListener("click", async () => {
  try {
    const response = await sendToActiveTab({ type: "SHIKI_REFRESH_CAPABILITIES" });
    const count = response?.page?.conversations?.length || 0;
    const plan = response?.capabilities?.plan?.label;
    setStatus(plan
      ? t("detectedProviderPlan", [response.capabilities.provider, plan])
      : t("syncedConversations", [count || 1]));
  } catch {
    setStatus(t("nothingToSync"));
  }
});

function reflectFormatting(on) {
  formattingButton.textContent = on ? t("on") : t("off");
  formattingButton.setAttribute("aria-pressed", String(on));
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

chrome.storage.local.get({ [TIERS_KEY]: null, [LEGACY_CHATGPT_PRO_KEY]: false, [PLAN_MODE_KEY]: {}, [CAPABILITIES_KEY]: {} }, (result) => {
  const tiers = normalizeTiers(result[TIERS_KEY], result[LEGACY_CHATGPT_PRO_KEY] === true);
  const modes = normalizePlanModes(result[PLAN_MODE_KEY]);
  reflectPlans(tiers, modes, sanitizeCapabilities(result[CAPABILITIES_KEY]));
  // One-time migration from the old ChatGPT-Pro toggle to explicit tiers.
  if (!result[TIERS_KEY] || typeof result[TIERS_KEY] !== "object") {
    chrome.storage.local.set({ [TIERS_KEY]: tiers });
  }
  if (!result[PLAN_MODE_KEY] || typeof result[PLAN_MODE_KEY] !== "object") {
    chrome.storage.local.set({ [PLAN_MODE_KEY]: modes });
  }
});

tierButtons.forEach((button) => {
  button.addEventListener("click", () => {
    const provider = button.dataset.provider;
    const options = ["Auto", ...(PROVIDER_TIERS[provider] || [])];
    if (options.length < 2) return;
    chrome.storage.local.get({ [TIERS_KEY]: null, [LEGACY_CHATGPT_PRO_KEY]: false, [PLAN_MODE_KEY]: {}, [CAPABILITIES_KEY]: {} }, (result) => {
      const tiers = normalizeTiers(result[TIERS_KEY], result[LEGACY_CHATGPT_PRO_KEY] === true);
      const modes = normalizePlanModes(result[PLAN_MODE_KEY]);
      const next = options[(options.indexOf(modes[provider]) + 1) % options.length];
      modes[provider] = next;
      if (next !== "Auto") tiers[provider] = next;
      chrome.storage.local.set({ [TIERS_KEY]: tiers, [PLAN_MODE_KEY]: modes }, () => {
        reflectPlans(tiers, modes, sanitizeCapabilities(result[CAPABILITIES_KEY]));
        setStatus(next === "Auto" ? t("providerAutoControls", [provider]) : t("providerFallback", [provider, next]));
        refreshActiveTab();
      });
    });
  });
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || (!changes[CAPABILITIES_KEY] && !changes[PLAN_MODE_KEY] && !changes[TIERS_KEY])) return;
  chrome.storage.local.get({ [TIERS_KEY]: null, [LEGACY_CHATGPT_PRO_KEY]: false, [PLAN_MODE_KEY]: {}, [CAPABILITIES_KEY]: {} }, (result) => {
    reflectPlans(
      normalizeTiers(result[TIERS_KEY], result[LEGACY_CHATGPT_PRO_KEY] === true),
      normalizePlanModes(result[PLAN_MODE_KEY]),
      sanitizeCapabilities(result[CAPABILITIES_KEY])
    );
  });
});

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
