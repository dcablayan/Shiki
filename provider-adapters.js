(function (root) {
  "use strict";

  // v5 made each option category carry its own verification state. v6 added
  // custom role-less popup support; v7 rejects scans contaminated by unrelated
  // persistent dialogs or pre-opened menus.
  const CAPABILITY_SCHEMA_VERSION = 7;

  // Menu rows can decorate a model name with a plan/rollout badge. Those badges
  // are metadata about availability, never part of the model identity.
  const OPTION_BADGES = ["New", "Max", "Beta", "Preview", "Early access"];

  const PROVIDERS = {
    ChatGPT: {
      hosts: ["chatgpt.com", "chat.openai.com"],
      selectorKind: "model",
      selectorLabel: "model",
      tiers: ["Free", "Go", "Plus", "Pro"],
      defaultModel: { id: "gpt-5.6-sol", label: "GPT-5.6 Sol" },
      // Reasoning ladder live-verified on a Pro account 2026-07-18:
      // Instant / Medium / High / Extra High / Pro (the old "Pro Standard" and
      // "Pro Extended" labels are retired and alias onto "Pro"). The "Instant
      // 5.5" row in the pill is the Instant reasoning value (badged with the
      // model it runs), NOT a pickable model — the model submenu lists
      // GPT-5.6 Sol / GPT-5.5 / legacy entries.
      models: [
        { label: "GPT-5.6 Sol", minTier: "Free", efforts: ["Instant", { label: "Medium", minTier: "Plus" }, { label: "High", minTier: "Plus" }, { label: "Extra High", minTier: "Pro" }, { label: "Pro", minTier: "Pro" }], default: "Instant" },
        { label: "GPT-5.5", minTier: "Free", efforts: ["Instant"], default: "Instant" },
        { label: "GPT-5.4", minTier: "Pro", efforts: ["Instant"], default: "Instant" },
        { label: "GPT-5.3", minTier: "Pro", efforts: ["Instant"], default: "Instant" },
        { label: "o3", minTier: "Pro", efforts: ["Instant"], default: "Instant" }
      ],
      modes: [],
      effortLabels: ["Instant", "Medium", "High", "Extra High", "Pro"],
      toggles: [],
      surfaces: ["Chat", "Work"],
      tools: [],
      // Note: "GPT-5.5" is still a distinct pickable model in the live menu, so
      // it must NOT alias onto the "Instant 5.5" control value.
      aliases: {},
      planPatterns: [
        ["Pro", /\b(?:chatgpt\s+)?pro\b/i],
        ["Plus", /\b(?:chatgpt\s+)?plus\b/i],
        ["Go", /\b(?:chatgpt\s+)?go\b/i],
        ["Free", /\b(?:chatgpt\s+)?free\b/i]
      ]
    },
    Claude: {
      hosts: ["claude.ai"],
      selectorKind: "model",
      selectorLabel: "model",
      tiers: ["Free", "Pro", "Max"],
      defaultModel: { id: "sonnet-5", label: "Sonnet 5" },
      models: [
        { label: "Fable 5", minTier: "Pro", efforts: ["Low", "Medium", "High", "Extra High", "Max"], toggle: "Extended", toggleDefault: true },
        { label: "Opus 4.8", minTier: "Pro", efforts: ["Low", "Medium", "High", "Extra High", "Max"], toggle: "Extended", toggleDefault: true },
        { label: "Sonnet 5", minTier: "Free", efforts: ["Low", "Medium", "High", "Extra High", "Max"], toggle: "Extended" },
        { label: "Haiku 4.5", minTier: "Pro", efforts: ["Low", "Medium", "High", "Extra High", "Max"], toggle: "Extended" },
        { label: "Opus 4.7", minTier: "Pro", efforts: ["Low", "Medium", "High", "Extra High", "Max"], toggle: "Extended" },
        { label: "Opus 4.6", minTier: "Pro", efforts: ["Low", "Medium", "High", "Extra High", "Max"], toggle: "Extended" },
        { label: "Opus 3", minTier: "Pro", efforts: ["Low", "Medium", "High", "Extra High", "Max"], toggle: "Extended" },
        { label: "Sonnet 4.6", minTier: "Pro", efforts: ["Low", "Medium", "High", "Extra High", "Max"], toggle: "Extended" }
      ],
      modes: [],
      effortLabels: ["Low", "Medium", "High", "Extra High", "Max"],
      toggles: ["Extended"],
      surfaces: ["Chat", "Cowork"],
      tools: [],
      aliases: {},
      planPatterns: [
        ["Max", /\bclaude\s+max\b|\bmax\s+plan\b/i],
        ["Pro", /\bclaude\s+pro\b|\bpro\s+plan\b/i]
      ]
    },
    Gemini: {
      hosts: ["gemini.google.com"],
      selectorKind: "model",
      selectorLabel: "model",
      tiers: ["Free", "AI Plus", "AI Pro", "AI Ultra"],
      defaultModel: { id: "gemini-3.1-flash-lite", label: "Gemini 3.1 Flash-Lite" },
      models: [
        { label: "Gemini 3.1 Flash-Lite", minTier: "Free", efforts: ["Standard", "Extended"], default: "Standard" },
        { label: "Gemini 3.5 Flash", minTier: "Free", efforts: ["Standard", "Extended"], default: "Standard" },
        { label: "Gemini 3.1 Pro", minTier: "Free", efforts: ["Standard", "Extended", { label: "Deep Think", minTier: "AI Ultra" }], default: "Standard" }
      ],
      modes: [],
      effortLabels: ["Standard", "Extended", "Deep Think"],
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
      defaultMode: "Smart",
      models: [{ label: "Copilot", minTier: "Free", efforts: [] }],
      modes: ["Quick response", "Smart", "Think Deeper", "Study and learn", "Search"],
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
        { label: "Sonar 2", minTier: "Pro", efforts: [] },
        { label: "GPT-5.6 Terra", minTier: "Pro", efforts: [] },
        { label: "GPT-5.6 Sol", minTier: "Pro", efforts: [] },
        { label: "Gemini 3.1 Pro", minTier: "Pro", efforts: [] },
        { label: "Claude Sonnet 5", minTier: "Pro", efforts: [] },
        { label: "Claude Opus 4.8", minTier: "Pro", efforts: [] },
        { label: "GLM 5.2", minTier: "Pro", efforts: [] },
        { label: "Kimi K2.6", minTier: "Pro", efforts: [] },
        { label: "Grok 4.5", minTier: "Pro", efforts: [] },
        { label: "Nemotron 3 Ultra", minTier: "Pro", efforts: [] }
      ],
      // Separate composer menu, live-verified 2026-07-18. These are search
      // workflows, not model names and not the top-level Computer surface.
      modes: ["Search", "Deep Research", "Model council", "Learn step by step"],
      effortLabels: [],
      toggles: [],
      surfaces: [],
      tools: [],
      aliases: {
        "Sonar": "Sonar 2",
        "GPT-5.2": "GPT-5.6 Sol",
        "Claude Sonnet 4.6": "Claude Sonnet 5",
        "Grok 4": "Grok 4.5"
      },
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
      tiers: ["Free", "c.ai+"],
      defaultModel: { id: "character", label: "Character" },
      models: [
        { label: "Character", minTier: "Free", efforts: [] },
        { label: "Dynamic", minTier: "Free", efforts: [] },
        { label: "PipSqueak", minTier: "Free", efforts: [] },
        { label: "Prime", minTier: "c.ai+", efforts: [] },
        { label: "Braniac", minTier: "c.ai+", efforts: [] },
        { label: "Flash", minTier: "c.ai+", efforts: [] },
        { label: "Goro", minTier: "c.ai+", efforts: [] },
        { label: "Pawly", minTier: "c.ai+", efforts: [] }
      ],
      modes: [],
      effortLabels: [],
      toggles: [],
      surfaces: [],
      tools: [],
      aliases: { "Brainiac": "Braniac" },
      planPatterns: [["c.ai+", /\bc\.ai\+|character\.ai\+/i]]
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
      // Chat / Work / Code are product surfaces, not chat modes, and "Vibe Chat"
      // is not a model name. The chat-mode picker holds Fast / Think / Research.
      selectorKind: "mode",
      selectorLabel: "chat mode",
      tiers: ["Free", "Pro", "Team", "Enterprise"],
      defaultModel: { id: "vibe", label: "Vibe" },
      defaultMode: "Fast",
      models: [{ label: "Vibe", minTier: "Free", efforts: [] }],
      modes: ["Fast", "Think", "Research"],
      effortLabels: [],
      toggles: [],
      surfaces: ["Chat", "Work", "Code"],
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
      tiers: ["Adagio", "Moderato", "Allegretto", "Allegro", "Vivace"],
      defaultModel: { id: "kimi-k2.6", label: "K2.6" },
      catalogMatch: true,
      // Thinking-effort ladder live-verified 2026-07-18: Standard / High / Max.
      models: [
        { label: "K3", minTier: "Adagio", efforts: ["Standard", "High", "Max"], default: "Standard" },
        { label: "K3 Swarm", minTier: "Adagio", efforts: ["Standard", "High", "Max"], default: "Standard" },
        { label: "K2.6", minTier: "Adagio", efforts: ["Standard", "High", "Max"], default: "Standard" }
      ],
      modes: [],
      effortLabels: ["Standard", "High", "Max"],
      // Kimi's current composer has no Web search switch; browsing is handled
      // through tools/agent surfaces instead of an on/off composer toggle.
      toggles: [],
      surfaces: ["Chat", "Kimi Work", "Kimi Code", "Kimi Claw"],
      tools: ["Slides", "Deep Research", "Websites", "Docs", "Sheets", "Swarm"],
      aliases: { "Kimi K3": "K3", "Kimi K3 Swarm": "K3 Swarm", "Kimi K2.6": "K2.6" },
      planPatterns: [
        ["Vivace", /\bvivace\b/i],
        ["Allegro", /\ballegro\b/i],
        ["Allegretto", /\ballegretto\b/i],
        ["Moderato", /\bmoderato\b/i],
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
    const config = PROVIDERS[provider] || PROVIDERS.AI;
    const aliases = config.aliases || {};
    const target = compact(label);
    for (const [from, to] of Object.entries(aliases)) {
      if (compact(from) === target) return to;
    }
    return normalizeOption(label);
  }

  function sanitizeModelLabels(provider, values) {
    const normalized = unique((values || []).map((value) => resolveModelAlias(provider, value)));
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
      if (/^Opus\s+4(?:\.1)?$/i.test(label)) return false;
      if (/^(?:Sonnet|Haiku)\s+4$/i.test(label)) return false;
      return true;
    });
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

  // Catalog-backed providers still receive new rollout rows before Shiki's
  // fallback catalog is updated. Recognize conservative, model-shaped labels
  // from otherwise-unmatched rows so the live page can extend the catalog.
  function uncataloguedModelFor(provider, row) {
    let match = null;
    if (provider === "Qwen") {
      match = normalizeOption(row).match(/\bQwen[0-9]+(?:\.[0-9]+)*(?:[-\s](?:Max|Plus|Flash|Omni|Coder|VL|Preview|[0-9]+B|A[0-9]+B|[0-9]{4}))*/i);
    } else if (provider === "Kimi") {
      match = normalizeOption(row).match(/\b(?:Kimi\s+)?K[0-9]+(?:\.[0-9]+)*(?:\s+Swarm)?(?![0-9.])/i);
    } else if (provider === "Perplexity") {
      match = normalizeOption(row).match(/\b(?:Sonar(?:\s+[0-9]+(?:\.[0-9]+)?)?|GPT[-\s]?[0-9]+(?:\.[0-9]+)*(?:\s+(?:Sol|Terra|Luna))?|Claude\s+(?:Fable|Opus|Sonnet|Haiku)\s+[0-9]+(?:\.[0-9]+)*|Gemini\s+[0-9]+(?:\.[0-9]+)*\s+(?:Pro|Flash(?:[-\s]Lite)?)|Grok\s+[0-9]+(?:\.[0-9]+)*|DeepSeek[-\s]?V?[0-9]+(?:\.[0-9]+)*|Qwen[0-9.]+(?:[-\s][A-Za-z0-9]+)*|Kimi\s+K?[0-9.]+|GLM\s+[0-9.]+|Nemotron\s+[0-9]+(?:\s+[A-Za-z0-9]+)?)\b/i);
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
        if (!best || candidateCompact.length > compact(best).length) best = candidate;
      });
      const label = best
        ? resolveModelAlias(provider, best)
        : uncataloguedModelFor(provider, row);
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

  function recognizeModels(provider, values) {
    if ((PROVIDERS[provider] || {}).catalogMatch) {
      return recognizeCatalogModels(provider, values).map((entry) => entry.label);
    }
    const joined = (values || []).map(normalizeOption).join("\n");
    const found = [];
    let matches = [];
    // NOTE: menu-row textContent concatenates spans without whitespace
    // ("Opus 4.8For complex tasks"), so version numbers end with a (?![0-9.])
    // lookahead instead of \b, and suffix words allow a following capital.
    if (provider === "ChatGPT") {
      // o-series suffixes are a fixed vocabulary; matching any following word
      // swallowed row descriptions ("o3 intelligence…") into bogus model labels.
      matches = joined.match(/\b(?:GPT[-\s]?[0-9]+(?:\.[0-9]+)*(?:\s+(?:Sol|Terra|Luna))?|o[0-9]+(?:[-\s](?:mini|high|pro|preview))?(?![0-9.])\b)/gi) || [];
      matches = matches.map((value) => /^gpt/i.test(value)
        ? `GPT-${value.replace(/^gpt[-\s]?/i, "").replace(/\b(sol|terra|luna)\b/i, (word) => word[0].toUpperCase() + word.slice(1).toLowerCase())}`
        : value.toLowerCase());
    } else if (provider === "Claude") {
      matches = joined.match(/\b(?:Claude\s+)?(?:Fable|Opus|Sonnet|Haiku)\s+[0-9]+(?:\.[0-9]+)*(?![0-9.])/gi) || [];
      matches = matches.map((value) => value.replace(/^Claude\s+/i, "").replace(/^(fable|opus|sonnet|haiku)/i, (word) => word[0].toUpperCase() + word.slice(1).toLowerCase()));
    } else if (provider === "Gemini") {
      // Case-sensitive: the (?![a-z]) boundary must allow a following capital
      // ("3.1 ProAdvanced math…") while rejecting mid-word hits ("Promax").
      matches = joined.match(/\b(?:Gemini\s+)?[0-9]+(?:\.[0-9]+)*\s+(?:Flash[-\s]Lite|Flash|Pro)(?![a-z])/g) || [];
      matches = matches.map((value) => /^gemini/i.test(value) ? value : `Gemini ${value}`);
    } else if (provider === "Grok") {
      matches = joined.match(/\bGrok\s+[0-9]+(?:\.[0-9]+)*(?![0-9.])/gi) || [];
      matches = matches.map((value) => value.replace(/^grok/i, "Grok"));
    } else if (provider === "DeepSeek") {
      matches = joined.match(/\bDeepSeek[-\s]?V?[0-9]+(?:\.[0-9]+)*(?![0-9.])/gi) || [];
      matches = matches.map((value) => value
        .replace(/^deepseek[-\s]?/i, "DeepSeek ")
        .replace(/\bv(?=\d)/i, "V"));
    } else if (provider === "Poe") {
      matches = joined.match(/\b(?:Sonar(?:\s+[0-9]+)?|GPT[-\s]?[0-9]+(?:\.[0-9]+)*(?:\s+(?:Sol|Terra|Luna|Thinking|Pro))?|Claude\s+(?:Opus|Sonnet|Haiku)\s+[0-9]+(?:\.[0-9]+)*|Gemini\s+[0-9]+(?:\.[0-9]+)*\s+Pro|Grok\s+[0-9]+(?:\.[0-9]+)*|DeepSeek[-\s]?V?[0-9]+(?:\.[0-9]+)*|Qwen[0-9.]+(?:[-\s][\w]+)*|Kimi\s+K?[0-9.]+|GLM\s+[0-9.]+|Nemotron\s+[0-9]+(?:\s+\w+)?)\b/gi) || [];
    } else if (provider === "Meta AI") {
      matches = joined.match(/\bMuse\s+Spark\b/gi) || [];
      matches = matches.map(() => "Muse Spark");
    } else if (provider === "Character.AI") {
      const styles = ["Dynamic", "PipSqueak", "Prime", "Braniac", "Brainiac", "Flash", "Goro", "Pawly"];
      matches = styles.filter((style) => new RegExp(`\\b${style}\\b`, "i").test(joined));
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
      const c = String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
      if (c.startsWith("extrahigh") || c.startsWith("xhigh") || c === "extra") return "Extra High";
      // Retired ChatGPT labels alias onto the current single "Pro" level.
      if (c.startsWith("prostandard") || c.startsWith("proextended")) return "Pro";
      return value;
    });
    return recognizeLabelled(config.effortLabels, aliased);
  }

  function recognizeModes(provider, values) {
    const config = PROVIDERS[provider] || PROVIDERS.AI;
    return recognizeLabelled(config.modes || [], values);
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
    const labels = (config.surfaces || []).map(optionLabel);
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
      return navigationRow || (hasSubmenu
        && /gpt[-\s]?\d|fable|opus|sonnet|haiku|gemini|grok|deepseek|sonar|qwen|kimi|muse\s+spark|vibe|chat styles?|pipsqueak|dynamic|\bo\d\b|models?|bots?/i.test(value));
    }
    return /^(?:effort|thinking\s+(?:level|effort)|reasoning)\b/i.test(value);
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
    return unique([value2, withoutState, withoutBrand]);
  }

  function modelOptionScore(label, optionText) {
    if (/^(?:Opus\s+4(?:\.1)?|Sonnet\s+4|Haiku\s+4)$/i.test(normalizeOption(label))) return 0;
    const targets = modelOptionAliases(label);
    const options = modelOptionAliases(optionText);
    let best = 0;
    const hasVersionExtension = (option, target, index) => {
      const suffix = option.slice(index + target.length);
      return /\d$/.test(target) && /^\.\d/.test(suffix);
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
      if (efforts.has("pro") || efforts.has("extra high")) {
        return { label: "Pro", confidence: "high", source: "capabilities" };
      }
      if (capabilities?.modelSelector && (efforts.has("medium") || efforts.has("high"))) {
        return { label: "Plus or workspace", confidence: "medium", source: "capabilities" };
      }
      if (capabilities?.scanned && capabilities?.nativeControl === false) {
        return { label: "Free", confidence: "medium", source: "capabilities" };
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
      // Flash-Lite, Flash, and Pro are visible across consumer tiers, so their
      // presence no longer distinguishes Free, AI Plus, or AI Pro.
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
    const verifiedKey = `${axis}Verified`;
    if (snapshot?.[verifiedKey] === true) return "confirmed";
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

  function sanitizeCapabilitySnapshot(provider, snapshot, extensionVersion = "") {
    if (!snapshot || typeof snapshot !== "object") return null;
    if (snapshot.schemaVersion !== CAPABILITY_SCHEMA_VERSION) return null;
    if (extensionVersion && snapshot.extensionVersion !== extensionVersion) return null;
    if (snapshot.provider && snapshot.provider !== provider) return null;

    const config = PROVIDERS[provider] || PROVIDERS.AI;
    const efforts = unique(snapshot.efforts || []).filter((label) => config.effortLabels.includes(label));
    const modeLabels = (config.modes || []).map(optionLabel);
    const modes = unique(snapshot.modes || []).filter((label) => modeLabels.includes(label));
    const toggles = unique(snapshot.toggles || []).filter((label) => config.toggles.includes(label));
    const models = sanitizeModelLabels(provider, snapshot.models || []);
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
    const surfaceLabels = (config.surfaces || []).map(optionLabel);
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
      selectorKind: config.selectorKind || "model",
      selectorLabel: config.selectorLabel || config.selectorKind || "model",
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
    OPTION_BADGES,
    PROVIDERS,
    providerForHost,
    normalizeOption,
    recognizeModels,
    recognizeModelDetails,
    recognizeEfforts,
    recognizeModes,
    recognizeToggles,
    recognizeToggleStates,
    recognizeSurfaces,
    isCapabilitySubmenu,
    capabilityEvidenceForText,
    verificationForScan,
    resolveModelAlias,
    sanitizeModelLabels,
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
