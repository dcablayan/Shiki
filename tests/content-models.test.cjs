const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const test = require("node:test");

// Execute the production extractor with the real adapter catalog. The DOM stub
// describes only a provider's closed model control, keeping the active-model
// behavior testable without a signed-in provider page.
const contentSource = fs.readFileSync(require.resolve("../content.js"), "utf8");
const functionStart = contentSource.indexOf("  function controlModelLabel(");
const functionEnd = contentSource.indexOf("  function extractEffort() {", functionStart);
assert.ok(functionStart >= 0 && functionEnd > functionStart, "production extractor is available");
const extractModelSource = contentSource.slice(functionStart, functionEnd);
const adaptersSource = fs.readFileSync(require.resolve("../provider-adapters.js"), "utf8");

function control({ text = "", ariaLabel = "", spans = [] } = {}) {
  return {
    innerText: text,
    textContent: text,
    getAttribute: (name) => name === "aria-label" ? ariaLabel : null,
    querySelectorAll: (selector) => selector === "span"
      ? spans.map((textContent) => ({ textContent }))
      : []
  };
}

function extract(providerName, { pill, picker, otherText = "", learned = [], observedOnly = false, withEffort = false } = {}) {
  const nodes = new Map();
  const selector = pill ? "button.__composer-pill" : providerName === "Gemini"
    ? 'button[aria-label*="mode picker" i]' : "[data-model-picker]";
  if (pill || picker) nodes.set(selector, control(pill || picker));
  const document = {
    querySelector: (selector) => nodes.get(selector) || null,
    body: { innerText: otherText, textContent: otherText }
  };
  const context = vm.createContext({ document });
  vm.runInContext(adaptersSource, context, { filename: "provider-adapters.js" });
  const config = { ...context.ShikiProviderAdapters.PROVIDERS[providerName], name: providerName };
  Object.assign(context, {
    ADAPTERS: context.ShikiProviderAdapters,
    provider: () => config,
    location: { hostname: config.hosts[0] },
    modelSelectors: () => [selector],
    effortSelectors: () => [],
    normOption: (value) => String(value || "").toLowerCase().replace(/[^a-z0-9.]/g, ""),
    cleanText: (value) => String(value || "").replace(/\s+/g, " ").trim(),
    safeQuery: document.querySelector,
    isElementVisible: (element) => !!element,
    surfaceOptionText: (value) => String(value || "").replace(/\s+/g, " ").trim(),
    detectedCapabilities: { models: learned }
  });
  vm.runInContext(`${extractModelSource}\nthis.extracted = extractModel(${observedOnly});`, context, { filename: "content.extractModel.js" });
  if (withEffort) {
    const effortEnd = contentSource.indexOf("  // While the model is replying", functionEnd);
    vm.runInContext(`${contentSource.slice(functionEnd, effortEnd)}\nthis.effort = extractEffort();`, context);
    return { model: context.extracted ? { ...context.extracted } : null, effort: context.effort ? { ...context.effort } : null };
  }
  return context.extracted ? { ...context.extracted } : null;
}

test("ChatGPT reads short GPT-6.3 Pro labels, independent reasoning spans and active limited models", () => {
  for (const [text, spans, model, effort] of [
    ["GPT‑6.3 Pro", [], "GPT-6.3 Pro", null],
    ["6.3 Pro", [], "GPT-6.3 Pro", null],
    ["6.3 Pro XHigh", [], "GPT-6.3 Pro", "XHigh"],
    ["6.3 Pro · Extra High", [], "GPT-6.3 Pro", "XHigh"],
    ["6.3 ProPro", ["6.3 Pro", "Pro"], "GPT-6.3 Pro", "Pro"],
    ["6.3Pro", ["6.3", "Pro"], "GPT-6.3", "Pro"],
    ["GPT-6.3 Astra Pro", [], "GPT-6.3 Astra", "Pro"],
    ["GPT Ada Medium", [], "GPT Ada", "Medium"],
    ["GPT-6.3 Pro Persistent", [], "GPT-6.3 Pro", null]
  ]) {
    const parsed = extract("ChatGPT", { pill: { text, spans }, withEffort: true });
    assert.equal(parsed.model.label, model, text);
    assert.equal(parsed.effort?.label || null, effort, text);
  }
});

test("ChatGPT composer badges retain GPT-6 Pro and Astra suffixes", () => {
  for (const badge of ["GPT-6 Pro", "GPT-6 Astra", "6 Pro", "6 Astra"]) {
    const label = badge.startsWith("GPT-") ? badge : `GPT-${badge}`;
    const actual = extract("ChatGPT", { pill: { text: `Pro${badge}`, spans: ["Pro", badge] } });
    assert.deepEqual(actual, { id: label.toLowerCase().replace(/[^a-z0-9.]+/g, "-"), label }, badge);
  }
});

test("ChatGPT composer badge recognition retains decimal versions and defaults without a model badge", () => {
  assert.deepEqual(extract("ChatGPT", { pill: { text: "High6.1 Sol", spans: ["High", "6.1 Sol"] } }), {
    id: "gpt-6.1-sol", label: "GPT-6.1 Sol"
  });
  for (const spans of [["Instant"], ["Pro"], ["High", "6"], []]) {
    assert.deepEqual(extract("ChatGPT", { pill: { text: spans.join(""), spans } }), {
      id: "chatgpt", label: "ChatGPT"
    }, `default for ${JSON.stringify(spans)}`);
  }
});

test("Character.AI closed controls retain style versions and current short styles", () => {
  for (const label of ["PipSqueak 3", "PipSqueak 2", "ShortSqueak", "DeepSqueak", "LongSqueak", "Rawr"]) {
    assert.deepEqual(extract("Character.AI", { picker: { text: label } }), {
      id: label.toLowerCase().replace(/[^a-z0-9.]+/g, "-"), label
    });
  }
  assert.deepEqual(extract("Character.AI", { picker: { text: "PipSqueak 3Default" } }), {
    id: "pipsqueak-3", label: "PipSqueak 3"
  }, "concatenated row description cannot drop the style version");
});

test("Poe closed controls preserve hyphenated current and newly observed bot names", () => {
  for (const label of ["GPT-6.1-Sol", "Claude-Fable-5.1", "Gemini-3.8-Flash"]) {
    assert.deepEqual(extract("Poe", { picker: { text: label } }), {
      id: label.toLowerCase(), label
    });
  }
  assert.deepEqual(extract("Poe", { picker: { text: "Claude-Sonnet-5.5Latest" } }), {
    id: "claude-sonnet-5.5", label: "Claude-Sonnet-5.5"
  }, "concatenated row description cannot truncate a decimal version");
});

test("Meta AI closed controls preserve an observed Muse Spark version", () => {
  assert.deepEqual(extract("Meta AI", { picker: { text: "Muse Spark 2" } }), {
    id: "muse-spark-2", label: "Muse Spark 2"
  });
});

test("model extraction reads aria labels when a closed control has no visible model text", () => {
  assert.deepEqual(extract("Claude", { picker: { ariaLabel: "Select model, Claude Opus 5.5" } }), {
    id: "opus-5.5", label: "Opus 5.5"
  });
  assert.deepEqual(extract("Poe", { picker: { text: "Change bot", ariaLabel: "Current bot: Claude-Fable-5.1" } }), {
    id: "claude-fable-5.1", label: "Claude-Fable-5.1"
  });
});

test("unlabelled controls preserve defaults and do not inspect conversation model mentions", () => {
  assert.deepEqual(extract("Claude", { picker: { text: "Select model" }, otherText: "Please compare Claude Opus 5.5 and GPT-6 Pro" }), {
    id: "sonnet-5.6", label: "Sonnet 5.6"
  });
  assert.deepEqual(extract("Poe", { otherText: "Claude-Fable-5.1 is available" }), {
    id: "assistant", label: "Assistant"
  });
  assert.deepEqual(extract("Character.AI", { picker: { text: "Chat style" } }), {
    id: "pipsqueak-3", label: "PipSqueak 3"
  });
});

test("new families and variant suffixes survive a closed picker refresh", () => {
  for (const [provider, label] of [["Claude", "Lyric 6.2"], ["Poe", "Mistral-Large-4"], ["Qwen", "Qwen4-Nova"], ["Character.AI", "BrightSqueak 4"]]) {
    assert.equal(extract(provider, { picker: { text: label }, learned: [label] }).label, label);
    assert.equal(extract(provider, { picker: { text: label } }).label, label);
  }
  assert.equal(extract("ChatGPT", { pill: { text: "GPT-7 Nebula", spans: ["GPT-7 Nebula"] } }).label, "GPT-7 Nebula");
  assert.equal(extract("ChatGPT", { pill: { text: "HighGPT-7 Nebula", spans: ["High", "GPT-7 Nebula"] }, learned: ["GPT-7 Nebula"] }).label, "GPT-7 Nebula");
});

test("current closed controls separate reasoning from the full model name", () => {
  for (const [provider, text, label, effort] of [
    ["ChatGPT", "GPT-6.3 Astra Light", "GPT-6.3 Astra", "Light"],
    ["ChatGPT", "GPT-6.2 Sol High", "GPT-6.2 Sol", "High"],
    ["ChatGPT", "GPT-6.2 Sol Work", "GPT-6.2 Sol Work", null],
    ["Kimi", "K3.1 Pro\nHigh", "K3.1 Pro", "High"],
    ["Kimi", "K3.2 FlashMax", "K3.2 Flash", "Max"],
    ["Kimi", "Instant\nHigh", "Instant", "High"],
    ["Kimi", "K2.8 Preview", "K2.8 Preview", null],
    ["Claude", "Sonnet 5.6 Extra", "Sonnet 5.6", "Extra High"]
  ]) {
    const actual = extract(provider, { [provider === "ChatGPT" ? "pill" : "picker"]: { text }, withEffort: true });
    assert.equal(actual.model.label, label, text);
    assert.equal(actual.effort?.label || null, effort, text);
  }
});

test("Gemini resolves current named models without guessing a stale Flash version", () => {
  const read = (short, learned = []) => extract("Gemini", {
    picker: { ariaLabel: `Open mode picker, currently ${short}`, text: short }, learned, withEffort: true
  });
  for (const label of ["Auto", "Helium", "Neon", "Carbon"]) assert.equal(read(label).model.label, label);
  assert.equal(read("Neon High").model.label, "Neon");
  assert.equal(read("Neon High").effort.label, "High");
  assert.equal(read("Flash").model.label, "Flash");
  assert.equal(read("Flash", ["Gemini 3.8 Flash"]).model.label, "Gemini 3.8 Flash");
  assert.equal(read("Flash", ["Gemini 3.8 Flash", "Gemini 3.5 Flash"]).model.label, "Flash");
});

test("post-selection verification cannot substitute the provider default for an unlabelled control", () => {
  assert.equal(extract("Claude", { picker: { text: "Select model" }, observedOnly: true }), null);
  assert.equal(extract("ChatGPT", { pill: { text: "High", spans: ["High"] }, observedOnly: true }), null);
});

test("closed controls keep a known model separate from an appended reasoning value", () => {
  assert.equal(extract("Claude", { picker: { text: "Opus 5.5 High" } }).label, "Opus 5.5");
  assert.equal(extract("Claude", { picker: { text: "Lyric 6.2 Max" }, learned: ["Lyric 6.2 Max"] }).label, "Lyric 6.2 Max", "a learned variant wins over a possible effort suffix");
});

test("Claude's live Extra badge confirms Opus and preserves Extra High reasoning", () => {
  const actual = extract("Claude", {
    picker: { ariaLabel: "Model: Opus 5.5 Extra", text: "Opus 5.5Extra" },
    learned: ["Haiku 5.5", "Opus 5.5"], observedOnly: true, withEffort: true
  });
  assert.deepEqual(actual, {
    model: { id: "opus-5.5", label: "Opus 5.5" },
    effort: { label: "Extra High", level: "extrahigh" }
  });
  assert.equal(extract("Claude", { picker: { text: "Lyric 6.2 Extra" }, learned: ["Lyric 6.2 Extra"] }).label, "Lyric 6.2 Extra", "a native exact model variant must not lose its suffix");
  const variant = extract("Claude", { picker: { ariaLabel: "Model: Lyric 6.2 Max", text: "Lyric 6.2Max" }, learned: ["Lyric 6.2 Max"], withEffort: true });
  assert.equal(variant.model.label, "Lyric 6.2 Max");
  assert.equal(variant.effort, null, "a concatenated model suffix must not invent a reasoning setting");
});
