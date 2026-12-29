// Run against the packaged MV3 extension. All provider requests are local fixtures.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const extension = path.resolve(__dirname, "../dist/chrome-webstore");
const evidence = path.resolve(process.env.SHIKI_EVIDENCE || "dist/library-checks");
const origin = "https://chatgpt.com";
const article = "How does wind move water?";
const reply = "Coastal winds move the surface layer offshore.";
const field = (surface, role, name) => surface.getByRole(role, { name, exact: true });
const button = (surface, name) => field(surface, "button", name);
const errors = [];
const checks = [];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

function provider(blank) {
  return `<!DOCTYPE html><html><head><title>Oceanography - ChatGPT</title></head>
  <body><main>${blank ? "" : `<div data-message-author-role="user">${article}</div>
    <div data-message-author-role="assistant"><div class="markdown"><p>${reply}</p></div></div>`}
  </main><textarea id="prompt-textarea"></textarea><button data-testid="send-button">Send</button>
  <script>
    const composer = document.querySelector("textarea");
    const main = document.querySelector("main");
    window.sent = [];
    window.confirmMessage = () => {
      const prompt = composer.value;
      composer.value = "";
      if (window.destination && location.pathname === "/") history.pushState({}, "", "/c/" + window.destination);
      const user = document.createElement("div");
      user.dataset.messageAuthorRole = "user";
      user.textContent = prompt;
      main.appendChild(user);
      const answer = document.createElement("div");
      answer.dataset.messageAuthorRole = "assistant";
      answer.setAttribute("aria-busy", "false");
      answer.innerHTML = '<div class="markdown"><p>New response.</p></div>';
      main.appendChild(answer);
    };
    document.querySelector("button").onclick = () => {
      window.sent.push(composer.value);
      if (window.fullDestination) {
        location.assign("/c/" + window.fullDestination);
        return;
      }
      if (!window.delayConfirmation) window.confirmMessage();
    };
  </script></body></html>`;
}

async function until(predicate, label) {
  const deadline = Date.now() + 15000;
  while (!await predicate()) {
    if (Date.now() > deadline) throw new Error("Timed out waiting for " + label);
    await delay(60);
  }
}

async function capture(ui, name) {
  const { page, frame } = ui;
  await frame.locator("body").evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const snapshot = await frame.locator("body").ariaSnapshot();
  fs.writeFileSync(path.join(evidence, name + ".yml"), snapshot);
  fs.writeFileSync(path.join(evidence, name + ".provider.yml"), await page.locator("body").ariaSnapshot());
  const overflow = await frame.locator("body").evaluate(() =>
    ["body", ".editor-body", ".document-page", "#notesPanel", "#question[open]", "#viewOptions[open]"]
      .filter(selector => {
        const element = document.querySelector(selector);
        return element?.clientWidth && element.scrollWidth > element.clientWidth + 2;
      }));
  await page.screenshot({ path: path.join(evidence, name + ".png"), animations: "disabled" });
  checks.push({ name, viewport: page.viewportSize(), overflow, title: await page.title(), route: new URL(page.url()).pathname });
  assert.deepEqual(overflow, [], name);
  console.log("Checked", name);
}

async function workspace(context, viewport, route = "/c/one") {
  const page = await context.newPage();
  await page.setViewportSize(viewport);
  const frame = page.frameLocator("#shiki-docs-skin-frame");
  const click = name => button(frame, name).click();
  const input = name => field(frame, "textbox", name);
  const comment = () => button(frame.locator("article"), "Add comment").click();
  const submit = () => button(frame.locator("#question"), "Ask").click();
  const mode = async value => {
    await click("View");
    await field(frame, "combobox", "Responses").selectOption(value);
    await button(frame.locator("#viewOptions"), "Close").click();
  };
  await page.goto(origin + route);
  await button(frame, "View").waitFor({ timeout: 16000 });
  await until(() => frame.locator("#localNotes").isEnabled(), "document storage");
  return { page, frame, click, input, comment, submit, mode };
}

async function checkCover(ui, label) {
  const { page, frame, click, input, comment } = ui;
  const shortcut = () => page.keyboard.press("Alt+Shift+n");
  const main = frame.locator(".document-transcript");
  await click("Notes");
  await input("Personal notes").fill("Bring the field guide.");
  await click("Notes");
  await comment();
  await input("Question").fill("Unsent comment");
  await shortcut();
  await button(frame, "Return to document").waitFor();
  await capture(ui, label + "-covered");
  await page.evaluate(() => document.querySelector("#shiki-docs-skin-frame").remove());
  for (const step of ["remount", "reload"]) {
    if (step === "reload") await page.reload();
    await button(frame, "Return to document").waitFor({ timeout: 15000 });
    await until(async () => await page.title() === "Notes", "covered title");
    await until(async () => await input("Personal notes").inputValue() === "Bring the field guide.", "restored notes");
    assert.equal(await main.isVisible(), false);
    assert(!await frame.locator("body").innerText().then(value => value.includes(reply)));
    await capture(ui, label + "-" + step);
  }
  await shortcut();
  await input("Question").waitFor();
  assert.equal(await input("Question").inputValue(), "Unsent comment");
  await capture(ui, label + "-returned");
  await button(frame.locator("#question"), "Close").click();
  await click("Library mode");
  await input("Message").fill("Unsent composer text");
  await shortcut();
  await button(frame, "Return to document").waitFor();
  await page.reload();
  await button(frame, "Return to document").waitFor({ timeout: 15000 });
  await until(() => frame.locator("#localNotes").isEnabled(), "notes");
  await click("Return to document");
  assert.equal(await input("Message").innerText(), "Unsent composer text");
  await click("Library mode");
  await page.reload();
  await button(frame, "View").waitFor();
}

async function checkComments(ui, label) {
  const { page, frame, click, input, comment, submit, mode } = ui;
  const question = input("Question");
  await page.evaluate(() => { window.delayConfirmation = true; });
  await comment();
  await question.fill("Pending question A");
  await submit();
  await until(async () => await page.evaluate(() => window.sent.length === 1), "delayed submit");
  const folded = button(frame, "Show question");
  assert.equal(await folded.count(), 2);
  await mode("manual");
  assert.equal(await folded.count(), 2);
  assert.equal(await frame.getByText("Pending question A", { exact: true }).isVisible(), false);
  await capture(ui, label + "-pending");
  await comment();
  await question.fill("New draft B");
  const swap = button(frame, "Switch draft (1)");
  await swap.waitFor({ timeout: 12000 });
  assert.equal(await question.inputValue(), "New draft B");
  assert.match(await frame.getByRole("status").filter({ hasText: "Check the document" }).innerText(),
    /Check the document/);
  await capture(ui, label + "-failed");
  await swap.click();
  assert.equal(await question.inputValue(), "Pending question A");
  await capture(ui, label + "-recovered");
  await swap.click();
  assert.equal(await question.inputValue(), "New draft B");
  assert.deepEqual(await page.evaluate(() => window.sent), ["Pending question A"]);
  // Only A has reached the provider. Its belated receipt must leave B intact.
  await page.evaluate(() => window.confirmMessage());
  await swap.waitFor({ state: "hidden" });
  assert.equal(await question.inputValue(), "New draft B");
  await button(frame.locator("#question"), "Close").click();
  await mode("instant");
  await frame.getByText("New response.", { exact: true }).waitFor();
  assert.equal(await folded.count(), 2);
  assert.equal(await frame.getByText("Pending question A", { exact: true }).isVisible(), false);
  await capture(ui, label + "-confirmed");
  await page.reload();
  await click("Library mode");
  const original = frame.getByText(article, { exact: true });
  await original.waitFor();
  await button(frame.locator(".toolbar-zone"), "Add comment").click();
  await question.fill(article);
  await submit();
  await frame.getByText("New response.", { exact: true }).waitFor();
  assert.equal(await folded.count(), 1);
  assert.equal(await button(frame, "Hide answer").count(), 1);
  assert.equal(await original.first().isVisible(), true);
  await click("Hide answer");
  assert.equal(await frame.getByText(reply, { exact: true }).isVisible(), true);
  await capture(ui, label + "-duplicate");
  await click("Library mode");
}

async function checkTwoTabs(context, worker, viewport, label) {
  const [a, b] = await Promise.all([workspace(context, viewport, "/"), workspace(context, viewport, "/")]);
  for (const [ui, name] of [[a, "Alpha"], [b, "Beta"]]) {
    await ui.page.bringToFront();
    await ui.page.evaluate(value => { window.destination = value; }, label + name);
    await ui.click("Notes");
    const note = ui.input("Personal notes");
    assert.equal(await note.inputValue(), "");
    await note.fill(name + " notes");
    await ui.click("Notes");
    await ui.click("View");
    assert.equal(await ui.input("Document title").inputValue(), "");
    await ui.input("Document title").fill(name);
    await button(ui.frame.locator("#viewOptions"), "Close").click();
  }
  // Exercise both send orders. Reload the remaining tab while it is still
  // unassigned, after the other tab has moved to its permanent URL.
  const order = [[a, "Alpha"], [b, "Beta"]];
  if (label === "desktop") order.reverse();
  for (const [ui, name] of order) {
    await ui.page.bringToFront();
    if (ui === order[1][0]) {
      await ui.page.reload();
      await button(ui.frame, "View").waitFor({ timeout: 16000 });
      await ui.page.evaluate(value => { window.destination = value; }, label + name);
    }
    await ui.click("Notes");
    const note = ui.input("Personal notes");
    assert.equal(await note.inputValue(), name + " notes");
    assert.equal(await ui.page.title(), name);
    await capture(ui, label + "-" + name + "-blank");
    await ui.click("Notes");
    await ui.comment();
    await ui.input("Question").fill("First question from " + name);
    await ui.submit();
    await ui.frame.getByText("New response.", { exact: true }).waitFor();
    const key = "shikiNotes:ChatGPT:/c/" + label + name;
    const title = "shikiTitle:ChatGPT:/c/" + label + name;
    await until(() => worker.evaluate(async ([key, title, name]) => {
      const record = await chrome.storage.local.get([key, title]);
      return record[key] === name + " notes" && record[title] === name;
    }, [key, title, name]), "verified note and title migration");
    await ui.click("Notes");
    assert.equal(await note.inputValue(), name + " notes");
    await capture(ui, label + "-" + name + "-saved");
  }
  for (const [ui, name] of order) {
    assert.equal(await ui.input("Personal notes").inputValue(), name + " notes");
    assert.equal(await ui.page.title(), name);
  }
  await a.page.close();
  await b.page.close();
}

async function waitForDocument(ui, route) {
  await ui.page.waitForURL(origin + route);
  await button(ui.frame, "View").waitFor({ timeout: 16000 });
  await until(async () => await ui.frame.locator("article").getAttribute("data-conversation-id") === route &&
    await ui.frame.locator("#localNotes").isEnabled(), "initialized " + route);
}

async function noteAndTitle(worker, route) {
  return worker.evaluate(async route => {
    const keys = ["shikiNotes:ChatGPT:" + route, "shikiTitle:ChatGPT:" + route];
    const data = await chrome.storage.local.get(keys);
    return keys.map(key => data[key] ?? null);
  }, route);
}

async function setNote(ui, note, title) {
  await ui.click("View");
  await ui.input("Document title").fill(title);
  await button(ui.frame.locator("#viewOptions"), "Close").click();
  await ui.click("Notes");
  await ui.input("Personal notes").fill(note);
  await until(async () => await ui.page.title() === title, "custom title");
}

async function ask(ui, text) {
  await ui.comment();
  await ui.input("Question").fill(text);
  await ui.submit();
}

async function checkBack(context, worker, viewport, label) {
  const prior = "/c/prior-" + label;
  const ui = await workspace(context, viewport, prior);
  const { page, frame, click, input } = ui;
  const note = "Draft for the new document only.", title = "Lab notebook";
  await click("Notes");
  assert.equal(await input("Personal notes").inputValue(), "");
  await capture(ui, label + "-prior");
  await click("Notes");
  await page.evaluate(() => {
    const main = document.querySelector("main");
    const initial = main.innerHTML;
    addEventListener("popstate", () => {
      main.innerHTML = initial;
      document.title = "Oceanography - ChatGPT";
    });
    history.pushState({}, "", "/");
    main.replaceChildren();
    document.title = "New chat - ChatGPT";
  });
  await waitForDocument(ui, "/");
  await setNote(ui, note, title);
  await click("Notes");
  // Use the very same question that is already in the previous document.
  // A matching string on a history traversal cannot establish ownership.
  await ask(ui, article);
  await frame.getByText("New response.", { exact: true }).waitFor();
  await click("Notes");
  await capture(ui, label + "-before-back");
  assert.deepEqual(await noteAndTitle(worker, prior), [null, null]);
  await page.goBack();
  await waitForDocument(ui, prior);
  await frame.getByText(reply, { exact: true }).waitFor();
  await capture(ui, label + "-after-back");
  assert.deepEqual(await noteAndTitle(worker, prior), [null, null]);
  assert.equal(await input("Personal notes").inputValue(), "");
  assert.equal(await page.title(), "Untitled document");
  await page.goto(origin + "/");
  await waitForDocument(ui, "/");
  await click("Notes");
  assert.equal(await input("Personal notes").inputValue(), "");
  await capture(ui, label + "-empty-recovery");
  await click("Restore previous notes");
  assert.equal(await input("Personal notes").inputValue(), note);
  await until(async () => await page.title() === title, "restored title");
  assert.deepEqual(await noteAndTitle(worker, prior), [null, null]);
  assert.deepEqual(await page.evaluate(() => window.sent), []);
  await capture(ui, label + "-restored-notes");
  await page.close();
}

async function checkAssignment(context, worker, viewport, label) {
  for (const kind of ["single", "full", "delayed", "unrelated"]) {
    const ui = await workspace(context, viewport, "/");
    const { page, frame, click, input } = ui;
    const destination = kind + "-" + label;
    const path = "/c/" + destination;
    const title = kind + " notes", note = "Field guide for " + kind + ".";
    await setNote(ui, note, title);
    await capture(ui, label + "-" + kind + "-before");
    await click("Notes");
    await page.evaluate(({ kind, destination }) => {
      if (kind === "full") window.fullDestination = destination;
      if (kind === "single") window.destination = destination;
    }, { kind, destination });
    const text = kind === "single" ? "π" : "Confirmed after navigation";
    await ask(ui, text);
    if (kind === "delayed" || kind === "unrelated") {
      await frame.getByText("New response.", { exact: true }).waitFor();
      assert.equal(new URL(page.url()).pathname, "/");
      await page.evaluate(({ kind, path }) => {
        history.pushState({}, "", path);
        if (kind === "unrelated") {
          document.querySelector("main div").textContent = "Unrelated question";
        }
        document.title = "Assigned - ChatGPT";
      }, { kind, path });
    }
    await waitForDocument(ui, path);
    if (kind === "unrelated") {
      await button(frame, "Show question").first().click();
      await frame.getByText("Unrelated question", { exact: true }).waitFor();
      assert.deepEqual(await noteAndTitle(worker, path), [null, null]);
    } else {
      await until(async () => await page.title() === title, "assigned title");
      assert.deepEqual(await noteAndTitle(worker, path), [note, title]);
    }
    await click("Notes");
    assert.equal(await input("Personal notes").inputValue(), kind === "unrelated" ? "" : note);
    await capture(ui, label + "-" + kind + "-assigned");
    await click("Notes");
    await click("New document");
    await waitForDocument(ui, "/");
    await click("Notes");
    assert.equal(await input("Personal notes").inputValue(), "");
    assert.equal(await page.title(), "Untitled document");
    assert.equal(await button(frame, "Restore previous notes").isVisible(), kind === "unrelated");
    await capture(ui, label + "-" + kind + "-fresh");
    await page.close();
  }
}

async function checkCommentIdentity(context, viewport, label) {
  const ui = await workspace(context, viewport, "/c/redraw-" + label);
  const { page, frame, input, click, submit } = ui;
  await click("Library mode");
  await input("Message").waitFor();
  const comment = () => button(frame.locator(".toolbar-zone"), "Add comment").click();
  const fold = button(frame, "Show question");
  await comment();
  await input("Question").fill(article);
  await submit();
  await button(frame, "Hide answer").waitFor();
  await capture(ui, label + "-rows-before");
  await page.evaluate(() => {
    const main = document.querySelector("main");
    main.replaceChildren(...[...main.children].map(child => child.cloneNode(true)));
    main.lastElementChild.querySelector("p").textContent = "Redrawn answer.";
  });
  await frame.getByText("Redrawn answer.", { exact: true }).waitFor();
  assert.equal(await frame.getByText(article, { exact: true }).first().isVisible(), true);
  assert.equal(await frame.getByText(article, { exact: true }).last().isVisible(), false);
  assert.equal(await fold.count(), 1);
  assert.equal(await button(frame, "Hide answer").count(), 1);
  await capture(ui, label + "-rows-after");
  await page.evaluate(() => {
    const main = document.querySelector("main");
    window.savedRows = main.innerHTML;
    main.replaceChildren();
  });
  await delay(650);
  await page.evaluate(() => {
    document.querySelector("main").innerHTML = window.savedRows.replace("Redrawn answer.", "Reattached answer.");
  });
  await frame.getByText("Reattached answer.", { exact: true }).waitFor();
  assert.equal(await fold.count(), 1);
  assert.equal(await frame.getByText(article, { exact: true }).last().isVisible(), false);
  await capture(ui, label + "-rows-reattached");
  await page.evaluate(() => { window.delayConfirmation = true; });
  await comment();
  const text = "Late comment about currents";
  await input("Question").fill(text);
  await submit();
  await input("Question").waitFor();
  assert.equal(await input("Question").inputValue(), text);
  await capture(ui, label + "-standard-timeout");
  await button(frame.locator("#question"), "Close").click();
  await page.evaluate(() => window.confirmMessage());
  await frame.getByText("New response.", { exact: true }).waitFor();
  assert.equal(await fold.count(), 2);
  assert.equal(await button(frame, "Hide answer").count(), 2);
  assert.equal(await frame.getByText(text, { exact: true }).isVisible(), false);
  await capture(ui, label + "-standard-late");
  await fold.last().click();
  assert.equal(await frame.getByText(text, { exact: true }).isVisible(), true);
  await button(frame, "Hide question").click();
  await page.close();
}

async function checkPendingComposer(context, viewport, label) {
  const ui = await workspace(context, viewport, "/c/timeout-" + label);
  const { page, frame, input, click } = ui;
  const msg = input("Message"), text = "Composer draft awaiting confirmation";
  await page.evaluate(() => { window.delayConfirmation = true; });
  await msg.fill(text);
  await msg.press("Enter");
  await until(async () => await page.evaluate(() => window.sent.length === 1), "single dispatch");
  const second = label === "narrow" ? "Newer message" : "";
  if (second) await msg.fill(second);
  await page.keyboard.press("Alt+Shift+n");
  await button(frame, "Return to document").waitFor();
  await page.evaluate(() => document.querySelector("#shiki-docs-skin-frame").remove());
  await button(frame, "Return to document").waitFor({ timeout: 16000 });
  await delay(4000); // Let the simulated provider miss the 3.5 second receipt deadline.
  await capture(ui, label + "-unconfirmed-covered");
  await click("Return to document");
  assert.equal(await msg.innerText(), second || text);
  if (second) {
    await capture(ui, label + "-composer-second");
    await click("Switch draft (1)");
    assert.equal(await msg.innerText(), text);
  }
  await capture(ui, label + "-composer-restored");
  assert.deepEqual(await page.evaluate(() => window.sent), [text]);
  await page.evaluate(() => window.confirmMessage());
  await frame.getByText("New response.", { exact: true }).waitFor();
  assert.equal(await msg.innerText(), "");
  if (second) {
    await click("Switch draft (1)");
    assert.equal(await msg.innerText(), second);
  }
  await click("Library mode");
  await page.close();
}

async function checkReading(context, viewport, label) {
  const ui = await workspace(context, viewport, "/c/read-" + label);
  const { page, frame, input, click } = ui;
  await frame.getByText(reply, { exact: true }).waitFor();
  await click("View");
  assert.equal(await field(frame, "combobox", "Responses").inputValue(), "instant");
  await capture(ui, label + "-instant-option");
  await button(frame.locator("#viewOptions"), "Close").click();
  await page.evaluate(() => {
    document.querySelector("main").insertAdjacentHTML("beforeend",
      '<div data-message-author-role="user">Why are the waters colder?</div>' +
      '<div data-message-author-role="assistant"><div class="markdown"><p>Cold water rises when</p></div></div>');
  });
  await delay(1450);
  assert.equal(await frame.getByText("Cold water rises when", { exact: true }).isVisible(), false);
  await button(frame, "Show answer").waitFor();
  await capture(ui, label + "-stream-pause");
  const final = "Cold water rises when winds move surface water offshore.";
  await page.evaluate(text => { document.querySelector("main").lastElementChild.querySelector("p").textContent = text; }, final);
  await delay(950);
  assert.equal(await frame.getByText(final, { exact: true }).isVisible(), false);
  await capture(ui, label + "-stream-resumed");
  await rebuildWhileCovered(ui, () => document.querySelector("#shiki-docs-skin-frame").remove());
  await button(frame, "Show answer").waitFor();
  assert.equal(await frame.getByText(final, { exact: true }).isVisible(), false);
  await capture(ui, label + "-stream-rebuilt");
  await click("Show answer");
  await frame.getByText(final, { exact: true }).waitFor();
  await capture(ui, label + "-stream-revealed");

  await page.evaluate(() => {
    document.querySelector("button").dataset.testid = "stop-button";
    document.querySelector("main").insertAdjacentHTML("beforeend",
      '<div data-message-author-role="user">What happens next?</div>' +
      '<div data-message-author-role="assistant"><div class="markdown"><p>Nutrients reach</p></div></div>');
  });
  await until(async () => await button(frame, "Show question").count() === 3, "streaming next turn");
  await delay(900);
  assert.equal(await frame.getByText("Nutrients reach", { exact: true }).isVisible(), false);
  assert.equal(await button(frame, "Show answer").isVisible(), false);
  await capture(ui, label + "-stream-active");
  await page.evaluate(() => {
    document.querySelector("main").lastElementChild.querySelector("p").textContent = "Nutrients reach the surface.";
    document.querySelector("button").dataset.testid = "send-button";
  });
  await frame.getByText("Nutrients reach the surface.", { exact: true }).waitFor();
  await capture(ui, label + "-stream-complete");
  await click("Library mode");
  await input("Message").waitFor();
  const rename = async (from, to) => {
    await button(frame, "Switch to " + from).hover();
    await click("More options for " + from);
    await field(frame, "menuitem", "Rename").click();
    await input("Rename chat").fill(to);
    await input("Rename chat").press("Enter");
    await button(frame, "Switch to " + to).waitFor();
  };
  await rename("Tab 1", "AI tutor chat");
  await capture(ui, label + "-alias-standard");
  await click("Library mode");
  await button(frame, "Switch to Document 1").waitFor();
  assert(!(await frame.locator("body").ariaSnapshot()).includes("AI tutor chat"));
  await capture(ui, label + "-alias-library");
  await rename("Document 1", "Oceanography notes");
  await page.reload();
  await button(frame, "Switch to Oceanography notes").waitFor();
  assert(!(await frame.locator("body").ariaSnapshot()).includes("AI tutor chat"));
  await capture(ui, label + "-alias-reload");
  await click("Library mode");
  await button(frame, "Switch to AI tutor chat").waitFor();
  await click("Library mode");
  await page.close();
}

// Rebuild the actual workspace while the provider is still active. Actions
// inside the callback run while there is no extension frame to receive events.
async function rebuildWhileCovered(ui, whileDetached) {
  const { page, frame, click } = ui;
  await page.keyboard.press("Alt+Shift+n");
  await button(frame, "Return to document").waitFor();
  await page.evaluate(whileDetached);
  await button(frame, "Return to document").waitFor({ timeout: 16000 });
  await until(() => frame.locator("#localNotes").isEnabled(), "notes after frame replacement");
  await click("Return to document");
  await frame.locator("article").waitFor();
}

async function checkHistoryAndQuotes(context, worker, viewport, label) {
  const ui = await workspace(context, viewport, "/c/history-" + label);
  const { page, frame, click, input, submit } = ui;
  const transcript = frame.locator(".document-transcript");
  const passage = text => transcript.getByText(text, { exact: true });
  const popupMode = value => worker.evaluate(enabled => chrome.storage.local.set({ shikiLibrary: enabled }), value);
  await passage(reply).waitFor();
  await page.evaluate(() => document.querySelector("main").insertAdjacentHTML("afterbegin",
    '<div data-message-author-role="user">Older request</div><div data-message-author-role="assistant">Older reply</div>'));
  await passage("Older reply").waitFor();
  assert.equal(await passage(reply).isVisible(), true);
  assert.equal(await button(frame, "Show answer").count(), 0);
  await capture(ui, label + "-history-prepended");
  await page.evaluate(() => document.querySelector("main").insertAdjacentHTML("beforeend",
    '<div data-message-author-role="user">How many?</div>' +
    '<div data-message-author-role="assistant" aria-busy="false"><div class="markdown"><p>7</p></div></div>'));
  // The desktop ruler also has a 7, so this must be inside the transcript.
  await passage("7").waitFor();
  await capture(ui, label + "-digit-answer");

  await click("Library mode");
  await button(frame.locator(".toolbar-zone"), "Add comment").click();
  await input("Question").fill("Private comment");
  await popupMode(true);
  await frame.getByText("Send question", { exact: true }).waitFor();
  assert.equal(await input("Question").inputValue(), "Private comment");
  assert.equal(await frame.locator("#questionDestination").getAttribute("title"), null);
  await capture(ui, label + "-public-dialog");
  await popupMode(false);
  await frame.getByText("Send to ChatGPT", { exact: true }).waitFor();
  await submit();
  await passage("New response.").waitFor();
  await button(frame, "Show question").waitFor();
  await rebuildWhileCovered(ui, () => {
    document.querySelector("#shiki-docs-skin-frame").remove();
    const main = document.querySelector("main");
    main.innerHTML = '<div data-message-author-role="user">A new old topic</div>' +
      '<div data-message-author-role="assistant">Earlier answer</div>' + main.innerHTML;
  });
  await passage("Earlier answer").waitFor();
  await button(frame, "Show question").waitFor();
  assert.equal(await passage("Private comment").isVisible(), false);
  assert.equal(await passage("A new old topic").isVisible(), true);
  await capture(ui, label + "-shifted-fold");

  const message = input("Message");
  await page.evaluate(() => { window.delayConfirmation = true; });
  await message.fill("Already accepted");
  await message.press("Enter");
  await until(() => page.evaluate(() => window.sent.length === 2), "second dispatch");
  await rebuildWhileCovered(ui, () => {
    document.querySelector("#shiki-docs-skin-frame").remove();
    window.confirmMessage();
  });
  await passage("Already accepted").waitFor();
  await until(async () => await message.innerText() === "", "retire confirmed send after frame replacement");
  assert.deepEqual(await page.evaluate(() => window.sent), ["Private comment", "Already accepted"]);
  assert.equal(await button(frame, "Switch draft (1)").count(), 0);
  assert.equal(await passage("Private comment").isVisible(), false);
  await capture(ui, label + "-confirmed-during-rebuild");

  await click("Library mode");
  await button(frame.locator("article"), "Add comment").waitFor();
  const pick = async text => {
    await passage(text).first().evaluate(node => {
      const range = document.createRange();
      range.selectNodeContents(node);
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await button(frame.locator("#selectionTools"), "Ask").click();
  };
  await pick(reply);
  await input("Question").fill("Draft for the first passage");
  await button(frame.locator("#question"), "Close").click();
  await pick("New response.");
  assert.equal(await input("Question").inputValue(), "");
  assert.equal(await frame.locator("#excerpt").innerText(), "New response.");
  await input("Question").fill("Draft for the second passage");
  await capture(ui, label + "-second-quote");
  await click("Switch draft (1)");
  assert.equal(await input("Question").inputValue(), "Draft for the first passage");
  assert.equal(await frame.locator("#excerpt").innerText(), reply);
  assert.equal(await page.evaluate(() => window.sent.length), 2);
  await capture(ui, label + "-first-quote");
  await page.close();
}

async function checkLateRebuild(context, viewport, label) {
  const ui = await workspace(context, viewport, "/c/late-rebuild-" + label);
  const { page, frame, click, input } = ui;
  await click("Library mode");
  await page.evaluate(() => { window.delayConfirmation = true; });
  await button(frame.locator(".toolbar-zone"), "Add comment").click();
  await input("Question").fill("Late discussion");
  await ui.submit();
  await until(() => page.evaluate(() => window.sent.length === 1), "comment dispatch");
  await rebuildWhileCovered(ui, () => document.querySelector("#shiki-docs-skin-frame").remove());
  await delay(4000);
  await page.evaluate(() => window.confirmMessage());
  await frame.getByText("New response.", { exact: true }).waitFor();
  await button(frame, "Show question").waitFor();
  assert.equal(await frame.getByText("Late discussion", { exact: true }).isVisible(), false);
  assert.deepEqual(await page.evaluate(() => window.sent), ["Late discussion"]);
  await capture(ui, label + "-late-rebuild");
  await click("Library mode");
  await page.close();
}

async function checkFirstComment(context, viewport, label) {
  const ui = await workspace(context, viewport, "/");
  const { page, frame, click, input } = ui;
  const id = "full-standard-" + label;
  const text = "Confirmed after navigation";
  await click("Library mode");
  await page.evaluate(destination => { window.fullDestination = destination; }, id);
  await button(frame.locator(".toolbar-zone"), "Add comment").click();
  await input("Question").fill(text);
  await ui.submit();
  for (const state of ["assigned", "reload"]) {
    if (state === "reload") await page.reload();
    await waitForDocument(ui, "/c/" + id);
    await frame.getByText("Response after navigation.", { exact: true }).waitFor();
    await button(frame, "Show question").waitFor();
    assert.equal(await frame.getByText(text, { exact: true }).isVisible(), false);
    const stored = await frame.locator("body").evaluate(() => JSON.stringify(sessionStorage));
    assert.equal(stored.includes(text), false, "a fold marker must not store a question");
    await capture(ui, label + "-first-comment-" + state);
  }
  await click("Library mode");
  await page.close();
}

async function checkPartialHistory(context, viewport, label) {
  const ui = await workspace(context, viewport, "/c/partials-" + label);
  const { page, frame, click, input } = ui;
  await click("Library mode");
  await button(frame.locator(".toolbar-zone"), "Add comment").click();
  await input("Question").fill("Follow-up detail");
  await ui.submit();
  await frame.getByText("New response.", { exact: true }).waitFor();
  await page.evaluate(() => {
    const answer = document.querySelector("main").lastElementChild;
    answer.previousElementSibling.dataset.messageId = "stable-user";
    answer.querySelector("p").textContent = "Updated completion.";
  });
  await frame.getByText("Updated completion.", { exact: true }).waitFor();
  await rebuildWhileCovered(ui, () => {
    document.querySelector("#shiki-docs-skin-frame").remove();
    window.lastRows = Array.from(document.querySelector("main").children).slice(2);
    window.lastRows.forEach(node => node.remove());
  });
  await frame.getByText(reply, { exact: true }).waitFor();
  await page.evaluate(() => document.querySelector("main").append(...window.lastRows));
  await frame.getByText("Updated completion.", { exact: true }).waitFor();
  assert.equal(await button(frame, "Show question").count(), 1);
  assert.equal(await frame.getByText("Follow-up detail", { exact: true }).isVisible(), false);
  await capture(ui, label + "-partial-history");
  await click("Library mode");
  await page.close();
}

async function checkExistingNote(context, worker, viewport, label) {
  const ui = await workspace(context, viewport, "/");
  const { page, click, input } = ui;
  const id = "existing-" + label, route = "/c/" + id;
  await worker.evaluate(path => chrome.storage.local.set({
    ["shikiNotes:ChatGPT:" + path]: "Existing note", ["shikiTitle:ChatGPT:" + path]: "Earlier document"
  }), route);
  await setNote(ui, "Incoming draft", "Incoming title");
  await click("Notes");
  await page.evaluate(destination => { window.destination = destination; }, id);
  await ask(ui, "First question");
  await waitForDocument(ui, route);
  await click("Notes");
  await until(async () => await input("Personal notes").inputValue() === "Existing note", "existing note");
  await capture(ui, label + "-existing-note");
  await click("Notes");
  await click("New document");
  await waitForDocument(ui, "/");
  await click("Notes");
  await click("Restore previous notes");
  assert.equal(await input("Personal notes").inputValue(), "Incoming draft");
  await until(async () => await page.title() === "Incoming title", "incoming title");
  assert.deepEqual(await noteAndTitle(worker, route), ["Existing note", "Earlier document"]);
  await capture(ui, label + "-existing-note-recovered");
  await page.close();
}

async function checkProviderLabels(context, viewport, label) {
  const ui = await workspace(context, viewport, "/");
  const { page, frame, click, input } = ui;
  await click("View");
  await field(frame, "switch", "Private tab title").click();
  await button(frame.locator("#viewOptions"), "Close").click();
  const heading = frame.locator(".title-row [data-conversation-title]").first();
  await until(async () => await heading.innerText() === "Document 1", "neutral document heading");
  await capture(ui, label + "-native-tab-neutral-header");
  await click("View");
  await field(frame, "switch", "Private tab title").click();
  await button(frame.locator("#viewOptions"), "Close").click();
  const alias = "Biology " + label;
  await button(frame, "Switch to Document 1").hover();
  await click("More options for Document 1");
  await field(frame, "menuitem", "Rename").click();
  await input("Rename chat").fill(alias);
  await input("Rename chat").press("Enter");
  await button(frame, "Switch to " + alias).waitFor();
  await page.goto("https://claude.ai/");
  await button(frame, "Switch to Document 1").waitFor({ timeout: 16000 });
  assert.equal((await frame.locator("body").ariaSnapshot()).includes(alias), false);
  await capture(ui, label + "-second-provider");
  await page.goto(origin + "/");
  await button(frame, "Switch to " + alias).waitFor();
  await page.close();
}

async function run() {
  assert(fs.existsSync(path.join(extension, "manifest.json")), "Run npm run package first");
  fs.mkdirSync(evidence, { recursive: true });
  const context = await chromium.launchPersistentContext("", {
    viewport: { width: 1440, height: 900 },
    channel: "chromium", headless: true, locale: "en-US", reducedMotion: "reduce",
    args: ["--disable-extensions-except=" + extension, "--load-extension=" + extension,
      "--disable-background-networking", "--disable-component-update", "--no-first-run"]
  });
  context.setDefaultTimeout(12000);
  context.on("page", page => {
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
    page.on("requestfailed", request => errors.push(request.url() + " " + request.failure()?.errorText));
    page.on("response", response => { if (response.status() >= 400) errors.push(response.url()); });
  });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
    await worker.evaluate(() => chrome.storage.local.set({ shikiLibrary: true }));
    await context.route(/^https?:/, route => {
      const url = new URL(route.request().url());
      if ([origin, "https://claude.ai"].includes(url.origin) && route.request().isNavigationRequest()) {
        let body = provider(url.pathname === "/");
        if (url.pathname.startsWith("/c/full-")) {
          body = body.replace(article, "Confirmed after navigation").replace(reply, "Response after navigation.");
        }
        return route.fulfill({ contentType: "text/html", body });
      }
      return route.fulfill({ status: 204 });
    });
    const desktop = { width: 1440, height: 900 }, mobile = { width: 390, height: 844 };
    for (const [viewport, label] of [[desktop, "desktop"], [mobile, "narrow"]]) {
      const ui = await workspace(context, viewport, "/c/" + label);
      await checkCover(ui, label);
      await checkComments(ui, label);
      await ui.page.close();
      await checkTwoTabs(context, worker, viewport, label);
      await checkBack(context, worker, viewport, label);
      await checkAssignment(context, worker, viewport, label);
      await checkCommentIdentity(context, viewport, label);
      await checkPendingComposer(context, viewport, label);
      await checkReading(context, viewport, label);
      await checkHistoryAndQuotes(context, worker, viewport, label);
      await checkLateRebuild(context, viewport, label);
      await checkFirstComment(context, viewport, label);
      await checkPartialHistory(context, viewport, label);
      await checkExistingNote(context, worker, viewport, label);
    }
    for (const [viewport, label] of [[desktop, "desktop"], [mobile, "narrow"]]) {
      await worker.evaluate(() => chrome.storage.local.set({ shikiLibraryAliases: {} }));
      await checkProviderLabels(context, viewport, label);
    }
    assert.deepEqual(errors, []);
    console.log("All library browser regressions passed.");
  } catch (error) {
    const page = context.pages().at(-1);
    if (page && !page.isClosed()) await page.screenshot({ path: path.join(evidence, "failure.png") });
    throw error;
  } finally {
    fs.writeFileSync(path.join(evidence, "checks.json"), JSON.stringify({ checks, errors }, null, 2));
    await context.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
