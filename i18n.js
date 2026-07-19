(function (root) {
  "use strict";

  const ENGLISH = {
    extensionName: "Shiki Docs Style for AI",
    extensionDescription: "A multilingual document workspace for 14 leading AI chat providers with capability-aware controls.",
    actionTitle: "Shiki Docs Style",
    commandToggleDescription: "Toggle the Docs style",
    popupTitle: "Shiki Docs Style",
    docsStyle: "Docs style",
    toggle: "Toggle",
    planControlScan: "Plan & control scan",
    detect: "Detect",
    richFormatting: "Rich formatting",
    on: "On",
    off: "Off",
    imageButton: "Image button",
    composer: "Composer",
    insert: "Insert",
    providerPlans: "Provider plans (14)",
    providerPlanLabel: "$1 plan",
    openSiteToDetect: "Open site to detect",
    auto: "Auto",
    detectedValue: "Detected: $1",
    profilePicture: "Profile picture",
    change: "Change",
    reset: "Reset",
    readySupportedPages: "Ready on supported AI pages.",
    docsEnabled: "Docs style enabled.",
    docsHidden: "Docs style hidden.",
    openSupportedSite: "Open a supported AI chat site first.",
    detectedProviderPlan: "Detected $1: $2.",
    syncedConversations: "Synced $1 conversations.",
    nothingToSync: "Nothing to sync on this tab.",
    richFormattingOn: "Rich formatting on.",
    richFormattingOff: "Rich formatting off (plain text).",
    useInsertImages: "Use Insert menu for images.",
    imageButtonComposer: "Image button in composer.",
    providerAutoControls: "$1 will use detected controls.",
    providerFallback: "$1 fallback set to $2.",
    chooseImage: "Choose an image file.",
    imageTooLarge: "Image too large (max 1 MB).",
    imageReadFailed: "Could not read that image.",
    profileUpdated: "Profile picture updated.",
    profileReset: "Profile picture reset.",
    conversationName: "Conversation Name",
    workspaceLabel: "Docs-style AI chat workspace",
    documentMenu: "Document menu",
    file: "File",
    edit: "Edit",
    view: "View",
    format: "Format",
    tools: "Tools",
    extensions: "Extensions",
    help: "Help",
    share: "Share",
    hideDocsStyle: "Hide Docs style",
    changeProfilePicture: "Change profile picture",
    documentToolbar: "Document toolbar",
    search: "Search",
    undo: "Undo",
    redo: "Redo",
    print: "Print",
    normalText: "Normal text",
    paragraphStyle: "Paragraph style",
    font: "Font",
    newChat: "New chat",
    selectModel: "Select model",
    searchChats: "Search chats",
    conversationSwitcher: "Conversation switcher",
    switchCurrentConversation: "Switch to current conversation",
    tabOne: "Tab 1",
    pin: "Pin",
    moreOptions: "More options",
    conversationDocument: "Conversation document",
    thinking: "Thinking…",
    addPhoto: "Add photo",
    message: "Message",
    typeMessage: "Type a message, then press Enter to send",
    openProviderVoice: "Open provider voice mode",
    collapseSidePanel: "Collapse side panel",
    noReasoningOptions: "No reasoning options",
    reasoning: "Reasoning",
    rename: "Rename",
    renameChat: "Rename chat",
    unpin: "Unpin",
    pinned: "Pinned",
    openProviderVoiceFor: "Open $1 voice mode",
    voiceUnavailable: "Voice mode is not available on this account.",
    popupBrand: "Shiki",
    popupNoProvider: "No AI tab",
    popupDetection: "Detection",
    popupProvider: "Provider",
    popupPlan: "Plan",
    popupModel: "Model",
    popupMode: "Mode",
    popupControls: "Native controls",
    popupControlsFound: "Found",
    popupControlsUncertain: "Found — options unverified",
    popupControlsNotFound: "Not shown by this page",
    popupControlsUnknown: "Not checked yet",
    popupFreshLive: "Live",
    popupFreshStale: "Stale — will rescan",
    popupFreshDetecting: "Detecting…",
    popupFreshUnsupported: "Not supported here",
    popupRescan: "Rescan",
    popupScanning: "Scanning the page…",
    popupScanDone: "Detection updated.",
    popupScanFailed: "Couldn't reach this page. Open a supported AI chat and try again.",
    popupNoTab: "Open a supported AI page to see detection.",
    popupUnsupportedRoute: "Shiki stays off on sign-in, consent, and other non-chat pages.",
    popupPlanUnknownExplain: "This provider doesn't show plan details on the page. Controls stay enabled; availability may be uncertain.",
    popupPlanInferredExplain: "“$1” is inferred from visible controls, not shown by the provider.",
    popupAppearance: "Appearance & composer",
    popupDiagnostics: "Provider support & diagnostics",
    popupCacheNote: "Cache: $1 hits · $2 misses · $3 invalidations",
    popupCacheAge: "scanned $1 s ago",
    switchSurface: "Switch product surface",
    menuModes: "Mode",
    menuReasoning: "Reasoning",
    menuFeatures: "Features",
    menuNotConfirmed: "Not in current menu",
    menuUnverified: "Unverified"
  };

  function substitute(message, substitutions) {
    const values = Array.isArray(substitutions) ? substitutions : [substitutions];
    return String(message || "").replace(/\$(\d+)/g, (_match, index) => String(values[Number(index) - 1] ?? ""));
  }

  function t(key, substitutions = []) {
    try {
      const translated = chrome.i18n.getMessage(key, substitutions);
      if (translated) return translated;
    } catch {
      // Unit tests and local previews may not expose chrome.i18n.
    }
    return substitute(ENGLISH[key] || key, substitutions);
  }

  function localizeElement(element) {
    const textKey = element.dataset.i18n;
    if (textKey) element.textContent = t(textKey);
    ["ariaLabel", "title", "placeholder"].forEach((property) => {
      const key = element.dataset[`i18n${property[0].toUpperCase()}${property.slice(1)}`];
      if (!key) return;
      const attribute = property.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
      element.setAttribute(attribute, t(key));
    });
    if (element.dataset.i18nDataPlaceholder) {
      element.dataset.placeholder = t(element.dataset.i18nDataPlaceholder);
    }
  }

  function localizeDocument(scope = document) {
    try {
      const locale = chrome.i18n.getUILanguage();
      if (locale && document.documentElement) {
        document.documentElement.lang = locale.replace("_", "-");
        document.documentElement.dir = /^(ar|fa|he|ur)\b/i.test(locale) ? "rtl" : "ltr";
      }
    } catch {
      // Keep the authored HTML language in standalone previews.
    }
    scope.querySelectorAll("[data-i18n], [data-i18n-aria-label], [data-i18n-title], [data-i18n-placeholder], [data-i18n-data-placeholder]")
      .forEach(localizeElement);
  }

  root.ShikiI18n = Object.freeze({ t, localizeDocument, ENGLISH });
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => localizeDocument());
    else localizeDocument();
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
