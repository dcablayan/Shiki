chrome.runtime.onInstalled.addListener(({ reason }) => {
  // Preserve the user's enabled/disabled choice across extension updates.
  if (reason === "install") chrome.storage.local.set({ shikiDocsSkinEnabled: true });
  // Capability snapshots describe third-party DOM and model labels, so they are
  // release-scoped. Never carry an older scan into a newer Shiki build.
  if (reason === "install" || reason === "update") {
    chrome.storage.local.remove("shikiDetectedCapabilities");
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
