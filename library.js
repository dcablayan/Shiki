// Local reading preferences, notes and annotations for the document iframe.
globalThis.ShikiLibrary = (() => {
  "use strict";
  const { t } = ShikiI18n;
  const byId = (id) => document.getElementById(id);
  const root = document.documentElement;
  const scroller = document.querySelector(".editor-body");
  const transcript = document.querySelector(".document-transcript");
  const composer = document.querySelector(".composer");
  const prompt = document.querySelector(".prompt-line");
  const panel = byId("viewOptions");
  const notes = byId("localNotes");
  const notePanel = byId("notesPanel");
  const titleInput = byId("titleInput");
  const question = byId("question");
  const questionText = byId("questionText");
  const selectionTools = byId("selectionTools");
  const styleChoices = [...panel.querySelectorAll("[data-style]")];
  const controls = [...panel.querySelectorAll("[data-pref]")];
  const storage = globalThis.chrome?.storage?.local;
  const defaults = {
    shikiLibrary: false, shikiStyle: "documents", shikiScale: 100,
    shikiFold: false, shikiMargin: false, shikiReplies: "live", shikiPrivateTitle: false,
    shikiLibraryFold: true, shikiLibraryMargin: true, shikiLibraryReplies: "instant", shikiLibraryTitle: true,
    shikiBand: false, shikiHeight: 176, shikiBlur: 6, shikiFollow: "pointer", shikiShortcut: "N"
  };
  const libraryOverrides = {
    shikiFold: "shikiLibraryFold", shikiMargin: "shikiLibraryMargin",
    shikiReplies: "shikiLibraryReplies", shikiPrivateTitle: "shikiLibraryTitle"
  };
  const prefs = { ...defaults };
  const pendingWrites = new Map();
  // The extension frame owns this storage. Its lifetime includes reloads and
  // remounts in this tab, without making unfinished content a profile setting.
  let tabId;
  const tab = globalThis.chrome?.tabs?.getCurrent?.().then(current => {
    tabId = current?.id;
  }).catch(() => {});
  const annotations = new Map();
  let annotatedUsers = [];
  let savedFolds = [];
  let foldCheck = null;
  let foldWrite = null;
  let checkedUsers = [];
  let pendingReply = null;
  let replyComplete = false;
  let outgoing = null;
  let uncertainComment = null;
  let drafts;
  let unknownReply = false;
  let revealedReply = false;
  let blank = null;
  let migration = null;
  let transferTimer;
  let loadingDocument = false;
  let failedDrafts = [];
  let editingRequest = null;
  let bridge;
  let scope = "";
  let originalTitle = "";
  let privateTitle = "";
  let documentRevision = 0;
  let switchingTimer;
  let waitingForRoute = false;
  let notesOpen = false;
  let cover = null;
  let latest = [];
  let generating = false;
  let previousTail;
  let settling = false;
  let settleTimer;
  let annotationDraft;
  let selectedText = "";
  let lastEffective = {};
  let settingsRead = false;

  const keyFor = (key) => prefs.shikiLibrary && libraryOverrides[key] || key;
  const setting = (key) => prefs[keyFor(key)];
  const mode = () => setting("shikiReplies");
  const quiet = () => prefs.shikiLibrary || mode() !== "live";
  const title = () => cover ? t("notes") : setting("shikiPrivateTitle") ? privateTitle || t("untitled") : "";
  const tail = () => setting("shikiMargin") ? byId("askMargin") : composer;
  const noteKey = () => "shikiNotes:" + scope;
  const titleKey = () => "shikiTitle:" + scope;
  const scale = () => parseFloat(getComputedStyle(root).zoom) || 1;

  // Ignore acknowledgements for older edits while a more recent one is in flight.
  // Each document and each preference has its own storage entry, so changing a
  // title cannot overwrite another tab's notes or an unrelated setting.
  async function save(key, value) {
    if (migration && (key === noteKey() || key === titleKey())) migration.edited = true;
    if (blank && (key === noteKey() || key === titleKey())) {
      blank[key === noteKey() ? "text" : "title"] = value;
      try {
        persistDrafts();
        byId("saveState").textContent = t("inThisTab");
      } catch {
        byId("saveState").textContent = t("notSaved");
        bridge.showToast(t("preferenceFailed"));
      }
      return;
    }
    const token = {};
    pendingWrites.set(key, token);
    if (key === noteKey()) byId("saveState").textContent = t("savingPreference");
    try {
      if (storage) await storage.set({ [key]: value });
      else localStorage.setItem(key, JSON.stringify(value));
      if (pendingWrites.get(key) !== token) return;
      if (key === noteKey()) byId("saveState").textContent = t("savedLocally");
    } catch {
      if (pendingWrites.get(key) !== token) return;
      if (key === noteKey()) byId("saveState").textContent = t("notSaved");
      if (Object.hasOwn(defaults, key)) {
        try {
          const stored = await storage.get({ [key]: defaults[key] });
          if (pendingWrites.get(key) !== token) return;
          prefs[key] = stored[key];
          applyPreferences();
        } catch { /* keep this tab usable while storage is unavailable */ }
      }
      bridge.showToast(t("preferenceFailed"));
    } finally {
      if (pendingWrites.get(key) === token) pendingWrites.delete(key);
    }
  }

  async function read(values) {
    if (storage) return storage.get(values);
    return Object.fromEntries(Object.entries(values).map(([key, fallback]) =>
      [key, JSON.parse(localStorage.getItem(key)) ?? fallback]));
  }

  function setPreference(name, value) {
    const key = keyFor(name);
    prefs[key] = value;
    applyPreferences();
    save(key, value);
  }

  function refreshTitle() {
    if (!settingsRead) return;
    bridge.notifyHost("private-title", { title: title() });
    bridge.refreshLabels();
  }

  function showTools(open) {
    root.classList.toggle("show-tools", open);
    byId("libraryTools").setAttribute("aria-expanded", String(open));
    if (!open) bridge.closeMenu();
    else if (window.innerWidth <= 700) scroller.scrollTop = 0;
  }

  function applyPreferences() {
    const library = prefs.shikiLibrary;
    const style = styleChoices.find((choice) => choice.dataset.style === prefs.shikiStyle) || styleChoices[0];
    const folded = setting("shikiFold");
    const margin = setting("shikiMargin");
    if (lastEffective.style && lastEffective.style !== prefs.shikiStyle && scroller.scrollTop < 160) scroller.scrollTop = 0;
    root.dataset.style = style.dataset.style;
    root.classList.toggle("is-library", library);
    root.classList.toggle("quiet-replies", quiet());
    root.classList.toggle("fold-prompts", folded);
    root.style.setProperty("--reading-scale", String(prefs.shikiScale / 100));
    byId("resetScale").textContent = prefs.shikiScale + "%";
    byId("smaller").disabled = prefs.shikiScale <= 80;
    byId("larger").disabled = prefs.shikiScale >= 160;
    byId("styleName").textContent = style.textContent;
    for (const button of styleChoices) button.setAttribute("aria-pressed", String(button === style));
    byId("libraryButton").setAttribute("aria-pressed", String(library));
    for (const control of controls) {
      const value = setting(control.dataset.pref);
      if (control.type === "checkbox") control.checked = value;
      else control.value = value;
    }
    byId("instantHint").hidden = mode() !== "instant";
    byId("bandSettings").hidden = !prefs.shikiBand;
    titleInput.hidden = !setting("shikiPrivateTitle");
    byId("askMargin").hidden = !margin;
    composer.hidden = margin;
    byId("coverButton").title = (cover ? t("returnToDocument") : t("notesOnly")) + " · " + byId("shortcut").selectedOptions[0].textContent;
    const label = t(library ? "newDocument" : "newChat");
    document.querySelector(".new-chat-label").textContent = label;
    document.querySelector(".new-chat-button").setAttribute("aria-label", label);
    const search = document.querySelector(".chat-search-input");
    search.placeholder = t(library ? "searchDocuments" : "searchChats");
    search.setAttribute("aria-label", search.placeholder);
    prompt.dataset.placeholder = t(library ? "addComment" : "typeMessage");
    if (library !== lastEffective.library) {
      if (question.open) setExcerpt(byId("excerpt").textContent);
      showTools(false);
      search.value = "";
      search.dispatchEvent(new Event("input"));
    }
    if (lastEffective.mode !== mode() || lastEffective.folded !== folded || lastEffective.library !== library) {
      transcript.querySelectorAll(".msg").forEach((node) => {
        delete node.dataset.expanded;
        node.querySelector(":scope > .turn-control")?.remove();
        node.classList.remove("folded-turn");
      });
      paintMessages();
      // The provider may not yet include a locally appended question.
      decorateRows(bridge.renderedRows());
      bridge.reflectGenerating(generating);
    }
    if (lastEffective.style !== prefs.shikiStyle || prefs.shikiBand || lastEffective.mode !== mode()) clearCell();
    if (lastEffective.private !== setting("shikiPrivateTitle") || library !== lastEffective.library) refreshTitle();
    lastEffective = { library, folded, private: setting("shikiPrivateTitle"), mode: mode(), style: prefs.shikiStyle };
    scheduleMask();
  }

  function changed(changes, area) {
    if (area !== "local") return;
    let repaint = false;
    for (const [key, change] of Object.entries(changes)) {
      if (pendingWrites.has(key)) continue;
      if (Object.hasOwn(defaults, key)) {
        prefs[key] = change.newValue ?? defaults[key];
        repaint = true;
      }
      if (scope && !blank && key === noteKey() && notes.value !== change.newValue) {
        notes.value = change.newValue || "";
        byId("saveState").textContent = t("savedLocally");
      }
      if (scope && !blank && key === titleKey()) {
        privateTitle = change.newValue || "";
        titleInput.value = privateTitle;
        refreshTitle();
      }
    }
    if (repaint) applyPreferences();
  }

  function switching(fresh = false) {
    // A full navigation can destroy the frame before openDocument runs.
    if (drafts?.current) {
      try {
        if (fresh) shelveDraft();
        else {
          delete drafts.current.transfer;
          migration = null;
          persistDrafts();
        }
      } catch { bridge.showToast(t("notSaved")); }
    }
    waitingForRoute = true;
    root.classList.add("switching-document");
    if (setting("shikiPrivateTitle")) bridge.notifyHost("private-title", { title: t("untitled") });
    question.close();
    panel.close();
    clearSelection();
    showTools(false);
    clearTimeout(switchingTimer);
    // If a provider rejects the navigation, recover the current document.
    switchingTimer = setTimeout(() => {
      waitingForRoute = false;
      if (blank && !drafts.current) {
        if (blank.text || blank.title) drafts.saved.pop();
        drafts.current = blank;
        delete blank.transfer;
        try { persistDrafts(); } catch { bridge.showToast(t("notSaved")); }
      }
      root.classList.remove("switching-document");
      bridge.resumeDocument();
      refreshTitle();
      bridge.showToast(t("switchFailed"));
    }, 6500);
  }

  const isBlank = (id) => ["/", "/new", "/app", "/chat", "/talk"].includes(id);
  const normalizeText = (text) => String(text || "").replace(/\u200B/g, "").replace(/\s+/g, " ").trim();
  const userTurns = (messages) => messages.filter(item => item.author === "user");
  const matches = (send, user) => !!user?.turnId &&
    (send.text ? normalizeText(user.text) === send.text : !!user.images?.length);
  const transferLifetime = 60000;

  // Keep the source, transfer receipt and recoverable notes together. One
  // sessionStorage write is enough to retire an active draft without losing it.
  function persistDrafts() {
    const source = drafts.current;
    const receipt = source?.transfer;
    clearTimeout(transferTimer);
    if (receipt) {
      transferTimer = setTimeout(() => {
        if (drafts.current !== source || source.transfer !== receipt) return;
        try {
          if (migration?.source === source) shelveDraft();
          else {
            delete source.transfer;
            persistDrafts();
          }
        } catch { bridge.showToast(t("notSaved")); }
      }, Math.max(0, receipt.expires - Date.now()));
    }
    // A comment can start a new conversation without a local note. Only its
    // positional marker and fingerprint need to survive the navigation.
    const marker = receipt?.fingerprint ? { ...receipt, text: undefined } : undefined;
    const current = receipt && !source.text && !source.title ? { ...source, transfer: marker } : source;
    sessionStorage.setItem(drafts.key, JSON.stringify({ current, saved: drafts.saved }));
    refreshRecovery();
  }

  function refreshRecovery() {
    byId("recoverNotes").hidden = !blank || !!blank.text || !!blank.title || !drafts?.saved.length;
  }

  function shelveDraft() {
    const source = drafts?.current;
    if (!source) return;
    if (source.text || source.title) drafts.saved.push({ text: source.text, title: source.title });
    drafts.current = null;
    migration = null;
    persistDrafts();
  }

  function recoverNotes() {
    if (!blank || blank.text || blank.title || !drafts.saved.length) return;
    const saved = drafts.saved.pop();
    notes.value = blank.text = saved.text;
    titleInput.value = privateTitle = blank.title = saved.title;
    try {
      persistDrafts();
      byId("saveState").textContent = t("inThisTab");
    } catch { byId("saveState").textContent = t("notSaved"); }
    refreshTitle();
    notes.focus();
  }

  function readDrafts(provider) {
    const key = "shikiDrafts:" + (tabId ?? "tab") + ":" + provider;
    if (drafts?.key === key) return;
    const saved = JSON.parse(sessionStorage.getItem(key) || "null");
    drafts = { key, current: saved?.current || null, saved: saved?.saved || [] };
  }

  function canAssign(source, provider, id, historyTraversal) {
    const receipt = source?.transfer;
    return !!receipt && !historyTraversal && !waitingForRoute && !isBlank(id) &&
      provider === source.provider && receipt.expires >= Date.now() &&
      !receipt.known.includes(id) && (!receipt.destination || receipt.destination === id);
  }

  // A frame can disappear while the host rebuilds the same transcript.
  // Store no question text. A tab-local fingerprint disambiguates equally
  // long edits. Positions from both ends handle prepended or appended rows.
  const tabDocument = () => (tabId ?? "tab") + ":" + scope + (blank ? ":" + blank.id : "");
  const foldKey = () => "shikiFolds:" + tabDocument();
  const replyKey = () => "shikiAwaitingReply:" + tabDocument();

  // A rebuilt frame sees an interrupted answer as static history. Remember
  // only the question identity and ordinal until completion or explicit reveal.
  function syncPendingReply() {
    if (latest.at(-1)?.author !== "assistant") return;
    const user = latest.at(-2);
    const id = user?.author === "user" ? user.turnId : null;
    const count = latest.length;
    const same = pendingReply && (pendingReply.id === id ||
      (pendingReply.count === count && pendingReply.id?.startsWith("row:")));
    if (same && !replyComplete && !revealedReply) unknownReply = true;
    try {
      if (unknownReply && !revealedReply && !same && mode() === "instant") {
        pendingReply = { id, count };
        sessionStorage.setItem(replyKey(), JSON.stringify(pendingReply));
      } else if (same && (replyComplete || revealedReply)) {
        pendingReply = null;
        sessionStorage.removeItem(replyKey());
      }
    } catch { bridge.showToast(t("notSaved")); }
  }

  async function turnFingerprint(key, text) {
    const bytes = new TextEncoder().encode(key + "\n" + normalizeText(text));
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
  }

  function readReadingState() {
    try {
      pendingReply = JSON.parse(sessionStorage.getItem(replyKey()) || "null");
      const stored = JSON.parse(sessionStorage.getItem(foldKey()) || "[]");
      if (Array.isArray(stored)) savedFolds = stored;
      const receipt = (migration?.source || blank)?.transfer;
      if (receipt?.fingerprint && !savedFolds.some(mark => mark.request === receipt.requestId)) {
        savedFolds.push({ request: receipt.requestId, index: receipt.position,
          fingerprint: receipt.fingerprint, expires: receipt.expires });
      }
    } catch { bridge.showToast(t("notSaved")); }
  }

  async function rememberFolds(users) {
    const key = foldKey();
    const rows = users.flatMap(({ turnId, text }, index) => {
      const request = annotations.get(turnId);
      return request ? [{ turnId, text, index, fromEnd: users.length - index, request }] : [];
    });
    if (!rows.length || (foldWrite?.key === key && rows.length === foldWrite.rows.length &&
        rows.every((row, i) => row.turnId === foldWrite.rows[i].turnId && row.text === foldWrite.rows[i].text &&
          row.request === foldWrite.rows[i].request &&
          row.index === foldWrite.rows[i].index && row.fromEnd === foldWrite.rows[i].fromEnd))) return;
    const write = foldWrite = { key, rows };
    try {
      const markers = await Promise.all(rows.map(async ({ text, ...mark }) =>
        ({ ...mark, fingerprint: await turnFingerprint(key, text) })));
      if (write === foldWrite) sessionStorage.setItem(key, JSON.stringify([...markers, ...savedFolds]));
    } catch {
      if (write === foldWrite) foldWrite = null;
      bridge.showToast(t("notSaved"));
    }
  }

  async function restoreFolds(users) {
    const key = foldKey(), revision = documentRevision;
    checkedUsers = users.map(({ turnId, text }) => ({ turnId, text }));
    const pending = foldCheck = savedFolds;
    try {
      const matches = await Promise.all(pending.map(async mark => {
        if (mark.expires) {
          const user = users[mark.index];
          if (user && mark.expires >= Date.now() && await turnFingerprint(mark.request, user.text) === mark.fingerprint) {
            return [user.turnId, mark.request];
          }
          return;
        }
        const exact = users.find(user => user.turnId === mark.turnId);
        const options = mark.turnId.startsWith("row:")
          ? [exact, users[users.length - mark.fromEnd], users[mark.index]] : [exact];
        for (const user of new Set(options)) {
          if (user && await turnFingerprint(key, user.text) === mark.fingerprint) return [user.turnId, mark.request];
        }
      }));
      if (documentRevision !== revision) return;
      // Providers hydrate in batches. Keep unresolved marks for the next
      // distinct user sequence, even if an earlier batch contains some turns.
      savedFolds = pending.filter((mark, i) => !matches[i] && (!mark.expires || users.length <= mark.index));
      for (const pair of matches) if (pair) annotations.set(...pair);
    } catch { bridge.showToast(t("notSaved")); }
    finally {
      if (documentRevision === revision) {
        foldCheck = null;
        syncTranscript();
      }
    }
  }

  // Do not show a standard-view comment while its saved identity is being
  // checked. The newest provider snapshot always wins during the async read.
  function syncTranscript() {
    if (loadingDocument || foldCheck) return;
    syncPendingReply();
    if (savedFolds.length) {
      const users = userTurns(latest);
      if (users.length && (checkedUsers.length !== users.length || users.some((user, index) =>
        checkedUsers[index].turnId !== user.turnId || checkedUsers[index].text !== user.text))) {
        return restoreFolds(users);
      }
    }
    reconcileComments(latest);
    paintMessages();
  }

  function reconcileComments(messages) {
    const send = outgoing;
    if (!annotations.size && !send) return;
    const users = userTurns(messages);
    if (annotations.size) {
      const old = annotatedUsers;
      const liveIds = new Set(users.map(item => item.turnId));
      const added = users.length - old.length;
      const prepend = added > 0 && !send && old.every((turn, i) =>
        normalizeText(turn.text) === normalizeText(users[i + added].text));
      const offset = prepend ? added : 0;
      for (let i = 0; i < old.length && i + offset < users.length; i++) {
        const before = old[i], after = users[i + offset];
        if (normalizeText(before.text) !== normalizeText(after.text)) break;
        if (before.turnId === after.turnId) continue;
        if (!before.turnId?.startsWith("row:") || liveIds.has(before.turnId)) break;
        const request = annotations.get(before.turnId);
        if (request) {
          annotations.delete(before.turnId);
          annotations.set(after.turnId, request);
        }
      }
    }
    const user = users.at(-1);
    if (send && send.expires >= Date.now() && matches(send, user) && !send.before.has(user.turnId) &&
        (users.length > send.before.size || send.blankId ||
          (messages.length === 200 && send.before.has(users.at(-2)?.turnId)))) {
      outgoing = null;
      if (send.annotation) {
        annotations.set(user.turnId, send.requestId);
        if (send.recovered) acknowledge(send.requestId);
      }
    }
    // A provider can detach every row for one or more syncs before rebuilding.
    if (annotations.size && users.length) {
      annotatedUsers = users.map(({ turnId, text }) => ({ turnId, text }));
      rememberFolds(users);
    }
  }

  // Check the turn *in the assigned conversation*. A match on the start page
  // is never evidence of ownership of the next URL.
  async function transferBlank() {
    const move = migration;
    if (!move || move.running || move.scope !== scope || loadingDocument) return;
    const { source, scope: destination } = move;
    const receipt = source.transfer;
    if (!receipt) return;
    const user = userTurns(latest)[receipt.position];
    if (!user) return; // Wait for the assigned transcript to hydrate.
    move.running = true;
    const key = noteKey(), name = titleKey();
    try {
      // A marker-only handoff has no note or title to write. Its fold
      // is checked separately before painting the transcript.
      if ((!source.text && !source.title) || receipt.expires < Date.now() || !matches(receipt, user)) {
        shelveDraft();
        return;
      }
      const saved = await read({ [key]: "", [name]: "" });
      if (migration !== move || scope !== destination) return;
      if (!matches(receipt, userTurns(latest)[receipt.position])) {
        move.running = false;
        return;
      }
      // Never merge into a destination that has its own notes or was edited
      // while the provider was loading.
      if (move.edited || saved[key] || saved[name] || notes.value || privateTitle ||
          pendingWrites.has(key) || pendingWrites.has(name)) {
        if (saved[key] !== source.text || saved[name] !== source.title) {
          shelveDraft();
          return;
        }
      } else {
        const writes = {};
        if (source.text) writes[key] = source.text;
        if (source.title) writes[name] = source.title;
        if (Object.keys(writes).length) {
          if (storage) await storage.set(writes);
          else for (const [field, value] of Object.entries(writes)) localStorage.setItem(field, JSON.stringify(value));
        }
      }
      const result = await read({ [key]: "", [name]: "" });
      if (migration !== move || scope !== destination || drafts.current?.id !== source.id) return;
      if (result[key] !== source.text || result[name] !== source.title || move.edited) {
        shelveDraft();
        return;
      }
      notes.value = result[key];
      titleInput.value = privateTitle = result[name];
      drafts.current = null;
      migration = null;
      persistDrafts();
      refreshTitle();
    } catch {
      if (scope === destination) {
        byId("saveState").textContent = t("notSaved");
        bridge.showToast(t("preferenceFailed"));
      }
    }
  }

  async function openDocument(provider, id, historyTraversal = false) {
    const nextScope = provider + ":" + id;
    if (scope === nextScope) return;
    const revision = ++documentRevision;
    foldCheck = foldWrite = pendingReply = null;
    replyComplete = false;
    checkedUsers = [];
    savedFolds = [];
    const carry = canAssign(blank, provider, id, historyTraversal);
    const explicitSwitch = waitingForRoute;
    migration = null;
    if (scope && !carry) {
      bridge.resetDraft();
      annotations.clear();
      annotatedUsers = [];
      outgoing = uncertainComment = null;
      question.close();
      questionText.value = "";
      byId("excerpt").textContent = "";
      annotationDraft = null;
      editingRequest = null;
      failedDrafts = [];
      updateDrafts();
      clearSelection();
      if (cover) {
        cover = { top: 0, sidebar: 0, noteTop: 0 };
        rememberCover();
      }
    }
    waitingForRoute = false;
    clearTimeout(switchingTimer);
    clearTimeout(settleTimer);
    settling = false;
    if (!carry) unknownReply = false;
    revealedReply = false;
    generating = false;
    previousTail = null;
    latest = [];
    blank = null;
    scope = nextScope;
    loadingDocument = true;
    clearCell();
    privateTitle = "";
    notes.value = titleInput.value = "";
    titleInput.disabled = notes.disabled = true;
    byId("saveState").textContent = "";
    refreshRecovery();
    refreshTitle();
    try {
      await tab;
      if (revision !== documentRevision) return;
      readDrafts(provider);
      const source = drafts.current;
      if (isBlank(id)) {
        if (source && (source.scope !== scope || source.transfer?.destination || explicitSwitch || historyTraversal)) shelveDraft();
        blank = drafts.current ||= { provider, scope, id: crypto.randomUUID(), text: "", title: "" };
        if (blank.transfer?.expires < Date.now()) delete blank.transfer;
        persistDrafts();
        notes.value = blank.text;
        titleInput.value = privateTitle = blank.title;
        byId("saveState").textContent = t("inThisTab");
      } else {
        if (source && !explicitSwitch && canAssign(source, provider, id, historyTraversal)) {
          source.transfer.destination = id;
          persistDrafts();
          migration = { source, scope };
        } else if (source) shelveDraft();
        const key = noteKey(), name = titleKey();
        const data = await read({ [key]: "", [name]: "" });
        if (revision !== documentRevision) return;
        notes.value = data[key] || "";
        titleInput.value = privateTitle = data[name] || "";
        byId("saveState").textContent = t("localOnly");
      }
      readReadingState();
      if (cover && carry) rememberCover();
      titleInput.disabled = notes.disabled = false;
    } catch {
      if (revision !== documentRevision) return;
      byId("saveState").textContent = t("notSaved");
      bridge.showToast(t("preferenceFailed"));
    } finally {
      if (revision === documentRevision) {
        loadingDocument = false;
        restoreCoveredDraft();
        syncTranscript();
        refreshTitle();
        root.classList.remove("switching-document");
        transferBlank();
      }
    }
  }

  function showNotes(open) {
    notesOpen = open;
    notePanel.hidden = !open && !cover;
    root.classList.toggle("with-notes", open);
    byId("notesButton").setAttribute("aria-expanded", String(open));
    if (open && !cover) notes.focus({ preventScroll: true });
    scheduleMask();
  }

  const coverKey = "shikiNotesOnly";
  const draftKey = "shikiCoveredDraft";
  const filesKey = "shikiCoveredFiles";

  function reflectCover() {
    root.classList.toggle("notes-only", !!cover);
    notePanel.hidden = !cover && !notesOpen;
    const action = byId("coverButton");
    const label = t(cover ? "returnToDocument" : "notesOnly");
    action.dataset.i18nAriaLabel = cover ? "returnToDocument" : "notesOnly";
    action.setAttribute("aria-label", label);
    action.setAttribute("aria-pressed", String(!!cover));
    action.querySelector("span").hidden = !cover;
    action.title = label + " · " + byId("shortcut").selectedOptions[0].textContent;
    refreshTitle();
    scheduleMask();
  }

  // Write the privacy decision first and independently of the draft size.
  // The replacement frame reads it synchronously, before releasing view-loading.
  function rememberCover() {
    if (!cover) return;
    try {
      sessionStorage.setItem(coverKey, "1");
      const { top, sidebar, noteTop, comment } = cover;
      const composers = bridge.composerSnapshot();
      const commentSend = outgoing?.annotation ? outgoing : uncertainComment;
      const state = {
        commentSend: commentSend && { ...commentSend, before: [...commentSend.before] },
        tabId, scope, blankId: blank?.id, top, sidebar, noteTop, comment, notesOpen,
        composers: composers.map(({ text, requestId }) => ({ text, requestId })),
        focusPrompt: cover.focus === prompt,
        question: currentDraft(), failedDrafts, pending: annotationDraft
      };
      sessionStorage.removeItem(filesKey);
      sessionStorage.setItem(draftKey, JSON.stringify(state));
      const files = composers.map(item => item.images);
      if (files.some(list => list.length)) sessionStorage.setItem(filesKey, JSON.stringify(files));
    } catch {
      bridge.showToast(t("notSaved"));
    }
  }

  function restoreCoveredDraft() {
    if (!cover?.restoring) return;
    cover.restoring = false;
    try {
      const saved = JSON.parse(sessionStorage.getItem(draftKey) || "null");
      if (!saved || saved.tabId !== tabId || saved.scope !== scope || saved.blankId !== blank?.id) return;
      const { top, sidebar, noteTop, comment } = saved;
      cover = { top, sidebar, noteTop, comment, focus: saved.focusPrompt ? prompt : null };
      failedDrafts = saved.failedDrafts;
      // A remount cannot establish whether an in-flight send was accepted.
      // Offer its text for review. Never submit it automatically.
      if (saved.pending) failedDrafts.push(saved.pending);
      if (saved.commentSend?.expires >= Date.now()) {
        outgoing = { ...saved.commentSend, before: new Set(saved.commentSend.before), recovered: true };
      }
      loadDraft(saved.question);
      showNotes(saved.notesOpen);
      const files = JSON.parse(sessionStorage.getItem(filesKey) || "[]");
      const composers = saved.composers || [{ text: saved.prompt || "" }];
      bridge.restoreComposers(composers.map((item, i) => ({ ...item, images: saved.composers ? files[i] || [] : files })));
      for (const draft of [...composers, ...failedDrafts, saved.question]) {
        if (draft.requestId) bridge.notifyHost("check-receipt", { requestId: draft.requestId });
      }
    } catch {
      bridge.showToast(t("notSaved"));
    }
  }

  function toggleCover() {
    if (!cover) {
      const selection = window.getSelection();
      cover = {
        top: scroller.scrollTop, sidebar: document.querySelector(".conversation-list").scrollTop,
        focus: document.activeElement, range: selection.rangeCount ? selection.getRangeAt(0).cloneRange() : null,
        comment: question.open, noteTop: notes.scrollTop
      };
      question.close();
      panel.close();
      byId("desktop-feature").close();
      clearSelection();
      bridge.closeMenu();
      showTools(false);
      reflectCover();
      rememberCover();
      notes.focus({ preventScroll: true });
    } else {
      if (cover.restoring && loadingDocument) return;
      const restore = cover;
      cover = null;
      try {
        for (const key of [coverKey, draftKey, filesKey]) sessionStorage.removeItem(key);
      } catch { bridge.showToast(t("notSaved")); }
      reflectCover();
      scroller.scrollTop = restore.top;
      document.querySelector(".conversation-list").scrollTop = restore.sidebar;
      notes.scrollTop = restore.noteTop;
      if (restore.comment) ask(byId("excerpt").textContent);
      if (restore.focus?.isConnected) restore.focus.focus({ preventScroll: true });
      if (restore.range?.commonAncestorContainer.isConnected) {
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(restore.range);
      }
    }
  }

  // Expose complete blocks only. A list, table, code sample, or image is an
  // atomic block, so the reader never sees a malformed partial structure.
  function visibleMessages(messages, display, inProgress) {
    const answer = messages.at(-1);
    if (!inProgress || answer?.author !== "assistant" || display === "live") return messages;
    const complete = messages.slice(0, -1);
    if (display === "paragraph") {
      const blocks = answer.blocks?.slice(0, -1);
      if (blocks?.length) complete.push({ author: "assistant", blocks, text: "" });
      else if (!answer.blocks?.length) {
        const text = (answer.text || "").split(/\n\s*\n/).slice(0, -1).join("\n\n");
        if (text) complete.push({ author: "assistant", text });
      }
    }
    return complete;
  }

  function setExpanded(node, control, expanded) {
    node.dataset.expanded = String(expanded);
    node.classList.toggle("folded-turn", !expanded);
    control.setAttribute("aria-expanded", String(expanded));
    const user = node.dataset.author === "user";
    const key = user ? (expanded ? "hideQuestion" : "showQuestion") : (expanded ? "hideAnswer" : "showAnswer");
    control.title = t(key);
    control.setAttribute("aria-label", control.title);
    if (!user) control.textContent = control.title;
  }

  function decorate(node, fold, comment) {
    const control = node.querySelector(":scope > .turn-control");
    if (!fold && !comment) {
      if (control) control.remove();
      node.classList.remove("folded-turn");
      return;
    }
    if (control) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "turn-control";
    if (node.dataset.author === "user") {
      button.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-comments"/></svg>';
    }
    node.prepend(button);
    setExpanded(node, button, node.dataset.expanded === "true" || (!fold && node.dataset.expanded !== "false"));
    button.addEventListener("click", () => {
      setExpanded(node, button, node.dataset.expanded !== "true");
      clearCell();
      scheduleMask();
    });
  }

  function paintMessages() {
    // Keep recovered folds in place from the very first rendered frame.
    if (!settingsRead || waitingForRoute || loadingDocument || foldCheck) return;
    const display = mode();
    const manualReveal = display === "instant" && unknownReply && !revealedReply && !generating;
    byId("revealReply").hidden = !manualReveal;
    const pending = display === "instant" ? (generating && !revealedReply) || manualReveal : generating || settling;
    const rows = visibleMessages(latest, display, pending);
    bridge.renderDocumentContent(rows);
    scheduleMask();
    if (prefs.shikiLibrary && latest.length) bridge.finishStartup();
  }

  function decorateRows(rows) {
    const display = mode();
    if (!setting("shikiFold") && display !== "manual" && !annotations.size && !rows.some(row => row.annotationId)) return;
    // Read the identity of the actual displayed row, including a pending local echo.
    const nodes = transcript.children;
    const offset = Math.max(0, rows.length - nodes.length);
    for (let index = 0; index < nodes.length; index++) {
      const item = rows[index + offset];
      if (!item) continue;
      const node = nodes[index];
      if (item.author === "user") {
        decorate(node, setting("shikiFold") || !!item.annotationId || annotations.has(item.turnId), false);
      } else {
        const previous = rows[index + offset - 1];
        const comment = previous?.author === "user" && (previous.annotationId || annotations.has(previous.turnId));
        decorate(node, display === "manual", comment);
      }
    }
  }

  function updateMessages(messages, busy, complete = false) {
    const current = messages.at(-1);
    const prior = previousTail;
    const changed = prior && (prior.author !== current?.author || prior.text !== current?.text);
    // Prepending older history leaves the current question and reply in place.
    // Array length alone cannot distinguish that update from a new exchange.
    const lastQuestion = messages.at(-2), previousQuestion = latest.at(-2);
    const nextQuestion = lastQuestion?.author === "user" && lastQuestion.turnId !== previousQuestion?.turnId &&
      (lastQuestion.text !== previousQuestion?.text || changed ||
        messages.slice(0, -2).some(row => row.turnId === previousQuestion?.turnId));
    const newTurn = current?.author !== "assistant" || prior?.author !== "assistant" || nextQuestion;
    const submittedAnswer = outgoing && messages.at(-2)?.author === "user" &&
      matches(outgoing, messages.at(-2)) && !outgoing.before.has(messages.at(-2).turnId);
    if (newTurn) revealedReply = false;
    // Instant never treats a pause as completion. Without a Stop → idle
    // transition or a provider completion marker, the reader chooses when
    // to reveal a newly arriving answer. Static history stays readable.
    replyComplete = !busy && (complete || generating);
    if (current?.author !== "assistant" || replyComplete) unknownReply = false;
    else if (busy || changed || submittedAnswer || (prior && newTurn)) unknownReply = true;
    latest = messages;
    if (migration) transferBlank();
    previousTail = current;
    generating = busy;
    if (busy || current?.author !== "assistant" || mode() === "live" || mode() === "instant") {
      clearTimeout(settleTimer);
      settling = false;
    } else if (prior && (prior.author !== current.author || prior.text !== current.text)) {
      clearTimeout(settleTimer);
      settling = true;
      settleTimer = setTimeout(() => {
        settling = false;
        paintMessages();
      }, 650);
    }
    syncTranscript();
  }

  function sent(requestId, text, annotation, row) {
    uncertainComment = null;
    outgoing = {
      requestId, annotation, text: normalizeText(text), blankId: blank?.id,
      before: new Set(userTurns(latest).map(item => item.turnId)),
      expires: Date.now() + transferLifetime
    };
    let preparation;
    if (blank && (!blank.transfer || blank.transfer.uncertain)) {
      blank.transfer = {
        requestId, text: outgoing.text, expires: outgoing.expires, position: outgoing.before.size,
        known: bridge.conversationIds()
      };
      const receipt = blank.transfer;
      if (annotation) {
        preparation = turnFingerprint(requestId, receipt.text).then(fingerprint => {
          if (blank?.transfer !== receipt) return;
          receipt.fingerprint = fingerprint;
          persistDrafts();
        }).catch(() => bridge.showToast(t("notSaved")));
      } else {
        try { persistDrafts(); } catch { bridge.showToast(t("notSaved")); }
      }
    }
    if (annotation && row) row.annotationId = requestId;
    const node = transcript.lastElementChild;
    if (node && (annotation || setting("shikiFold"))) decorate(node, true, false);
    if (annotation) tail().scrollIntoView({ block: "nearest" });
    return preparation;
  }

  function clearSelection() {
    selectedText = "";
    selectionTools.hidden = true;
  }

  function selectedPassage() {
    if (document.activeElement === notes && notes.selectionStart !== notes.selectionEnd) {
      return { text: notes.value.slice(notes.selectionStart, notes.selectionEnd).trim(), rect: notes.getBoundingClientRect(), note: true };
    }
    const selection = window.getSelection();
    if (!selection.rangeCount || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    if (!transcript.contains(range.commonAncestorContainer)) return null;
    return { text: selection.toString().trim(), rect: range.getBoundingClientRect(), note: false };
  }

  function positionNear(element, rect) {
    const bounds = element.getBoundingClientRect();
    const x = Math.max(10, Math.min(rect.left, innerWidth - bounds.width - 10));
    const above = rect.top - bounds.height - 8;
    const y = above > 10 ? above : Math.max(10, Math.min(rect.bottom + 8, innerHeight - bounds.height - 10));
    element.style.left = x / scale() + "px";
    element.style.top = y / scale() + "px";
  }

  function offerSelection() {
    if (cover || panel.open || question.open || waitingForRoute || selectionTools.contains(document.activeElement)) return;
    const passage = selectedPassage();
    if (!passage?.text || passage.rect.bottom < 0 || passage.rect.top > innerHeight) return clearSelection();
    selectedText = passage.text;
    byId("keepSelection").hidden = passage.note;
    selectionTools.hidden = false;
    positionNear(selectionTools, passage.rect);
  }

  function saveSelection() {
    if (!selectedText || notes.disabled) return;
    notes.value += (notes.value.trim() ? "\n\n" : "") + selectedText;
    notes.dispatchEvent(new Event("input"));
    window.getSelection().removeAllRanges();
    clearSelection();
    showNotes(true);
    notes.setSelectionRange(notes.value.length, notes.value.length);
    notes.scrollTop = notes.scrollHeight;
  }

  function ask(excerpt) {
    if (cover || waitingForRoute) return;
    const rect = selectionTools.hidden ? null : selectionTools.getBoundingClientRect();
    clearSelection();
    // Choosing another passage starts a separate question. Keep the earlier
    // text and its original quote together, including a pending receipt ID.
    const previous = currentDraft();
    if (previous.text && excerpt && excerpt !== previous.excerpt) {
      failedDrafts.push(previous);
      loadDraft({ text: "", excerpt, requestId: null });
    } else setExcerpt(excerpt || (previous.text ? previous.excerpt : ""));
    question.style.removeProperty("top");
    question.style.removeProperty("left");
    if (!question.open) question.showModal();
    if (rect) positionNear(question, rect);
    questionText.focus();
  }

  function setExcerpt(excerpt) {
    byId("excerpt").textContent = excerpt;
    byId("excerpt").hidden = !excerpt;
    const destination = byId("questionDestination");
    const recipient = t("sendTo", [bridge.provider()]);
    destination.textContent = prefs.shikiLibrary
      ? t(excerpt ? "sendExcerpt" : "sendQuestion")
      : recipient;
    byId("askSubmit").setAttribute("aria-description", recipient);
  }

  function currentDraft() {
    return { text: questionText.value, excerpt: byId("excerpt").textContent, requestId: editingRequest };
  }

  function updateDrafts() {
    const button = byId("otherDraft");
    button.hidden = !failedDrafts.length;
    button.textContent = t("switchDraft", [failedDrafts.length]);
    button.setAttribute("aria-label", button.textContent);
  }

  function loadDraft(draft) {
    editingRequest = draft.requestId;
    questionText.value = draft.text;
    setExcerpt(draft.excerpt);
    updateDrafts();
  }

  function switchDraft() {
    const next = failedDrafts.shift();
    if (!next) return;
    const current = currentDraft();
    if (current.text || current.excerpt) failedDrafts.push(current);
    loadDraft(next);
    questionText.focus();
  }

  function askQuestion(event) {
    event.preventDefault();
    const text = questionText.value.trim();
    if (!text || annotationDraft) return;
    const excerpt = byId("excerpt").textContent;
    const quote = excerpt ? excerpt.split("\n").map((line) => "> " + line).join("\n") + "\n\n" : "";
    const requestId = bridge.submitPrompt(quote + text);
    if (!requestId) return;
    annotationDraft = { requestId, text, excerpt };
    editingRequest = null;
    setExcerpt("");
    questionText.value = "";
    question.close();
    byId("askSubmit").disabled = true;
  }

  function acknowledge(requestId) {
    const late = uncertainComment?.requestId === requestId;
    if (late) {
      outgoing = uncertainComment;
      uncertainComment = null;
    }
    const index = failedDrafts.findIndex(draft => draft.requestId === requestId);
    if (index === -1 && editingRequest !== requestId) return late;
    if (index !== -1) failedDrafts.splice(index, 1);
    if (editingRequest === requestId) loadDraft({ text: "", excerpt: "", requestId: null });
    else updateDrafts();
    rememberCover();
    return true;
  }

  function sendResult(result) {
    if (!result.ok) {
      if (outgoing?.requestId === result.requestId) {
        if (outgoing.annotation && result.reason === "send-failed") uncertainComment = outgoing;
        outgoing = null;
      }
      if (blank?.transfer?.requestId === result.requestId) {
        if (result.reason === "send-failed") blank.transfer.uncertain = true;
        else delete blank.transfer;
        try { persistDrafts(); } catch { bridge.showToast(t("notSaved")); }
      }
      for (const [turn, request] of annotations) {
        if (request === result.requestId) annotations.delete(turn);
      }
    }
    const saved = annotationDraft;
    if (!saved || saved.requestId !== result.requestId) return;
    annotationDraft = null;
    byId("askSubmit").disabled = false;
    if (!result.ok && result.reason !== "cancelled") {
      // The next question can be started while the first waits for the host.
      // A failure must keep both texts and both excerpts without retrying.
      if (questionText.value || (question.open && byId("excerpt").textContent)) {
        failedDrafts.push(saved);
        updateDrafts();
      } else {
        loadDraft(saved);
        if (!cover && !waitingForRoute) ask(saved.excerpt);
        else if (cover) cover.comment = true;
      }
    }
    rememberCover();
  }

  // Two transparent layers blur pixels above and below a reading window.
  // They never intercept pointer or keyboard input.
  const mask = byId("readingMask");
  let yPosition = null;
  let maskFrame = 0;

  function scheduleMask() {
    if (!prefs.shikiBand || cover || waitingForRoute) {
      mask.hidden = true;
      return;
    }
    if (maskFrame) return;
    maskFrame = requestAnimationFrame(() => {
      maskFrame = 0;
      if (!prefs.shikiBand || cover || waitingForRoute) return;
      const box = document.querySelector(".document-page").getBoundingClientRect();
      const viewport = scroller.getBoundingClientRect();
      const top = Math.max(box.top, viewport.top);
      const bottom = Math.min(box.bottom, viewport.bottom);
      const height = Math.min(prefs.shikiHeight, Math.max(0, bottom - top));
      const center = prefs.shikiFollow === "center" || yPosition === null ? (top + bottom) / 2 : yPosition;
      const start = Math.min(bottom - height, Math.max(top, center - height / 2));
      const zoom = scale();
      mask.hidden = false;
      mask.style.top = top / zoom + "px";
      mask.style.left = box.left / zoom + "px";
      mask.style.width = box.width / zoom + "px";
      mask.style.height = Math.max(0, bottom - top) / zoom + "px";
      mask.style.setProperty("--blur", prefs.shikiBlur + "px");
      mask.firstElementChild.style.height = (start - top) / zoom + "px";
      mask.lastElementChild.style.height = Math.max(0, bottom - start - height) / zoom + "px";
    });
  }

  function clearCell() {
    transcript.querySelector(".current-cell")?.classList.remove("current-cell");
    byId("sheetCell").textContent = "A1";
    byId("formulaText").textContent = "";
  }

  function selectCell(event) {
    if (prefs.shikiStyle !== "spreadsheet") return;
    const cell = event.target.closest(".msg");
    clearCell();
    if (!cell || cell.classList.contains("folded-turn")) return;
    cell.classList.add("current-cell");
    byId("sheetCell").textContent = "A" + (Array.prototype.indexOf.call(transcript.children, cell) + 1);
    if (!prefs.shikiBand && cell.dataset.author !== "user") {
      const block = [...cell.children].find((child) => !child.matches("button") && child.textContent.trim());
      byId("formulaText").textContent = block?.textContent.trim() || "";
    }
  }

  function bindControls() {
    const mac = navigator.platform.startsWith("Mac");
    for (const letter of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
      if (letter === "D") continue; // Reserved for Chrome's Docs style toggle.
      byId("shortcut").add(new Option((mac ? "⌥ ⇧ " : "Alt + Shift + ") + letter, letter));
    }
    byId("libraryButton").onclick = () => setPreference("shikiLibrary", !prefs.shikiLibrary);
    byId("recoverNotes").onclick = recoverNotes;
    byId("notesButton").onclick = () => showNotes(!notesOpen);
    byId("closeNotes").onclick = () => showNotes(false);
    byId("coverButton").onclick = toggleCover;
    byId("libraryTools").onclick = () => showTools(!root.classList.contains("show-tools"));
    byId("libraryView").onclick = () => {
      bridge.closeMenu();
      clearSelection();
      panel.showModal();
      byId("libraryView").setAttribute("aria-expanded", "true");
    };
    byId("closeView").onclick = () => panel.close();
    panel.addEventListener("close", () => byId("libraryView").setAttribute("aria-expanded", "false"));
    for (const dialog of [panel, question]) {
      dialog.addEventListener("click", (event) => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
      });
    }
    for (const button of styleChoices) {
      button.onclick = () => {
        setPreference("shikiStyle", button.dataset.style);
        panel.close();
      };
    }
    byId("smaller").onclick = () => setPreference("shikiScale", Math.max(80, prefs.shikiScale - 10));
    byId("larger").onclick = () => setPreference("shikiScale", Math.min(160, prefs.shikiScale + 10));
    byId("resetScale").onclick = () => setPreference("shikiScale", 100);
    for (const control of controls) {
      control.addEventListener("input", () => {
        const value = control.type === "checkbox" ? control.checked
          : control.type === "range" ? control.valueAsNumber : control.value;
        setPreference(control.dataset.pref, value);
      });
    }
    titleInput.addEventListener("input", () => {
      privateTitle = titleInput.value.trim();
      refreshTitle();
      save(titleKey(), privateTitle);
    });
    titleInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") panel.close();
    });
    notes.addEventListener("input", () => {
      clearSelection();
      save(noteKey(), notes.value);
    });
    byId("revealReply").onclick = () => {
      revealedReply = true;
      syncPendingReply();
      paintMessages();
    };
    byId("askMargin").onclick = () => ask("");
    byId("toolbarComment").onclick = () => ask(selectedText);
    byId("toolbarComment").onmousedown = (event) => event.preventDefault();
    byId("askSelection").onclick = () => ask(selectedText);
    byId("keepSelection").onclick = saveSelection;
    selectionTools.onmousedown = (event) => event.preventDefault();
    byId("otherDraft").onclick = switchDraft;
    questionText.addEventListener("input", () => { editingRequest = null; });
    byId("cancelQuestion").onclick = () => question.close();
    byId("questionForm").addEventListener("submit", askQuestion);
    questionText.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) askQuestion(event);
    });
    document.addEventListener("selectionchange", offerSelection);
    notes.addEventListener("select", offerSelection);
    scroller.addEventListener("scroll", () => {
      clearSelection();
      scheduleMask();
    }, { passive: true });
    scroller.addEventListener("pointermove", (event) => {
      if (!prefs.shikiBand || prefs.shikiFollow !== "pointer") return;
      yPosition = event.clientY;
      scheduleMask();
    }, { passive: true });
    scroller.addEventListener("pointerdown", (event) => {
      if (!prefs.shikiBand || prefs.shikiFollow === "center") return;
      yPosition = event.clientY;
      scheduleMask();
    });
    scroller.addEventListener("focusin", (event) => {
      if (!prefs.shikiBand || !event.target.closest(".document-page")) return;
      const bounds = event.target.getBoundingClientRect();
      yPosition = (bounds.top + bounds.bottom) / 2;
      scheduleMask();
    });
    scroller.addEventListener("click", selectCell);
    new ResizeObserver(scheduleMask).observe(scroller);
    window.addEventListener("resize", () => {
      clearSelection();
      scheduleMask();
    });
    document.addEventListener("keydown", (event) => {
      if (event.isComposing || event.repeat) return;
      if (event.altKey && event.shiftKey && !event.metaKey && !event.ctrlKey && event.code === "Key" + prefs.shikiShortcut) {
        event.preventDefault();
        event.stopPropagation();
        toggleCover();
      } else if (event.key === "Escape" && !question.open && !panel.open) {
        if (!selectionTools.hidden) clearSelection();
        else if (root.classList.contains("show-tools")) showTools(false);
        else if (notesOpen && !cover) showNotes(false);
      }
    }, true);
  }

  async function connect(callbacks) {
    bridge = callbacks;
    bindControls();
    try {
      if (sessionStorage.getItem(coverKey) === "1") {
        cover = { top: 0, sidebar: 0, noteTop: 0, restoring: true };
        reflectCover();
      }
    } catch {
      // If storage cannot be checked, require an explicit return before showing any chat.
      cover = { top: 0, sidebar: 0, noteTop: 0 };
      reflectCover();
    }
    globalThis.chrome?.storage?.onChanged?.addListener(changed);
    titleInput.disabled = true;
    try {
      Object.assign(prefs, await read(defaults));
    } catch {
      // Keep the quiet surface while a storage error prevents reading preferences.
      prefs.shikiLibrary = true;
      bridge.showToast(t("preferenceFailed"));
    }
    if (document.readyState === "loading") {
      await new Promise((resolve) => document.addEventListener("DOMContentLoaded", resolve, { once: true }));
    }
    settingsRead = true;
    applyPreferences();
    root.classList.remove("view-loading");
  }

  return {
    connect, switching, acknowledge, rememberCover, refreshTitle, openDocument, updateMessages, decorateRows, sent, sendResult, toggleCover,
    isPublic: () => prefs.shikiLibrary, covered: () => !!cover || waitingForRoute,
    rememberTitle: (value) => { originalTitle = value; }, currentTitle: () => originalTitle,
    title, tail, quiet
  };
})();
