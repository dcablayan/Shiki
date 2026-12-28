(function (root) {
  "use strict";

  // v5 made each option category carry its own verification state. v6 added
  // custom role-less popup support; v7 rejects scans contaminated by unrelated
  // persistent dialogs or pre-opened menus. v9 learns full native identities
  // and invalidates snapshots with truncated names or stale availability claims.
  // v12 discards pre-refresh identities and effort lists (notably Gemini and Kimi).
  // v13 separates ChatGPT's short Pro identities from its reasoning levels.
  const CAPABILITY_SCHEMA_VERSION = 13;
  // Consumer website audit, not an API model inventory. Sources and unresolved
  // rollout details live in docs/model-audit-2026-12-28.md. Native controls win.
  const CATALOG_AUDITED_AT = "2026-12-28";

  // Menu rows can decorate a model name with a plan/rollout badge. Those badges
  // are metadata about availability, never part of the model identity.
  const OPTION_BADGES = ["New", "Max", "Beta", "Preview", "Early access"];

  // The current Chat picker can show both Ultra and Pro. They are different
  // positions even on accounts where Work calls its highest level Pro.
  const CHAT_63_LEVELS = ["Light", "Medium", "High", { label: "XHigh", minTier: "Pro" },
    { label: "Ultra", minTier: "Pro" }, { label: "Pro", minTier: "Pro" }];

  const PROVIDERS = {
    ChatGPT: {
      hosts: ["chatgpt.com", "chat.openai.com"],
      selectorKind: "model",
      selectorLabel: "model",
      tiers: ["Free", "Go", "Plus", "Pro", "Business", "Enterprise", "Edu"],
      defaultModel: { id: "chatgpt", label: "ChatGPT" },
      // Some accounts still have separate Chat/Work tabs. Keep the short
      // Chat labels distinct from the combined picker's named models.
      models: [
        { label: "Default", minTier: "Plus", surfaces: ["Work"], efforts: ["Instant", ...CHAT_63_LEVELS], default: "Instant" },
        { label: "GPT-6.3 Pro", minTier: "Pro", surfaces: ["Chat"], efforts: CHAT_63_LEVELS },
        { label: "GPT-6.3", minTier: "Plus", surfaces: ["Chat"], efforts: CHAT_63_LEVELS },
        { label: "GPT-6.3 Astra", minTier: "Plus", surfaces: ["Work"], efforts: ["Light", "Medium", "High", "XHigh", "Max", { label: "Ultra", minTier: "Pro" }, { label: "Pro", minTier: "Pro" }] },
        { label: "GPT-6.2 Sol", minTier: "Plus", surfaces: ["Work"], efforts: ["Instant", "Medium", "High", { label: "XHigh", minTier: "Pro" }] },
        { label: "GPT-6.1 Terra", minTier: "Plus", surfaces: ["Work"], efforts: [] },
        { label: "GPT-6.2", minTier: "Plus", surfaces: ["Chat"], efforts: ["Instant", "Medium", "High", { label: "XHigh", minTier: "Pro" }], default: "Instant" }
      ],
      modes: [],
      effortLabels: ["Instant", "Think", "Light", "Low", "Medium", "High", "XHigh", "Max", "Ultra", "Pro", "Pro Standard", "Pro Extended"],
      toggles: ["Persistent mode", "Web search", "Think harder"],
      surfaces: ["Chat", "Work"],
      tools: ["Skydive", "Persistent", "Fast", "Ultrafast", "Speed"],
      // Older and workspace-only models remain recognizable by their own names.
      aliases: { "6.3 Pro": "GPT-6.3 Pro", "6.3": "GPT-6.3", "6.3 Astra": "GPT-6.3 Astra", "6.2": "GPT-6.2", "6 Pro": "GPT-6 Pro" },
      planPatterns: [
        ["Enterprise", /\benterprise\b/i],
        ["Edu", /\b(?:chatgpt\s+)?edu\b/i],
        ["Business", /\b(?:chatgpt\s+)?business\b/i],
        // "Pro" also names a model and a reasoning level in the picker.
        ["Pro", /\b(?:chatgpt\s+pro|pro\s+plan)\b/i],
        ["Plus", /\b(?:chatgpt\s+)?plus\b/i],
        ["Go", /\b(?:chatgpt\s+)?go\b/i],
        ["Free", /\b(?:chatgpt\s+)?free\b/i]
      ]
    },
    Claude: {
      hosts: ["claude.ai"],
      selectorKind: "model",
      selectorLabel: "model",
      tiers: ["Free", "Pro", "Max", "Ultra"],
      defaultModel: { id: "sonnet-5.6", label: "Sonnet 5.6" },
      models: [
        { label: "Sonnet 5.6", minTier: "Free", efforts: ["Low", "Medium", "High", "Extra High", "Max"], thinkingRequired: true },
        { label: "Haiku 5.5", minTier: "Free", efforts: ["Low", "Medium", "High", "Extra High", "Max"], thinkingRequired: true },
        { label: "Opus 5.6", minTier: "Pro", efforts: ["Low", "Medium", "High", "Extra High", "Max"], thinkingRequired: true },
        { label: "Fable 5.2", minTier: "Pro", efforts: ["Low", "Medium", "High", "Extra High", "Max"], thinkingRequired: true },
        { label: "Sonnet 5.5", minTier: "Free", efforts: ["Low", "Medium", "High", "Extra High", "Max"], default: "Medium", thinkingRequired: true },
        { label: "Opus 5.5", minTier: "Pro", efforts: ["Low", "Medium", "High", "Extra High", "Max"], default: "Medium", thinkingRequired: true },
        { label: "Fable 5.1", minTier: "Pro", efforts: ["Low", "Medium", "High", "Extra High", "Max"], thinkingRequired: true },
        { label: "Opus 5", minTier: "Pro", efforts: ["Low", "Medium", "High", "Extra High", "Max"], thinkingRequired: true },
        { label: "Fable 5", minTier: "Pro", efforts: ["Low", "Medium", "High", "Extra High", "Max"], toggle: "Extended", toggleDefault: true },
        { label: "Opus 4.8", minTier: "Pro", efforts: ["Low", "Medium", "High", "Extra High", "Max"], toggle: "Extended", toggleDefault: true },
        { label: "Sonnet 5", minTier: "Free", efforts: ["Low", "Medium", "High", "Extra High", "Max"], toggle: "Extended" },
        { label: "Opus 4.7", minTier: "Pro", efforts: ["Low", "Medium", "High", "Extra High", "Max"], toggle: "Extended" },
        { label: "Opus 4.6", minTier: "Pro", efforts: ["Low", "Medium", "High", "Max"], toggle: "Extended" },
        { label: "Opus 3", minTier: "Pro", efforts: [] }
      ],
      modes: [],
      effortLabels: ["Low", "Medium", "High", "Extra High", "Max"],
      toggles: ["Extended"],
      surfaces: ["Chat", "Cowork"],
      tools: [],
      aliases: {},
      planPatterns: [
        ["Ultra", /\bclaude\s+ultra\b|\bultra\s+plan\b/i],
        ["Max", /\bclaude\s+max\b|\bmax\s+plan\b/i],
        ["Pro", /\bclaude\s+pro\b|\bpro\s+plan\b/i]
      ]
    },
    Gemini: {
      hosts: ["gemini.google.com"],
      selectorKind: "model",
      selectorLabel: "model",
      tiers: ["Free", "AI Plus", "AI Pro", "AI Ultra"],
      defaultModel: { id: "auto", label: "Auto" },
      models: [
        { label: "Auto", minTier: "Free", efforts: [] },
        { label: "Helium", minTier: "AI Plus", efforts: ["Low", "Medium", "High"], default: "Low" },
        { label: "Neon", minTier: "AI Pro", efforts: ["Low", "Medium", "High"], default: "Low" },
        { label: "Carbon", minTier: "AI Ultra", efforts: ["Low", "Medium", "High"], default: "Low" }
      ],
      modes: [],
      effortLabels: ["Low", "Medium", "High", "Standard", "Extended", "Deep Think"],
      toggles: [],
      surfaces: [],
      tools: [],
      aliases: {},
      planPatterns: [
        ["AI Ultra", /\b(?:google\s+)?ai\s+ultra\b/i],
        ["AI Pro", /\b(?:google\s+)?ai\s+pro\b/i],
        ["AI Plus", /\b(?:google\s+)?ai\s+plus\b/i]
      ]
    },
    Grok: {
      hosts: ["grok.com"],
      // The signed-in dropdown selects an operating mode; it does not expose a
      // model version, so model identity is detected (and reported) separately.
      selectorKind: "mode",
      selectorLabel: "mode",
      tiers: ["Free", "SuperGrok Lite", "SuperGrok", "SuperGrok Heavy"],
      defaultModel: { id: "grok", label: "Grok" },
      defaultMode: "Auto",
      models: [
        { label: "Grok", minTier: "Free", efforts: [] }
      ],
      modes: ["Fast", "Auto", { label: "Expert", minTier: "SuperGrok" }, { label: "Heavy", minTier: "SuperGrok Heavy" }],
      effortLabels: [],
      // The July 2026 composer has no search toggle. The only visible
      // "Search" control is the global sidebar search, which must not be
      // advertised as a per-message capability.
      toggles: [],
      surfaces: [],
      tools: [],
      aliases: {},
      planPatterns: [
        ["SuperGrok Heavy", /\bsupergrok\s+heavy\b/i],
        ["SuperGrok Lite", /\bsupergrok\s+lite\b/i],
        ["SuperGrok", /\bsupergrok\b/i]
      ]
    },
    DeepSeek: {
      hosts: ["chat.deepseek.com"],
      // DeepSeek's picker chooses a chat mode; the underlying model name is not
      // exposed by the consumer UI, so no inferred V4 labels are presented.
      selectorKind: "mode",
      selectorLabel: "mode",
      tiers: ["Free"],
      defaultModel: { id: "deepseek", label: "DeepSeek" },
      defaultMode: "Instant",
      models: [
        { label: "DeepSeek", minTier: "Free", efforts: [] }
      ],
      modes: ["Instant", "Expert", "Vision"],
      effortLabels: [],
      toggles: ["DeepThink", "Search"],
      // The DeepThink/Search chips are always present in DeepSeek's composer
      // (live-verified), so the catalog fallback may offer them undetected.
      togglesAlwaysPresent: true,
      surfaces: [],
      tools: [],
      aliases: {},
      planPatterns: []
    },
    Copilot: {
      hosts: ["copilot.microsoft.com"],
      selectorKind: "mode",
      selectorLabel: "conversation mode",
      tiers: ["Free", "Microsoft 365"],
      defaultModel: { id: "copilot", label: "Copilot" },
      defaultMode: "Auto",
      models: [{ label: "Copilot", minTier: "Free", efforts: [] }],
      modes: ["Auto", "Quick response", "Think Deeper"],
      detectedModes: ["Smart", "Study and learn", "Guided Learning", "Search"],
      effortLabels: [],
      toggles: [],
      surfaces: [],
      tools: [],
      aliases: { "Copilot Smart": "Copilot" },
      planPatterns: [["Microsoft 365", /\bmicrosoft\s+365\b/i]]
    },
    Perplexity: {
      hosts: ["www.perplexity.ai"],
      selectorKind: "model",
      selectorLabel: "model",
      tiers: ["Free", "Pro", "Max"],
      defaultModel: { id: "best", label: "Best" },
      catalogMatch: true,
      models: [
        { label: "Best", minTier: "Free", efforts: [] },
        { label: "GPT-6.2 Sol", minTier: "Pro", efforts: [] },
        { label: "GPT-6.3 Astra", minTier: "Max", efforts: [] },
        { label: "Gemini Helium", minTier: "Pro", efforts: [] },
        { label: "Gemini 4 Neon", minTier: "Pro", efforts: [] },
        { label: "Claude Sonnet 5.6", minTier: "Pro", efforts: [] },
        { label: "Claude Sonnet 5.5", minTier: "Pro", efforts: [] },
        { label: "Claude Opus 5.6", minTier: "Max", efforts: [] },
        { label: "Claude Opus 5.5", minTier: "Max", efforts: [] },
        { label: "Claude Fable 5.2", minTier: "Max", efforts: [] },
        { label: "Kimi K3", minTier: "Pro", efforts: [] },
        { label: "GLM 5.3", minTier: "Pro", efforts: [] },
        { label: "Grok 4.7", minTier: "Pro", efforts: [] },
        { label: "Nemotron 3.5 Super VL", minTier: "Pro", efforts: [] }
      ],
      // Separate composer menu, live-verified 2026-07-18. These are search
      // workflows, not model names and not the top-level Computer surface.
      modes: ["Search", "Deep Research", { label: "Model council", minTier: "Max" }, "Learn Mode"],
      detectedModes: ["Learn step by step"],
      effortLabels: [],
      // Thinking is model-dependent and offered only when the native switch is observed.
      toggles: ["Thinking"],
      surfaces: [],
      tools: [],
      // Older generations are distinct identities, not aliases for replacements.
      aliases: {},
      planPatterns: [["Max", /\bperplexity\s+max\b|\bmax\s+plan\b/i], ["Pro", /\bperplexity\s+pro\b|\bpro\s+plan\b/i]]
    },
    "Meta AI": {
      hosts: ["www.meta.ai", "meta.ai"],
      selectorKind: "model",
      selectorLabel: "model",
      tiers: ["Free"],
      defaultModel: { id: "muse-spark", label: "Muse Spark" },
      models: [{ label: "Muse Spark", minTier: "Free", efforts: ["Instant", "Thinking"], default: "Instant" }],
      modes: [],
      effortLabels: ["Instant", "Thinking"],
      toggles: [],
      surfaces: [],
      tools: [],
      aliases: {},
      planPatterns: []
    },
    "Character.AI": {
      hosts: ["character.ai"],
      selectorKind: "style",
      selectorLabel: "chat style",
      tiers: ["Free", "c.ai lite", "c.ai+"],
      defaultModel: { id: "pipsqueak-3", label: "PipSqueak 3" },
      models: [
        { label: "PipSqueak 3", minTier: "Free", efforts: [] },
        { label: "ShortSqueak", minTier: "Free", efforts: [] },
        { label: "DeepSqueak", minTier: "c.ai lite", efforts: [] },
        { label: "LongSqueak", minTier: "c.ai lite", efforts: [] },
        { label: "PipSqueak 2", minTier: "Free", efforts: [] },
        { label: "Rawr", minTier: "Free", efforts: [] }
      ],
      modes: [],
      effortLabels: [],
      toggles: [],
      surfaces: [],
      tools: [],
      aliases: { "Brainiac": "Braniac" },
      planPatterns: [["c.ai+", /\bc\.ai\+|character\.ai\+/i], ["c.ai lite", /\bc\.ai\)?\s+lite\b/i]]
    },
    Poe: {
      hosts: ["poe.com"],
      selectorKind: "bot",
      selectorLabel: "bot",
      tiers: ["Free", "Subscriber"],
      defaultModel: { id: "assistant", label: "Assistant" },
      models: [{ label: "Assistant", minTier: "Free", efforts: [] }],
      modes: [],
      effortLabels: [],
      toggles: [],
      surfaces: [],
      tools: [],
      aliases: {},
      planPatterns: [["Subscriber", /\bsubscriber|subscription\b/i]]
    },
    Pi: {
      hosts: ["pi.ai", "hey.pi.ai"],
      selectorKind: "assistant",
      selectorLabel: "assistant",
      tiers: ["Free"],
      defaultModel: { id: "pi", label: "Pi" },
      models: [{ label: "Pi", minTier: "Free", efforts: [] }],
      modes: [],
      effortLabels: [],
      toggles: [],
      surfaces: [],
      tools: [],
      aliases: {},
      planPatterns: []
    },
    Vibe: {
      hosts: ["chat.mistral.ai"],
      // September 22: Chat merged into Work; Deep Research is now a Skill.
      // Legacy Enterprise controls remain recognizable when actually observed.
      selectorKind: "mode",
      selectorLabel: "chat mode",
      tiers: ["Free", "Pro", "Team", "Enterprise"],
      defaultModel: { id: "vibe", label: "Vibe" },
      defaultMode: "Fast",
      models: [{ label: "Vibe", minTier: "Free", efforts: [] }],
      modes: ["Fast", "Think"],
      detectedModes: ["Research"],
      effortLabels: [],
      toggles: [],
      surfaces: ["Work", "Code"],
      detectedSurfaces: ["Chat"],
      tools: [],
      aliases: { "Vibe Chat": "Vibe", "Mistral": "Vibe" },
      planPatterns: [["Enterprise", /\benterprise\b/i], ["Team", /\bteam\s+plan\b/i], ["Pro", /\bpro\s+plan\b/i]]
    },
    Qwen: {
      hosts: ["chat.qwen.ai"],
      selectorKind: "model",
      selectorLabel: "model",
      tiers: ["Free"],
      defaultModel: { id: "qwen3.7-plus", label: "Qwen3.7-Plus" },
      catalogMatch: true,
      models: [
        { label: "Qwen3.7-Plus", minTier: "Free", efforts: ["Auto", "Thinking", "Fast"], default: "Auto" },
        { label: "Qwen3.8-Max", minTier: "Free", efforts: [] },
        { label: "Qwen3.8-Omni-Flash", minTier: "Free", efforts: [] },
        { label: "Qwen3.7-Max", minTier: "Free", efforts: ["Auto", "Thinking", "Fast"], default: "Auto" },
        { label: "Qwen3.6-Plus", minTier: "Free", efforts: ["Auto", "Thinking", "Fast"], default: "Auto" },
        { label: "Qwen3.6-Max-Preview", minTier: "Free", efforts: ["Auto", "Thinking", "Fast"], default: "Auto" },
        { label: "Qwen3.6-27B", minTier: "Free", efforts: ["Auto", "Thinking", "Fast"], default: "Auto" },
        { label: "Qwen3.6-35B-A3B", minTier: "Free", efforts: ["Auto", "Thinking", "Fast"], default: "Auto" },
        { label: "Qwen3.5-Plus", minTier: "Free", efforts: ["Auto", "Thinking", "Fast"], default: "Auto" },
        { label: "Qwen3.5-Omni-Plus", minTier: "Free", efforts: ["Auto", "Thinking", "Fast"], default: "Auto" },
        { label: "Qwen3.5-Flash", minTier: "Free", efforts: ["Auto", "Thinking", "Fast"], default: "Auto" },
        { label: "Qwen3.5-397B-A17B", minTier: "Free", efforts: ["Auto", "Thinking", "Fast"], default: "Auto" },
        { label: "Qwen3.5-Omni-Flash", minTier: "Free", efforts: ["Auto", "Thinking", "Fast"], default: "Auto" },
        { label: "Qwen3-Max", minTier: "Free", efforts: ["Auto", "Thinking", "Fast"], default: "Auto" },
        { label: "Qwen3-235B-A22B-2507", minTier: "Free", efforts: ["Auto", "Thinking", "Fast"], default: "Auto" },
        { label: "Qwen3-Coder", minTier: "Free", efforts: ["Auto", "Thinking", "Fast"], default: "Auto" },
        { label: "Qwen3-VL-235B-A22B", minTier: "Free", efforts: ["Auto", "Thinking", "Fast"], default: "Auto" },
        { label: "Qwen3-Omni-Flash", minTier: "Free", efforts: ["Auto", "Thinking", "Fast"], default: "Auto" }
      ],
      modes: [],
      effortLabels: ["Auto", "Thinking", "Fast"],
      toggles: [],
      surfaces: [],
      tools: ["Deep Research", "Create Image", "Create Video", "Web Dev", "Slides", "Attachments", "Tools", "More"],
      aliases: {
        "Qwen3.6": "Qwen3.6-Plus",
        "Qwen3.6 Plus": "Qwen3.6-Plus",
        "Qwen3.6 Max Preview": "Qwen3.6-Max-Preview",
        "Qwen3-Max Thinking": "Qwen3-Max"
      },
      planPatterns: []
    },
    Kimi: {
      hosts: ["www.kimi.com"],
      selectorKind: "model",
      selectorLabel: "model",
      // Keep existing manual choices valid for accounts on legacy plans.
      tiers: ["Free", "Go", "Plus", "Pro", "Max", "Ultra", "Adagio", "Andante", "Moderato", "Allegretto", "Allegro", "Vivace"],
      defaultModel: { id: "instant", label: "Instant" },
      catalogMatch: true,
      models: [
        { label: "K3.1 Pro", minTier: "Free", efforts: ["Standard", "High", "Max"], default: "High", thinkingRequired: true },
        { label: "K3.2 Flash", minTier: "Free", efforts: ["Standard", "High", "Max"] },
        { label: "Instant", minTier: "Free", surfaces: ["Chat"], efforts: ["Standard", "High"] },
        { label: "K3", minTier: "Free", efforts: ["Standard", "High", "Max"], default: "High" },
        { label: "K2.8 Preview", minTier: "Free", efforts: [] }
      ],
      modes: [],
      effortLabels: ["Standard", "High", "Max"],
      toggles: [],
      surfaces: ["Chat", "Kimi Work", "Kimi Code", "Kimi Claw"],
      tools: ["Slides", "Deep Research", "Websites", "Docs", "Sheets", "Swarm", "Agent Swarm", "Web Search", "High-Speed", "Extra Long", "Context length", "Speed"],
      aliases: { "Kimi K3": "K3", "Kimi K3 Swarm": "K3 Swarm", "K3 Cluster": "K3 Swarm", "Kimi K3 Cluster": "K3 Swarm", "Kimi K2.6": "K2.6" },
      planPatterns: [
        ...["Ultra", "Max", "Pro", "Plus", "Go", "Free"].map((tier) =>
          [tier, new RegExp(`\\b(?:kimi\\s+${tier}|${tier}\\s+plan)\\b`, "i")]),
        ["Vivace", /\bvivace\b/i],
        ["Allegro", /\ballegro\b/i],
        ["Allegretto", /\ballegretto\b/i],
        ["Moderato", /\bmoderato\b/i],
        ["Andante", /\bandante\b/i],
        ["Adagio", /\badagio\b/i]
      ]
    },
    AI: {
      hosts: [],
      selectorKind: "model",
      selectorLabel: "model",
      tiers: ["Free"],
      defaultModel: { id: "default", label: "Default" },
      models: [{ label: "Default", minTier: "Free", efforts: [] }],
      modes: [],
      effortLabels: [],
      toggles: [],
      surfaces: [],
      tools: [],
      aliases: {},
      planPatterns: []
    }
  };

  function unique(values) {
    const seen = new Set();
    return (values || []).filter((value) => {
      const key = String(value || "").trim().toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  // Preserve live observations first. Only a category-specific exhaustive scan
  // is allowed to suppress its fallback; partial scans merge the known catalog
  // so one captured option cannot collapse a richer native menu.
  function mergeCapabilityOptions(active, detected, fallback, verified) {
    const observed = unique([...(active || []), ...(detected || [])]);
    return verified === true ? observed : unique([...observed, ...(fallback || [])]);
  }

  function providerForHost(hostname) {
    const host = String(hostname || "").toLowerCase();
    return Object.keys(PROVIDERS).find((name) => PROVIDERS[name].hosts.includes(host)) || "AI";
  }

  function normalizeOption(value) {
    return String(value || "")
      .replace(/[\u2010-\u2015]/g, "-")
      .replace(/\s+/g, " ")
      .trim();
  }

  function compact(value) {
    return normalizeOption(value).toLowerCase().replace(/[^a-z0-9.]/g, "");
  }

  function optionLabel(entry) {
    return typeof entry === "string" ? entry : String((entry && entry.label) || "");
  }

  // Resolve a provider rename/stale label to the current native label. Unknown
  // labels pass through unchanged so brand-new host options are never dropped.
  function resolveModelAlias(provider, label) {
    if (provider === "ChatGPT" && /^(?:GPT[- ]?)?Ada$/i.test(normalizeOption(label))) return "GPT Ada";
    const config = PROVIDERS[provider] || PROVIDERS.AI;
    const aliases = config.aliases || {};
    const target = compact(label);
    for (const [from, to] of Object.entries(aliases)) {
      if (compact(from) === target) return to;
    }
    return normalizeOption(label);
  }

  // Limited rollouts must never be inferred from a plan or another tab.
  function liveOnlyModel(provider, label) {
    return provider === "ChatGPT" && /\b(?:GPT[- ]?)?Ada\b/i.test(normalizeOption(label));
  }

  // A conversation may retain an old model name after access is revoked.
  // Only a settled, enabled option in this tab can make that name visible.
  function modelForDisplay(provider, model, snapshot) {
    if (!liveOnlyModel(provider, model?.label)) return model;
    return snapshot?.scanned === true && snapshot.models?.includes(model.label)
      ? model : PROVIDERS[provider].defaultModel;
  }

  function chatGPTEffort(value) {
    const plain = normalizeOption(value)
      .replace(/^(?:(?:thinking|reasoning)(?: level| effort)?|effort|select|selected|current)\s*[:,]?\s+/i, "")
      .replace(/\s+(?:thinking|reasoning)(?: level| effort)?$/i, "").replace(/\s*[✓✔]$/, "");
    if (/^(?:extra|x)[- ]?high$/i.test(plain)) return "XHigh";
    return PROVIDERS.ChatGPT.effortLabels.find((name) => compact(name) === compact(plain)) || "";
  }

  function chatProPreset(snapshot) {
    return !!snapshot?.scanned && /^(?:Default|GPT-6\.3(?: Astra)?)$/.test(snapshot.effortModel)
      && snapshot.efforts?.includes("Pro") && !snapshot.models?.includes("GPT-6.3 Pro");
  }

  // Read a compact pill, including screen-reader labels such as “6.3 Pro,
  // XHigh”. A lone Pro without a version is never a model.
  function chatGPTBadge(value) {
    const plain = normalizeOption(value).replace(/^(?:(?:select|current|choose|change) model|model(?: picker)?|currently)\s*[:,]?\s+/i, "");
    const match = plain.match(/^((?:GPT[- ]?)?(?:\d+\.\d+(?:\.\d+)*|\d+)(?:\s+(?:Sol(?: Work)?|Astra|Terra|Luna|Pro))?|(?:GPT[- ]?)?Ada|Default)(?:[\s,·:–-]+(.+))?$/i);
    if (!match || /^\d+$/.test(match[1])) return null;
    const effort = chatGPTEffort(match[2]);
    if (match[2] && !effort && !/^persistent(?: mode)?$/i.test(match[2])) return null;
    const name = match[1].replace(/^(\d)/, "GPT-$1");
    const model = liveOnlyModel("ChatGPT", name) ? "GPT Ada" : recognizeModels("ChatGPT", [name])[0];
    return model ? { model, effort } : null;
  }

  function isReasoningMenuHeading(provider, label) {
    // Gemini places this heading beside model rows. Use exact phrases so a
    // newly named model is preserved, and share the guard with cache cleanup.
    return (PROVIDERS[provider] || {}).selectorKind === "model"
      && /^(?:(?:thinking|reasoning)\s+(?:level|effort)|effort)$/i.test(normalizeOption(label));
  }

  function sanitizeModelLabels(provider, values) {
    const normalized = unique((values || []).map((value) => resolveModelAlias(provider, value)))
      .filter((label) => !isReasoningMenuHeading(provider, label));
    if (provider === "ChatGPT") {
      // "Instant 5.5" (the badged Instant reasoning row) briefly shipped as a
      // model label; it is a reasoning value, never a pickable model.
      return normalized.filter((label) => !/^instant\b/i.test(label));
    }
    if (provider !== "Claude") return normalized;

    // Claude 4 and 4.1 are retired, and a bare family major such as "Opus 4"
    // is ambiguous when the live option is "Opus 4.8". Never let an old or
    // truncated capability scan reintroduce those labels into Shiki's picker.
    return normalized.filter((label) => {
      // Older Claude models expose these as Extended-thinking switch states.
      // Also clean existing snapshots learned before the native-row guard.
      if (/^(?:on|off)$/i.test(label)) return false;
      if (/^Opus\s+4(?:\.1)?$/i.test(label)) return false;
      if (/^(?:Sonnet|Haiku)\s+4$/i.test(label)) return false;
      return true;
    });
  }

  // Only established, unambiguous release lines participate in the compact
  // picker. A new family or specialized suffix stays prominent until its
  // relationship is known; a higher version in one family says nothing about
  // another family. This affects presentation, never availability or identity.
  function modelReleaseLine(provider, label) {
    if ((PROVIDERS[provider] || {}).selectorKind !== "model") return null;
    const value = normalizeOption(label);
    const aggregate = provider === "Perplexity";
    let family = "";
    let version = "";
    let match;
    if ((provider === "Claude" || aggregate) && (match = value.match(/^(?:Claude\s+)?(Opus|Sonnet|Haiku|Fable)\s+(\d+(?:\.\d+)*)$/i))) {
      family = `claude:${match[1].toLowerCase()}`;
      version = match[2];
    } else if (provider === "ChatGPT" && (match = value.match(/^GPT[-\s]?(\d+(?:\.\d+)*) Pro$/i))) {
      family = "gpt:pro";
      version = match[1];
    } else if ((provider === "ChatGPT" || aggregate) && (match = value.match(/^GPT[-\s]?(\d+(?:\.\d+)*)$/i))) {
      family = "gpt";
      version = match[1];
    } else if ((provider === "Gemini" || aggregate) && (match = value.match(/^(?:Gemini\s+)?(\d+(?:\.\d+)*)\s+(Pro|Flash(?:[-\s]Lite)?)$/i))) {
      family = `gemini:${match[2].toLowerCase().replace(/\s/g, "-")}`;
      version = match[1];
    } else if ((provider === "Qwen" || aggregate) && (match = value.match(/^Qwen(\d+(?:\.\d+)*)[-\s](Plus|Max|Flash)$/i))) {
      family = `qwen:${match[2].toLowerCase()}`;
      version = match[1];
    } else if ((provider === "Kimi" || aggregate) && (match = value.match(/^(?:Kimi\s+)?K(\d+(?:\.\d+)*)$/i))) {
      family = "kimi:k";
      version = match[1];
    }
    if (!family) return null;
    const parts = version.split(".").map(Number);
    return parts.every(Number.isSafeInteger) ? { family, version: parts } : null;
  }

  function compareReleaseVersions(left, right) {
    for (let index = 0; index < Math.max(left.length, right.length); index++) {
      const difference = (left[index] || 0) - (right[index] || 0);
      if (difference) return difference;
    }
    return 0;
  }

  // Preserve native order and the exact labels in both groups. The selected
  // model always stays in the main group, including when it is an older pick.
  // Nothing is deleted, selected, aliased, or sorted by this presentation step.
  function groupModelChoices(provider, labels, selectedLabel = "", confirmedLabels = []) {
    const choices = Array.isArray(labels) ? labels : [];
    const releases = choices.map((label) => modelReleaseLine(provider, label));
    const confirmed = choices.map((label) => Array.isArray(confirmedLabels)
      && confirmedLabels.some((observed) => modelIdentityMatches(label, observed)));
    const newest = new Map();
    const newestConfirmed = new Map();
    releases.forEach((release, index) => {
      if (!release) return;
      const previous = newest.get(release.family);
      if (!previous || compareReleaseVersions(release.version, previous) > 0) {
        newest.set(release.family, release.version);
      }
      const previousConfirmed = newestConfirmed.get(release.family);
      if (confirmed[index] && (!previousConfirmed || compareReleaseVersions(release.version, previousConfirmed) > 0)) {
        newestConfirmed.set(release.family, release.version);
      }
    });
    const current = [];
    const older = [];
    // Kimi explicitly puts these two entries under More models. Pro and
    // Flash are parallel choices, so numeric version ordering alone is wrong.
    const kimiMain = (label) => /^(?:Kimi\s+)?K3\.(?:1 Pro|2 Flash)$/i.test(label);
    const hasKimiMain = provider === "Kimi" && choices.some(kimiMain);
    const confirmedKimiMain = hasKimiMain && choices.some((label, index) => confirmed[index] && kimiMain(label));
    choices.forEach((label, index) => {
      const release = releases[index];
      const superseded = release && compareReleaseVersions(release.version, newest.get(release.family)) < 0;
      // A partial scan may merge a newer catalog-only choice that the account
      // cannot use. Keep the newest live-confirmed sibling prominent until a
      // newer sibling is confirmed too; never promote a speculative fallback
      // at the expense of the only observed usable release in that family.
      const latestConfirmed = release && confirmed[index]
        && compareReleaseVersions(release.version, newestConfirmed.get(release.family)) === 0;
      const kimiLegacy = hasKimiMain && /^(?:Kimi\s+)?K(?:3|2\.8 Preview)$/i.test(label)
        && (!confirmed[index] || confirmedKimiMain);
      const outdated = kimiLegacy || (superseded && !latestConfirmed);
      (outdated && !modelIdentityMatches(label, selectedLabel) ? older : current).push(label);
    });
    return { current, older };
  }

  // Plan/rollout badges decorating an option row ("Claude Opus 4.8  Max").
  // Returned as metadata; the badge word is never folded into the label unless
  // the matched label itself contains it (e.g. "Qwen3.7-Max").
  function optionBadgesFor(text, matchedLabel) {
    // Badges render as trailing chips whose textContent concatenates onto the
    // label ("GPT-5.6 TerraNew", "Claude Opus 4.8Max"), so compare compacted
    // text suffixes. A badge word that is part of the model's own name
    // (Qwen3.7-Max) is never treated as a badge.
    const row = compact(text);
    const label = compact(matchedLabel);
    const found = [];
    OPTION_BADGES.forEach((badge) => {
      const badgeCompact = compact(badge);
      if (!badgeCompact || label.includes(badgeCompact)) return;
      if (row.endsWith(badgeCompact)) found.push(badge);
    });
    return found;
  }

  // Perplexity uses display names and Poe frequently uses hyphenated bot IDs.
  // Share the version and suffix rules without rewriting the selected row or
  // accidentally joining words from adjacent rows in a multiline scan.
  const vendorModels = [
    /Sonar(?:[- ]+[0-9]+)?/,
    /GPT[- ]?[0-9]+(?:\.[0-9]+)*(?:[- ]+(?:Sol|Terra|Luna|Astra|Thinking|Pro))?/,
    /Claude[- ]+(?:Fable|Opus|Sonnet|Haiku)[- ]+[0-9]+(?:\.[0-9]+)*/,
    /Gemini[- ]+(?:[0-9.]+[- ]+)?(?:Flash(?:[- ]+Lite)?|Pro|Argon|Hydrogen|Helium|Neon|Carbon)/,
    /Grok[- ]+[0-9]+(?:\.[0-9]+)*/,
    /DeepSeek[- ]?V?[0-9]+(?:\.[0-9]+)*(?:[- ](?:Flash|Pro))?/,
    /Qwen[0-9.]+(?:-\w+)*/,
    /Kimi[- ]+K?[0-9.]+(?:[- ](?:Pro|Flash))?/,
    /GLM[- ]+[0-9.]+/,
    /Nemotron[- ]+[0-9.]+(?:[- ]+(?:Super(?:[- ]VL)?|Ultra|Nano))?/
  ].map((pattern) => pattern.source).join("|");
  const perplexityModel = new RegExp("\\b(?:" + vendorModels + "|Amazon Ergo [0-9.]+)\\b", "i");
  const poeModel = new RegExp("\\b(?:Assistant\\b|" + vendorModels + "|Mistral[- ]Large[- ][0-9.]+)(?![0-9.])", "gi");

  // Catalog-backed providers still receive new rollout rows before Shiki's
  // fallback catalog is updated. Recognize conservative, model-shaped labels
  // from otherwise-unmatched rows so the live page can extend the catalog.
  function uncataloguedModelFor(provider, row) {
    let match = null;
    if (provider === "Qwen") {
      match = normalizeOption(row).match(/\bQwen[0-9]+(?:\.[0-9]+)*(?:[-\s](?:Max|Plus|Flash|Omni|Coder|VL|Preview|[0-9]+B|A[0-9]+B|[0-9]{4}))*/i);
    } else if (provider === "Kimi") {
      match = normalizeOption(row).match(/\b(?:Kimi\s+)?K[0-9]+(?:\.[0-9]+)*(?:\s+(?:Swarm|Cluster|Pro|Flash|Preview))?(?![0-9.])/i);
    } else if (provider === "Perplexity") {
      match = normalizeOption(row).match(perplexityModel);
    }
    if (!match) return "";
    const value = normalizeOption(match[0]);
    if (provider === "Kimi") return value.replace(/^Kimi\s+/i, "");
    if (provider === "Qwen") return value.replace(/\s+/g, "-");
    return value
      .replace(/^GPT\s+/i, "GPT-")
      .replace(/^Claude\s+(?=Fable|Opus|Sonnet|Haiku)/i, "Claude ");
  }

  // Match menu rows against the provider's known catalog + aliases. Used for
  // providers whose native menus mix vendor names, badges, and descriptions
  // (Perplexity, Qwen, Kimi). Returns [{ label, badges }] in catalog order.
  function recognizeCatalogModels(provider, values) {
    const config = PROVIDERS[provider] || PROVIDERS.AI;
    const candidates = [
      ...config.models.map((model) => model.label),
      ...Object.keys(config.aliases || {})
    ];
    const rows = (values || []).map(normalizeOption).filter(Boolean);
    const found = new Map();
    rows.forEach((row) => {
      const rowCompact = compact(row);
      let best = null;
      candidates.forEach((candidate) => {
        const candidateCompact = compact(candidate);
        if (!candidateCompact || !rowCompact.includes(candidateCompact)) return;
        const suffix = rowCompact.slice(rowCompact.indexOf(candidateCompact) + candidateCompact.length);
        if (/\d$/.test(candidateCompact) && /^(?:\d|\.\d)/.test(suffix)) return;
        if (!best || candidateCompact.length > compact(best).length) best = candidate;
      });
      const parsed = uncataloguedModelFor(provider, row);
      const catalogLabel = best ? resolveModelAlias(provider, best) : "";
      // Preserve dated and preview variants even when the base model is in
      // the catalog (e.g. Qwen3.8-Max-0902 alongside Qwen3.8-Max).
      const longerVariant = compact(parsed).startsWith(compact(catalogLabel))
        && compact(parsed).length > compact(catalogLabel).length;
      const label = !best || longerVariant ? parsed : catalogLabel;
      if (!label) return;
      const badges = optionBadgesFor(row, label);
      const existing = found.get(label) || [];
      found.set(label, unique([...existing, ...badges]));
    });
    const ordered = [];
    config.models.forEach((model) => {
      if (found.has(model.label)) ordered.push({ label: model.label, badges: found.get(model.label) });
    });
    found.forEach((badges, label) => {
      if (!ordered.some((entry) => entry.label === label)) ordered.push({ label, badges });
    });
    return ordered;
  }

  function recognizeModelDetails(provider, values) {
    if ((PROVIDERS[provider] || {}).catalogMatch) {
      return recognizeCatalogModels(provider, values);
    }
    return recognizeModels(provider, values).map((label) => ({ label, badges: [] }));
  }

  // This accepts a label isolated from a proven native picker option, never
  // arbitrary page text. New families and suffixes must keep their full native
  // identity instead of being truncated by the legacy regex recognizers.
  function nativeModelLabel(provider, value) {
    const config = PROVIDERS[provider] || PROVIDERS.AI;
    if (!["model", "bot", "style", "assistant"].includes(config.selectorKind)) return "";
    let label = normalizeOption(value)
      .replace(/^(?:selected|current (?:model|bot|style)|(?:select|choose|change) (?:model|bot|style)|model|bot|style)\s*[:,]?\s+/i, "")
      .replace(/\s*[✓✔]$/, "")
      .replace(/(?<=\d)(?:Default|Latest|New)$/, "").trim();
    if (provider === "ChatGPT") {
      label = resolveModelAlias(provider, label);
      if (liveOnlyModel(provider, label) && label !== "GPT Ada") return "";
      if (/^(?:(?:enable|disable|toggle|turn (?:on|off)) )?(?:persistent(?: mode)?|skydive|web search|think harder|fast mode|higher intelligence|speed|standard|fast|ultrafast|x[- ]?high|extra[- ]?high)(?: (?:on|off))?$/i.test(label)) return "";
    }
    if (!label || !/[a-z]/i.test(label) || label.length > 80 || label.split(/\s+/).length > 8 || /[@\n<>]|https?:\/\//i.test(label)) return "";
    if (/^\(?opens?\s+in\s+(?:a\s+)?new\s+(?:tab|window)\)?$/i.test(label)) return "";
    if (/^(?:sign (?:in|up)|log in|get more access|unlock|loading)\b/i.test(label)) return "";
    if (provider === "Gemini" && /^(?:everyday help|deeper analysis|code & complex work|selected)$/i.test(label)) return "";
    if (provider === "Poe" && /^assistant$/i.test(label)) return "Assistant";
    if (isReasoningMenuHeading(provider, label) || /^effort$/i.test(label) || (provider === "Claude" && /^(?:extra|xhigh|on|off)$/i.test(label))) return "";
    if (/^(?:(?:more|other|older|legacy|all|open|show|hide|select|choose|change|search|manage|explore|browse)\b|(?:new|create)\s+(?:chat|bot)|upgrade\b|subscribe\b|settings\b|learn more\b|cancel$|close$|back$|models?(?:$|\s+(?:picker|selector|menu))|bots?$|chat styles?$|assistants?$|thinking effort\b|reasoning\b|currently\b)/i.test(label)) return "";
    if (compact(label) === compact(provider) && !config.models.some((model) => compact(model.label) === compact(label))) return "";
    if (OPTION_BADGES.some((badge) => compact(badge) === compact(label))) return "";
    if (/^(?:for|best for|most|our|use|access|available|limited|try|learn)\b/i.test(label)) return "";
    const nonModels = [...(config.effortLabels || []), ...(config.modes || []), ...(config.detectedModes || []), ...(config.toggles || []), ...(config.surfaces || []), ...(config.tools || [])].map(optionLabel);
    if (nonModels.some((entry) => compact(entry) === compact(label))) return "";
    const known = recognizeModels(provider, [label]).find((entry) => modelIdentityMatches(entry, label));
    return known || label;
  }

  function modelIdentityMatches(wanted, actual) {
    const targets = modelOptionAliases(wanted);
    const observed = modelOptionAliases(actual);
    return targets.some((target) => observed.includes(target));
  }

  function recognizeModels(provider, values) {
    if ((PROVIDERS[provider] || {}).catalogMatch) {
      return recognizeCatalogModels(provider, values).map((entry) => entry.label);
    }
    const joined = (values || []).map((value) => provider === "ChatGPT"
      ? resolveModelAlias(provider, value) : normalizeOption(value)).join("\n");
    const found = [];
    let matches = [];
    // NOTE: menu-row textContent concatenates spans without whitespace
    // ("Opus 4.8For complex tasks"), so version numbers end with a (?![0-9.])
    // lookahead instead of \b, and suffix words allow a following capital.
    if (provider === "ChatGPT") {
      // o-series suffixes are a fixed vocabulary; matching any following word
      // swallowed row descriptions ("o3 intelligence…") into bogus model labels.
      matches = joined.match(/\b(?:GPT[-\s]?[0-9]+(?:\.[0-9]+)*(?:\s+(?:Sol(?:\s+Work)?|Terra|Luna|Astra|Pro))?|o[0-9]+(?:[-\s](?:mini|high|pro|preview))?(?![0-9.])\b)|^Default$/gim) || [];
      matches = matches.map((value) => /^gpt/i.test(value)
        ? `GPT-${value.replace(/^gpt[-\s]?/i, "").replace(/\b(sol|terra|luna|astra|pro)\b/gi, (word) => word[0].toUpperCase() + word.slice(1).toLowerCase())}`
        : /^default$/i.test(value) ? "Default" : value.toLowerCase());
    } else if (provider === "Claude") {
      matches = joined.match(/\b(?:Claude\s+)?(?:Fable|Opus|Sonnet|Haiku)\s+[0-9]+(?:\.[0-9]+)*(?![0-9.])/gi) || [];
      matches = matches.map((value) => value.replace(/^Claude\s+/i, "").replace(/^(fable|opus|sonnet|haiku)/i, (word) => word[0].toUpperCase() + word.slice(1).toLowerCase()));
    } else if (provider === "Gemini") {
      // Case-sensitive: the (?![a-z]) boundary must allow a following capital
      // ("3.1 ProAdvanced math…") while rejecting mid-word hits ("Promax").
      matches = joined.match(/\b(?:Gemini +)?[0-9]+(?:\.[0-9]+)* +(?:Flash[- ]Lite|Flash|Pro|Argon|Hydrogen|Neon|Carbon)(?![a-z])|^(?:Gemini +)?(?:Auto|Helium|Neon|Carbon|Hydrogen|Argon)$/gm) || [];
      matches = matches.map((value) => /^\d/.test(value) ? `Gemini ${value}` : value.replace(/^Gemini (?=[A-Z])/, ""));
    } else if (provider === "Grok") {
      matches = joined.match(/\bGrok\s+[0-9]+(?:\.[0-9]+)*(?![0-9.])/gi) || [];
      matches = matches.map((value) => value.replace(/^grok/i, "Grok"));
    } else if (provider === "DeepSeek") {
      matches = joined.match(/\bDeepSeek[-\s]?V?[0-9]+(?:\.[0-9]+)*(?:[- ](?:Flash|Pro))?(?![0-9.])/gi) || [];
      matches = matches.map((value) => value
        .replace(/^deepseek[-\s]?/i, "DeepSeek ")
        .replace(/\bv(?=\d)/i, "V"));
    } else if (provider === "Poe") {
      // Native bot IDs use hyphens; preserve them for exact host selection.
      matches = joined.match(poeModel) || [];
    } else if (provider === "Meta AI") {
      matches = joined.match(/\bMuse\s+(?:Spark(?:\s+Open)?|Wonder(?:\s+Full)?)(?:\s+[0-9]+(?:\.[0-9]+)*)?\b/gi) || [];
      matches = matches.map((value) => value.replace(/^muse\s+spark/i, "Muse Spark"));
    } else if (provider === "Character.AI") {
      // Keep observed legacy styles, but never turn PipSqueak 3 into PipSqueak.
      matches = joined.match(/\b(?:PipSqueak(?:\s+[0-9]+)?|ShortSqueak|DeepSqueak|LongSqueak|Rawr|Dynamic|Prime|Braniac|Brainiac|Flash|Goro|Pawly)(?![0-9.])/gi) || [];
      const styles = ["PipSqueak", "ShortSqueak", "DeepSqueak", "LongSqueak", "Rawr", "Dynamic", "Prime", "Braniac", "Brainiac", "Flash", "Goro", "Pawly"];
      matches = matches.map((value) => value.replace(/^[a-z]+/i, (word) => styles.find((style) => style.toLowerCase() === word.toLowerCase()) || word));
    }
    found.push(...matches.map(normalizeOption));
    return sanitizeModelLabels(provider, found);
  }

  function recognizeLabelled(labels, values) {
    const texts = (values || []).map(normalizeOption);
    const found = new Set();
    texts.forEach((text) => {
      const textCompact = text.toLowerCase().replace(/[^a-z0-9]+/g, "");
      // Menu rows normally start with the level ("AutoChooses Fast or Expert"),
      // while collapsed provider controls commonly end with it ("Model: Opus
      // 4.8 Low"). A prefix match must beat a suffix match so a row's own name
      // wins over another level mentioned in its description.
      const matches = labels
        .map(optionLabel)
        .map((label) => ({ label, alias: label.toLowerCase().replace(/[^a-z0-9]+/g, "") }))
        .map(({ label, alias }) => ({
          label,
          alias,
          rank: !alias ? 0
            : textCompact === alias ? 3
              : textCompact.startsWith(alias) ? 2
                : textCompact.endsWith(alias) ? 1 : 0
        }))
        .filter((entry) => entry.rank > 0);
      matches.sort((a, b) => (b.rank - a.rank) || (b.alias.length - a.alias.length));
      if (matches[0]) found.add(matches[0].label);
    });
    return labels.map(optionLabel).filter((label) => found.has(label));
  }

  function recognizeEfforts(provider, values) {
    const config = PROVIDERS[provider] || PROVIDERS.AI;
    const aliased = (values || []).map((value) => {
      // Both menus have a separate speed setting. Prefix matching must not
      // mistake these rows for Ultra or High.
      if (provider === "ChatGPT" && /(?:\bultrafast\b|\bthink harder\b|\bpersistent\b|^profile\b|^pro plan\b)/i.test(value)) return "";
      if (provider === "Kimi" && /\bhigh[- ]?speed\b/i.test(value)) return "";
      // A GPT-6 Pro model row is not the Pro thinking level. Remove the
      // recognized model prefix before testing whether a closed picker also
      // carries a distinct effort value (e.g. GPT-6 Pro Pro Extended).
      if (provider !== "ChatGPT") return value;
      return normalizeOption(value)
        .replace(/(?:\bGPT[- ]?)?\b\d+(?:\.\d+)*\s+Pro\b/gi, "")
        .replace(/\b(?:extra|x)[ -]?high\b/gi, "XHigh");
    }).map((value) => {
      const c = String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
      if (c.startsWith("extrahigh") || c.startsWith("xhigh") || c === "extra") return provider === "ChatGPT" ? "XHigh" : "Extra High";
      return value;
    });
    return recognizeLabelled(config.effortLabels, aliased);
  }

  function recognizeModes(provider, values) {
    const config = PROVIDERS[provider] || PROVIDERS.AI;
    return recognizeLabelled([...(config.modes || []), ...(config.detectedModes || [])], values);
  }

  // DOM textContent concatenates adjacent spans without whitespace ("Extended" +
  // "Always uses deep reasoning" reads back as "ExtendedAlways…"), so toggle
  // matching compares compacted text prefixes instead of word boundaries.
  function toggleMatchesText(label, text) {
    const needle = String(label).toLowerCase().replace(/[^a-z0-9]+/g, "");
    const haystack = normalizeOption(text).toLowerCase().replace(/[^a-z0-9]+/g, "");
    return !!needle && (haystack === needle || haystack.startsWith(needle) || haystack.endsWith(needle));
  }

  function recognizeToggles(provider, values) {
    const config = PROVIDERS[provider] || PROVIDERS.AI;
    return config.toggles.filter((label) => (values || []).some((text) => toggleMatchesText(label, text)));
  }

  // Product surfaces (ChatGPT's Chat/Work, Claude's Chat/Cowork) render as a
  // segmented radio pair. Match checked-state entries against the provider's
  // configured surfaces to report which surfaces exist and which is active.
  function recognizeSurfaces(provider, entries) {
    const config = PROVIDERS[provider] || PROVIDERS.AI;
    const labels = [...(config.surfaces || []), ...(config.detectedSurfaces || [])].map(optionLabel);
    const found = [];
    let active = "";
    (entries || []).forEach((entry) => {
      if (!entry || typeof entry.checked !== "boolean") return;
      const textCompact = compact(entry.text);
      let best = null;
      labels.forEach((label) => {
        const labelCompact = compact(label);
        if (!labelCompact) return;
        const rank = textCompact === labelCompact ? 2 : textCompact.startsWith(labelCompact) ? 1 : 0;
        if (rank && (!best || rank > best.rank || labelCompact.length > compact(best.label).length)) {
          best = { label, rank };
        }
      });
      if (!best) return;
      if (!found.includes(best.label)) found.push(best.label);
      if (entry.checked) active = best.label;
    });
    return { surfaces: labels.filter((label) => found.includes(label)), active };
  }

  // Active on/off state for known feature toggles, read from switch/radio
  // semantics rather than visible text. `entries` = [{ text, checked }].
  function recognizeToggleStates(provider, entries) {
    const config = PROVIDERS[provider] || PROVIDERS.AI;
    const states = {};
    (entries || []).forEach((entry) => {
      if (!entry || typeof entry.checked !== "boolean") return;
      config.toggles.forEach((label) => {
        if (toggleMatchesText(label, entry.text)) states[label] = entry.checked;
      });
    });
    return states;
  }

  function isCapabilitySubmenu(kind, text, hasSubmenu = false) {
    const value = normalizeOption(text);
    if (kind === "models") {
      const navigationRow = /^(?:more|legacy|other|older)\s+models?\b|^expand\s+more\b/i.test(value);
      // ChatGPT can show Default above the slider while its pill names Sol.
      if (hasSubmenu && /^Default$/i.test(value)) return true;
      return navigationRow || (hasSubmenu
        && /gpt[-\s]?\d|fable|opus|sonnet|haiku|gemini|grok|deepseek|sonar|qwen|kimi|muse\s+spark|vibe|chat styles?|pipsqueak|dynamic|\bo\d\b|models?|bots?/i.test(value));
    }
    return /^(?:effort|thinking\s+(?:level|effort)|reasoning)\b/i.test(value)
      || (hasSubmenu && /^(?:thinking\s+)?effort/i.test(value));
  }

  // Decide whether a dialog's own text contains provider capability controls.
  // This lets the content probe ignore unrelated persistent dialogs (cookie
  // consent, sign-in, onboarding) without banning providers that legitimately
  // render a model picker inside a dialog-shaped surface.
  function capabilityEvidenceForText(provider, text) {
    const value = normalizeOption(text);
    if (!value) return false;
    const values = [value];
    if (recognizeModels(provider, values).length) return true;
    if (recognizeModes(provider, values).length) return true;
    if (recognizeEfforts(provider, values).length) return true;
    if (recognizeToggles(provider, values).length) return true;
    return isCapabilitySubmenu("models", value, false)
      || isCapabilitySubmenu("effort", value, false)
      || /^(?:models?|bots?|chat styles?|assistants?)\b/i.test(value);
  }

  // Convert probe evidence into independent verification flags. This is kept
  // pure so the failure mode that prompted per-category verification is directly testable.
  function verificationForScan(config, evidence = {}) {
    const selectorKind = config?.selectorKind || "model";
    const modelSelectorKind = ["model", "bot", "style", "assistant"].includes(selectorKind);
    const modelsVerified = evidence.nativeControl === true
      && evidence.rootMenuOpened === true && evidence.rootMenuComplete === true
      && modelSelectorKind
      && (evidence.modelSubmenuRequired !== true
        || (evidence.modelSubmenuOpened === true && evidence.modelSubmenuComplete === true));
    const secondaryMenuOpened = evidence.secondaryControlSeparate === true
      ? evidence.secondaryMenuOpened === true
      : evidence.rootMenuOpened === true;
    const secondaryMenuComplete = evidence.secondaryControlSeparate === true
      ? evidence.secondaryMenuComplete === true
      : evidence.rootMenuComplete === true;
    const secondaryNativeControl = evidence.secondaryControlSeparate === true
      ? evidence.secondaryNativeControl === true
      : evidence.nativeControl === true;
    const modesVerified = evidence.inlineModesObserved === true
      || (evidence.modesObserved === true
        && (selectorKind === "mode"
          ? evidence.nativeControl === true && evidence.rootMenuOpened === true && evidence.rootMenuComplete === true
          : secondaryNativeControl && secondaryMenuOpened && secondaryMenuComplete));
    const effortsVerified = secondaryNativeControl
      && secondaryMenuOpened && secondaryMenuComplete
      && evidence.effortsObserved === true
      && (evidence.effortSubmenuRequired !== true
        || (evidence.effortSubmenuOpened === true && evidence.effortSubmenuComplete === true));
    const togglesVerified = (config?.toggles || []).length === 0 || evidence.togglesObserved === true;
    const expectedSurfaces = (config?.surfaces || []).map(optionLabel);
    const observedSurfaces = evidence.surfaces || [];
    const surfacesVerified = expectedSurfaces.length === 0
      || expectedSurfaces.every((label) => observedSurfaces.includes(label));
    const primaryOptionsVerified = selectorKind === "mode" ? modesVerified : modelsVerified;
    return {
      modelsVerified,
      modesVerified,
      effortsVerified,
      togglesVerified,
      surfacesVerified,
      primaryOptionsVerified,
      optionsVerified: primaryOptionsVerified
    };
  }

  function explicitPlan(provider, values) {
    const config = PROVIDERS[provider] || PROVIDERS.AI;
    const joined = (values || []).map(normalizeOption).join("\n");
    for (const [label, pattern] of config.planPatterns) {
      if (pattern.test(joined)) return label;
    }
    return "";
  }

  function modelOptionAliases(value) {
    const value2 = normalizeOption(value).toLowerCase().replace(/[^a-z0-9.]/g, "");
    if (!value2) return [];
    const withoutState = value2.replace(/^(?:selected|currentmodel)/, "");
    const withoutBrand = withoutState.replace(/^(?:chatgpt|claude|gemini|kimi)/, "");
    // Kimi documents Swarm/Cluster as translated names for the same option.
    // Match both directions when selecting its actual native row.
    const kimiSwarm = withoutBrand.replace(/^k3cluster/, "k3swarm");
    return unique([value2, withoutState, withoutBrand, kimiSwarm]);
  }

  function modelOptionScore(label, optionText) {
    if (/^(?:Opus\s+4(?:\.1)?|Sonnet\s+4|Haiku\s+4)$/i.test(normalizeOption(label))) return 0;
    const targets = modelOptionAliases(label);
    const options = modelOptionAliases(optionText);
    let best = 0;
    const hasVersionExtension = (option, target, index) => {
      const suffix = option.slice(index + target.length);
      return /\d$/.test(target) && /^(?:\d|\.\d)/.test(suffix);
    };
    targets.forEach((target) => {
      options.forEach((option) => {
        if (option === target) {
          best = Math.max(best, 300 - option.length);
          return;
        }
        if (option.startsWith(target) && !hasVersionExtension(option, target, 0)) {
          best = Math.max(best, 200 - option.length);
          return;
        }
        const index = option.indexOf(target);
        if (index >= 0 && !hasVersionExtension(option, target, index)) {
          best = Math.max(best, 100 - option.length);
        }
      });
    });
    return best;
  }

  function inferPlan(provider, capabilities) {
    const values = capabilities?.texts || [];
    const explicit = explicitPlan(provider, values);
    if (explicit) return { label: explicit, confidence: "high", source: "page" };

    const efforts = new Set((capabilities?.efforts || []).map((value) => normalizeOption(value).toLowerCase()));
    const modes = new Set((capabilities?.modes || []).map((value) => normalizeOption(value).toLowerCase()));
    if (provider === "ChatGPT") {
      // Workspace access can include Pro controls without a personal Pro plan.
      // Free and Go can both lack a manual picker.
      if (efforts.has("pro")) {
        return { label: "Pro or workspace", confidence: "medium", source: "capabilities" };
      }
      if (capabilities?.modelSelector && ["light", "medium", "high", "xhigh", "extra high", "max"].some((level) => efforts.has(level))) {
        return { label: "Plus or workspace", confidence: "medium", source: "capabilities" };
      }
      return { label: "Not shown on page", confidence: "low", source: "capabilities" };
    }
    if (provider === "Claude") {
      if (capabilities?.scanned && capabilities?.nativeControl === false) {
        return { label: "Free", confidence: "medium", source: "capabilities" };
      }
      return { label: "Not shown on page", confidence: "low", source: "capabilities" };
    }
    if (provider === "Gemini") {
      if (efforts.has("deep think")) return { label: "AI Ultra", confidence: "high", source: "capabilities" };
      // A locked model can be visible on a lower tier.
      return { label: "Not shown on page", confidence: "low", source: "capabilities" };
    }
    if (provider === "Grok") {
      if (modes.has("heavy")) return { label: "SuperGrok Heavy", confidence: "medium", source: "capabilities" };
      if (modes.has("expert")) return { label: "SuperGrok or higher", confidence: "medium", source: "capabilities" };
      return { label: "Not shown on page", confidence: "low", source: "capabilities" };
    }
    if (provider === "DeepSeek") return { label: "Free", confidence: "medium", source: "capabilities" };
    if (["Meta AI", "Pi", "Qwen"].includes(provider)) return { label: "Free", confidence: "medium", source: "capabilities" };
    if (provider === "Kimi") return { label: "Not shown on page", confidence: "low", source: "capabilities" };
    if (provider === "Character.AI") return { label: explicit || "Not shown on page", confidence: explicit ? "high" : "low", source: explicit ? "page" : "capabilities" };
    if (provider === "Poe") return { label: explicit || "Not shown on page", confidence: explicit ? "high" : "low", source: explicit ? "page" : "capabilities" };
    if (provider === "Copilot") return { label: explicit || "Not shown on page", confidence: explicit ? "high" : "low", source: explicit ? "page" : "capabilities" };
    if (provider === "Perplexity") {
      const advanced = (capabilities?.models || []).some((model) => !/^Best$/i.test(normalizeOption(model)));
      if (advanced) return { label: "Pro or Max", confidence: "medium", source: "capabilities" };
      return { label: "Not shown on page", confidence: "low", source: "capabilities" };
    }
    if (provider === "Vibe") return { label: explicit || "Not shown on page", confidence: explicit ? "high" : "low", source: explicit ? "page" : "capabilities" };
    return { label: "Unknown", confidence: "low", source: "capabilities" };
  }

  // How much Shiki actually verified about the provider's native controls.
  // An unknown plan is never grounds to call a selector unavailable: only a
  // completed scan that found no native control at all reports "unavailable".
  function availabilityFor(snapshot) {
    if (!snapshot || typeof snapshot !== "object" || !snapshot.scanned) return "unknown";
    if (snapshot.nativeControl === false) return "unavailable";
    const primaryVerified = snapshot.primaryOptionsVerified === true
      || snapshot.optionsVerified === true;
    if (primaryVerified) return "confirmed";
    return "uncertain";
  }

  // Whether an individual option is supported by live evidence. An incomplete
  // scan may still merge catalog fallbacks for visibility, but catalog-only
  // rows must not masquerade as confirmed clickable native choices.
  function liveOptionStatus(snapshot, kind, label, activeLabel = "") {
    const axis = ["models", "modes", "efforts", "toggles"].includes(kind) ? kind : "models";
    const target = normalizeOption(label).toLowerCase();
    const active = normalizeOption(activeLabel).toLowerCase();
    if (target && active === target) return "confirmed";
    const observed = Array.isArray(snapshot?.[axis]) ? snapshot[axis] : [];
    return observed.some((value) => normalizeOption(value).toLowerCase() === target)
      ? "confirmed"
      : "unverified";
  }

  // Freshness class for a snapshot, given the caller's TTL.
  function freshnessFor(snapshot, ttlMs, now = Date.now()) {
    if (!snapshot || typeof snapshot !== "object") return "none";
    if (!snapshot.scanned) return "detecting";
    const age = now - (Number(snapshot.updatedAt) || 0);
    if (age < 0) return "stale";
    return age <= ttlMs ? "live" : "stale";
  }

  // Stable identity for a conversation link so retitled slugs, query strings,
  // and hash fragments never create duplicate entries. Perplexity thread URLs
  // end in a mixed-case/digit id token after the human slug; key on that.
  function canonicalConversationId(provider, href) {
    // Extract the pathname without relying on the URL constructor (this module
    // also runs in bare test sandboxes): strip scheme+host, query, and hash.
    const raw = String(href || "");
    const withoutOrigin = raw.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, "");
    const path = (withoutOrigin.split(/[?#]/)[0] || "/").replace(/\/+$/, "") || "/";
    if (provider === "Perplexity") {
      const segments = path.split("/").filter(Boolean);
      const last = segments[segments.length - 1] || "";
      // Plain-UUID thread paths are already stable — never truncate them.
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(last)) return path;
      const tail = last.split("-").pop() || "";
      if (segments.length >= 2 && tail.length >= 12 && /[A-Z0-9]/.test(tail) && /^[A-Za-z0-9_.]+$/.test(tail)) {
        return `/${segments[0]}/${tail}`;
      }
    }
    return path;
  }

  function sanitizeCapabilitySnapshot(provider, snapshot, extensionVersion = "", live = false) {
    if (!snapshot || typeof snapshot !== "object") return null;
    if (snapshot.schemaVersion !== CAPABILITY_SCHEMA_VERSION) return null;
    if (extensionVersion && snapshot.extensionVersion !== extensionVersion) return null;
    if (snapshot.provider && snapshot.provider !== provider) return null;

    const config = PROVIDERS[provider] || PROVIDERS.AI;
    const efforts = unique(snapshot.efforts || []).filter((label) => config.effortLabels.includes(label));
    const modeLabels = [...(config.modes || []), ...(config.detectedModes || [])].map(optionLabel);
    const modes = unique(snapshot.modes || []).filter((label) => modeLabels.includes(label));
    const toggles = unique(snapshot.toggles || []).filter((label) => config.toggles.includes(label));
    const models = sanitizeModelLabels(provider, snapshot.models || []).filter((label) =>
      !liveOnlyModel(provider, label) || (live && snapshot.scanned === true && label === "GPT Ada"));
    const toggleStates = {};
    if (snapshot.toggleStates && typeof snapshot.toggleStates === "object") {
      Object.entries(snapshot.toggleStates).forEach(([label, on]) => {
        if (config.toggles.includes(label) && typeof on === "boolean") toggleStates[label] = on;
      });
    }
    const modelBadges = {};
    if (snapshot.modelBadges && typeof snapshot.modelBadges === "object") {
      Object.entries(snapshot.modelBadges).forEach(([label, badges]) => {
        const resolved = resolveModelAlias(provider, label);
        if (!models.includes(resolved)) return;
        const clean = unique(badges).filter((badge) => OPTION_BADGES.includes(badge));
        if (clean.length) modelBadges[resolved] = clean;
      });
    }
    const surfaceLabels = [...(config.surfaces || []), ...(config.detectedSurfaces || [])].map(optionLabel);
    const surfaces = unique(snapshot.surfaces || []).filter((label) => surfaceLabels.includes(label));
    const nativeControl = snapshot.nativeControl === true || snapshot.modelSelector === true;
    const modelsVerified = snapshot.modelsVerified === true;
    const modesVerified = snapshot.modesVerified === true;
    const effortsVerified = snapshot.effortsVerified === true;
    const togglesVerified = snapshot.togglesVerified === true;
    const surfacesVerified = snapshot.surfacesVerified === true;
    const primaryOptionsVerified = config.selectorKind === "mode"
      ? modesVerified
      : modelsVerified;
    return {
      ...snapshot,
      provider,
      schemaVersion: CAPABILITY_SCHEMA_VERSION,
      extensionVersion: extensionVersion || snapshot.extensionVersion || "",
      startupFingerprint: /^[a-f0-9]{64}$/.test(snapshot.startupFingerprint || "") ? snapshot.startupFingerprint : "",
      selectorKind: config.selectorKind || "model",
      selectorLabel: config.selectorLabel || config.selectorKind || "model",
      effortModel: liveOnlyModel(provider, snapshot.effortModel) && !models.includes(snapshot.effortModel) ? "" : snapshot.effortModel,
      models,
      modes,
      efforts,
      toggles,
      toggleStates,
      modelBadges,
      nativeControl,
      modelsVerified,
      modesVerified,
      effortsVerified,
      togglesVerified,
      surfacesVerified,
      primaryOptionsVerified,
      // Kept as a compatibility/readability alias for popup diagnostics. Unlike
      // v4 it now means the provider's primary selector category was verified.
      optionsVerified: primaryOptionsVerified,
      activeMode: modes.includes(snapshot.activeMode) ? snapshot.activeMode : "",
      surfaces,
      activeSurface: surfaces.includes(snapshot.activeSurface) ? snapshot.activeSurface : "",
      // A native control being present keeps the selector usable even when the
      // option list could not be verified (availability = "uncertain").
      modelSelector: nativeControl,
      effortSelector: Boolean(efforts.length || toggles.length || modes.length)
    };
  }

  root.ShikiProviderAdapters = Object.freeze({
    CAPABILITY_SCHEMA_VERSION,
    CATALOG_AUDITED_AT,
    OPTION_BADGES,
    PROVIDERS,
    providerForHost,
    normalizeOption,
    recognizeModels,
    recognizeModelDetails,
    nativeModelLabel,
    modelIdentityMatches,
    recognizeEfforts,
    recognizeModes,
    recognizeToggles,
    recognizeToggleStates,
    recognizeSurfaces,
    isCapabilitySubmenu,
    capabilityEvidenceForText,
    verificationForScan,
    resolveModelAlias,
    liveOnlyModel,
    modelForDisplay,
    chatGPTEffort,
    chatProPreset,
    chatGPTBadge,
    sanitizeModelLabels,
    groupModelChoices,
    sanitizeCapabilitySnapshot,
    inferPlan,
    availabilityFor,
    liveOptionStatus,
    freshnessFor,
    canonicalConversationId,
    modelOptionScore,
    mergeCapabilityOptions,
    unique
  });
})(typeof globalThis !== "undefined" ? globalThis : window);
