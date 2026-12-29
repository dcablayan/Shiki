(function (root) {
  "use strict";

  const ENGLISH = {
    recoverNotes: "Restore previous notes",
    instantHint: "If completion is unclear, choose Show answer to read the reply.",
    checkDocument: "Couldn’t confirm sending. Check the document before trying again.",
    switchDraft: "Switch draft ($1)",
    inThisTab: "In this tab",
    sendQuestion: "Send question",
    sendExcerpt: "Send with quoted text",
    libraryMode: "Library mode",
    library: "Library",
    notes: "Notes",
    notesOnly: "Notes only",
    smaller: "Decrease text size",
    larger: "Increase text size",
    addComment: "Add comment",
    personalNotes: "Personal notes",
    notesHint: "Write your notes here…",
    workspaceStyle: "Workspace style",
    documents: "Documents",
    notebook: "Notebook",
    reader: "Reader",
    spreadsheet: "Spreadsheet",
    editor: "Editor",
    replyDisplay: "Responses",
    liveText: "Live",
    instant: "Instant",
    paragraph: "Paragraph",
    manual: "Manual",
    foldQuestions: "Fold questions",
    marginOnly: "Use comments for questions",
    privateTitle: "Private tab title",
    untitled: "Untitled document",
    documentTitle: "Document title",
    readingBand: "Reading window",
    windowSize: "Height",
    blur: "Blur",
    reveal: "Reveal",
    followPointer: "Follow pointer",
    onClick: "On click",
    center: "Center",
    notesShortcut: "Notes-only shortcut",
    askSelection: "Ask",
    saveSelection: "Add to notes",
    askHint: "Write a question…",
    question: "Question",
    documentNumber: "Document $1",
    noDocuments: "No documents",
    reloadDocument: "Reload document",
    savedLocally: "Saved locally",
    notSaved: "Not saved",
    newDocument: "New document",
    searchDocuments: "Search documents",
    switchFailed: "Couldn’t open that document.",
    localOnly: "On this device",
    hideQuestion: "Hide question",
    showQuestion: "Show question",
    hideAnswer: "Hide answer",
    showAnswer: "Show answer",
    sendTo: "Send to $1",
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
    profileDisplayName: "Display name",
    profileNamePlaceholder: "You",
    profileNameSaved: "Display name saved.",
    profileNameSaveFailed: "Couldn’t save the display name. Try again.",
    profileVoiceHint: "Name and picture for the voice view.",
    save: "Save",
    chat: "Chat",
    closeChat: "Close chat",
    editProfile: "Edit profile",
    inCallMessages: "In-call messages",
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
    accountMenu: "Shiki settings",
    openSettingsFailed: "Open Shiki from the extension icon in your browser toolbar.",
    startupLoading: "Preparing document",
    startupStillLoading: "The page is still loading. Controls will update when it’s ready.",
    switchingModel: "Switching to $1…",
    modelSwitchUnconfirmed: "The model change wasn’t confirmed. Try again.",
    nativeControlUnavailable: "Couldn't open the control on this page. Try Rescan in Shiki settings.",
    nativeOptionUnavailable: "“$1” isn’t in the current $2 menu. Try another option or rescan.",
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
    automaticModelPlan: "$1 chooses the model automatically on the $2 plan.",
    toggleSwitchUnconfirmed: "The change to $1 wasn’t confirmed. Try again.",
    searchChats: "Search chats",
    conversationSwitcher: "Conversation switcher",
    switchCurrentConversation: "Switch to current conversation",
    tabOne: "Tab 1",
    pin: "Pin",
    moreOptions: "More options",
    conversationDocument: "Conversation document",
    sending: "Sending…",
    sendUnconfirmed: "Couldn’t confirm sending. Check the original chat before trying again.",
    sendUnavailable: "Couldn’t reach the composer. Check the chat and try again.",
    savingPreference: "Saving…",
    checkingPreference: "Checking the saved setting…",
    preferenceFailed: "Couldn’t save this change. Try again.",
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
    endVoiceToReturn: "End the voice conversation to return.",
    liveConversation: "Live conversation",
    returnToDocument: "Return to document",
    nativeSkydive: "Skydive",
    nativePersistent: "Persistent mode",
    desktopSkydiveHelp: "Skydive isn’t available on this page. In the ChatGPT desktop app, select Skydive next to your profile. After setup, you can also press Control + Space on Mac.",
    desktopPersistentHelp: "Persistent mode isn’t available on this page. In the ChatGPT desktop app, turn it on in Settings › General. Choose GPT-6.3 Astra in the model picker, then select ∞ beside the reasoning slider.",
    desktopDraftNote: "Your chat and draft stay in this browser.",
    desktopClose: "Close",
    openDesktopChat: "Open desktop chat",
    openDesktopSettings: "Open app settings",
    persistentLocked: "Turn off Persistent mode to change the reasoning level.",
    settingPending: "Wait for ChatGPT to confirm the change before sending.",
    chatProReasoning: "Use GPT-6.3 Astra with Pro reasoning",
    nativeFeaturesMenu: "ChatGPT features",
    nativeHealth: "Health",
    nativeYourDot: "Your dot",
    nativeInteractiveResponse: "Interactive response",
    nativeFeatureOpen: "Opens in ChatGPT",
    nativeFeatureUnavailable: "This feature is not available on this page.",
    menuOlderModels: "Older models",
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
