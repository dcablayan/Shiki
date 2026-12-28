// Capability snapshots live in chrome.storage.session (a per-browser-session
// performance hint). Content scripts run in untrusted contexts, so the worker
// must grant them access explicitly on every startup.
if (chrome.storage.session?.setAccessLevel) {
  chrome.storage.session.setAccessLevel({ accessLevel: "TRUSTED_AND_UNTRUSTED_CONTEXTS" });
}

chrome.runtime.onInstalled.addListener(({ reason }) => {
  // Preserve the user's enabled/disabled choice across extension updates.
  if (reason === "install") chrome.storage.local.set({ shikiDocsSkinEnabled: true });
  // Capability snapshots describe third-party DOM and model labels, so they are
  // release-scoped. Never carry an older scan into a newer Shiki build. The
  // local-area removal also migrates pre-1.6 installs that cached there.
  if (reason === "install" || reason === "update") {
    chrome.storage.local.remove("shikiDetectedCapabilities");
    chrome.storage.session?.remove("shikiDetectedCapabilities");
  }
});

async function toggleStoredState() {
  const key = "shikiDocsSkinEnabled";
  const current = await chrome.storage.local.get({ [key]: true });
  const enabled = !Boolean(current[key]);
  await chrome.storage.local.set({ [key]: enabled });
  return enabled;
}

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "toggle-skin") return;
  await toggleStoredState();
});

// The Docs avatar opens the existing settings popup. The native voice view
// may request only its profile section, from our own top-frame ChatGPT content
// script. Page postMessage events and subframes cannot use this worker API.
function canOpenProfileSettings(sender) {
  if (sender.id !== chrome.runtime.id || sender.frameId !== 0 || !Number.isInteger(sender.tab?.id)) return false;
  try {
    const origin = new URL(sender.url).origin;
    return ["https://chatgpt.com", "https://chat.openai.com"].includes(origin)
      && new URL(sender.tab.url).origin === origin;
  } catch {
    return false;
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "open-settings") return;
  const workspaceRequest = sender.id === chrome.runtime.id && sender.url === chrome.runtime.getURL("index.html");
  const profileRequest = message.section === "profile" && canOpenProfileSettings(sender);
  if (!workspaceRequest && !profileRequest) return;
  const options = Number.isInteger(sender.tab?.windowId) ? { windowId: sender.tab.windowId } : {};
  Promise.resolve().then(async () => {
    if (message.section === "profile") {
      try {
        const storage = chrome.storage.session || chrome.storage.local;
        await storage.set({ shikiOpenProfileSettings: Date.now() });
      } catch {
        // A denied hint must not prevent opening the settings themselves.
      }
    }
    await chrome.action.openPopup(options);
  }).then(
    () => sendResponse({ ok: true }),
    () => sendResponse({ ok: false })
  );
  return true;
});
