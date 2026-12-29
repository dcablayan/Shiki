// Runs at document_start. The larger provider bridge still starts at document_end.
(() => {
  const blocked = /^\/(?:login|log-in|signin|sign-in|signup|sign-up|register|auth(?:orize)?|oauth|sso|magic-link|onboarding|welcome|consent|terms|tos|privacy|legal|policies|pricing|plans|upgrade|billing|checkout|payment|subscribe|careers|blog|press|about|help|support|docs|status)(?:\/|$)/i;
  const supported = (path = location.pathname) => !blocked.test(path);
  const fallback = chrome.i18n.getMessage("untitled") || "Untitled document";
  const root = document.documentElement;
  let original = document.title;
  let applied = "";
  let requested = "";
  let mounted = false;
  let started = false;
  let timer = 0;
  let recovery = null;
  let path = location.pathname;
  const monitor = new MutationObserver(() => {
    if (!applied || document.title === applied) return;
    original = document.title;
    if (path !== location.pathname) {
      path = location.pathname;
      requested = fallback;
    }
    updateTitle();
  });

  // A hydration pass can replace the root class attribute even if it leaves
  // the frame intact. Restore only Shiki's current cover until deactivation.
  const coverMonitor = new MutationObserver(() => {
    if (!mounted || !supported()) return;
    const name = started ? "shiki-docs-skin-active" : "shiki-preparing";
    if (!root.classList.contains(name)) root.classList.add(name);
  });
  coverMonitor.observe(root, { attributes: true, attributeFilter: ["class"] });

  function updateTitle() {
    const title = mounted && supported() ? requested : "";
    monitor.disconnect();
    if (!applied || document.title !== applied) original = document.title;
    if (title) {
      if (document.title !== title) document.title = title;
      // Observe title changes and a replaced <head>, without watching the transcript.
      monitor.observe(root, { childList: true });
      if (document.head) monitor.observe(document.head, { childList: true, subtree: true, characterData: true });
    } else if (applied && document.title === applied) {
      document.title = original;
    }
    applied = title;
  }

  function cancelRecovery() {
    clearTimeout(timer);
    recovery?.remove();
    recovery = null;
  }

  function waitForFrame() {
    cancelRecovery();
    timer = setTimeout(() => {
      if (!mounted || !supported()) return;
      recovery = document.createElement("button");
      recovery.type = "button";
      recovery.textContent = chrome.i18n.getMessage("reloadDocument") || "Reload document";
      recovery.style.cssText = "position:fixed;z-index:2147483647;top:58%;left:50%;transform:translateX(-50%);padding:12px 20px;border:1px solid #cad3df;color:#194673;background:white;border-radius:24px;font:15px Arial;cursor:pointer";
      recovery.addEventListener("click", () => location.reload());
      root.appendChild(recovery);
    }, 12000);
  }

  globalThis.ShikiPage = {
    supported,
    originalTitle: () => applied && document.title === applied ? original : document.title,
    setTitle(title) {
      if (!mounted) return;
      path = location.pathname;
      requested = typeof title === "string" ? title.trim().replace(/\s+/g, " ").slice(0, 90) : "";
      updateTitle();
    },
    activate(active) {
      started = true;
      mounted = active;
      root.classList.remove("shiki-preparing");
      if (active) root.classList.add("shiki-docs-skin-active");
      else cancelRecovery();
      updateTitle();
    },
    waitForFrame,
    ready: cancelRecovery
  };

  if (!supported()) return;
  root.classList.add("shiki-preparing");
  mounted = true;
  waitForFrame();
  chrome.storage.local.get({ shikiDocsSkinEnabled: true, shikiLibrary: false, shikiPrivateTitle: false, shikiLibraryTitle: true }, (values) => {
    if (chrome.runtime.lastError || (started && (!mounted || requested))) return;
    if (!values.shikiDocsSkinEnabled || !supported()) {
      globalThis.ShikiPage.activate(false);
      return;
    }
    if (values.shikiLibrary ? values.shikiLibraryTitle : values.shikiPrivateTitle) globalThis.ShikiPage.setTitle(fallback);
  });
})();
