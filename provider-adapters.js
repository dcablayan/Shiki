(function (root) {
  "use strict";

  const CAPABILITY_SCHEMA_VERSION = 3;

  const PROVIDERS = {
    ChatGPT: {
      hosts: ["chatgpt.com", "chat.openai.com"],
      selectorKind: "model",
      selectorLabel: "model",
      tiers: ["Free", "Go", "Plus", "Pro"],
      defaultModel: { id: "gpt-5.5", label: "GPT-5.5" },
      models: [
        { label: "GPT-5.5", minTier: "Free", efforts: ["Instant", { label: "Medium", minTier: "Plus" }, { label: "High", minTier: "Plus" }, { label: "Extra High", minTier: "Pro" }, { label: "Pro Standard", minTier: "Pro" }, { label: "Pro Extended", minTier: "Pro" }], default: "Instant" }
      ],
      effortLabels: ["Instant", "Medium", "High", "Extra High", "Max", "Ultra", "Pro Standard", "Pro Extended"],
      toggles: [],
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
        { label: "Fable 5", minTier: "Pro", efforts: ["Low", "Medium", "High", "Extra High", "Max"], toggle: "Thinking", toggleDefault: true, default: "High" },
        { label: "Sonnet 5", minTier: "Free", efforts: ["Low", "Medium", "High", "Max"], toggle: "Extended", default: "Low" },
        { label: "Opus 4.8", minTier: "Pro", efforts: ["Low", "Medium", "High", "Extra High", "Max"], toggle: "Thinking", toggleDefault: true, default: "High" },
        { label: "Sonnet 4.6", minTier: "Free", efforts: ["Low", "Medium", "High", "Max"], toggle: "Thinking", default: "Low" },
        { label: "Haiku 4.5", minTier: "Pro", efforts: [], toggle: "Extended" },
        { label: "Opus 4.7", minTier: "Pro", efforts: ["Low", "Medium", "High", "Extra High", "Max"], toggle: "Thinking", toggleDefault: true, default: "Extra High" },
        { label: "Opus 4.6", minTier: "Pro", efforts: ["Low", "Medium", "High", "Max"], toggle: "Thinking", toggleDefault: true, default: "Medium" },
        { label: "Opus 3", minTier: "Pro", efforts: [] }
      ],
      effortLabels: ["Low", "Medium", "High", "Extra High", "Max"],
      toggles: ["Thinking", "Extended"],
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
      effortLabels: ["Standard", "Extended", "Deep Think"],
      toggles: [],
      planPatterns: [
        ["AI Ultra", /\b(?:google\s+)?ai\s+ultra\b/i],
        ["AI Pro", /\b(?:google\s+)?ai\s+pro\b/i],
        ["AI Plus", /\b(?:google\s+)?ai\s+plus\b/i]
      ]
    },
    Grok: {
      hosts: ["grok.com"],
      selectorKind: "model",
      selectorLabel: "model",
      tiers: ["Free", "SuperGrok Lite", "SuperGrok", "SuperGrok Heavy"],
      defaultModel: { id: "grok-4.5", label: "Grok 4.5" },
      models: [
        { label: "Grok 4.5", minTier: "Free", efforts: ["Fast", "Search", { label: "Expert", minTier: "SuperGrok" }, { label: "Multi-agent", minTier: "SuperGrok Heavy" }], default: "Fast" }
      ],
      effortLabels: ["Fast", "Search", "Expert", "Multi-agent"],
      toggles: [],
      planPatterns: [
        ["SuperGrok Heavy", /\bsupergrok\s+heavy\b/i],
        ["SuperGrok Lite", /\bsupergrok\s+lite\b/i],
        ["SuperGrok", /\bsupergrok\b/i]
      ]
    },
    DeepSeek: {
      hosts: ["chat.deepseek.com"],
      selectorKind: "model",
      selectorLabel: "model",
      tiers: ["Free"],
      defaultModel: { id: "deepseek-v4-flash", label: "DeepSeek V4 Flash" },
      models: [
        { label: "DeepSeek V4 Flash", minTier: "Free", efforts: [], toggle: "Thinking" },
        { label: "DeepSeek V4 Pro", minTier: "Free", efforts: [], toggle: "Thinking" }
      ],
      effortLabels: ["Instant", "Expert"],
      toggles: ["DeepThink", "Thinking"],
      planPatterns: []
    },
    Copilot: {
      hosts: ["copilot.microsoft.com"],
      selectorKind: "mode",
      selectorLabel: "conversation mode",
      tiers: ["Free", "Microsoft 365"],
      defaultModel: { id: "copilot-smart", label: "Copilot Smart" },
      models: [{ label: "Copilot Smart", minTier: "Free", efforts: ["Quick response", "Smart", "Think Deeper", "Study and learn", "Search"], default: "Smart" }],
      effortLabels: ["Quick response", "Smart", "Think Deeper", "Study and learn", "Search"],
      toggles: [],
      planPatterns: [["Microsoft 365", /\bmicrosoft\s+365\b/i]]
    },
    Perplexity: {
      hosts: ["www.perplexity.ai"],
      selectorKind: "model",
      selectorLabel: "model",
      tiers: ["Free", "Pro", "Max"],
      defaultModel: { id: "best", label: "Best" },
      models: [
        { label: "Best", minTier: "Free", efforts: ["Best", "Pro Search", "Reasoning", "Research"], default: "Best" },
        { label: "Sonar", minTier: "Pro", efforts: ["Pro Search", "Reasoning"], default: "Pro Search" },
        { label: "GPT-5.2", minTier: "Pro", efforts: ["Pro Search", "Reasoning"], default: "Pro Search" },
        { label: "Claude Sonnet 4.6", minTier: "Pro", efforts: ["Pro Search", "Reasoning"], default: "Pro Search" },
        { label: "Gemini 3.1 Pro", minTier: "Pro", efforts: ["Pro Search", "Reasoning"], default: "Pro Search" },
        { label: "Grok 4", minTier: "Pro", efforts: ["Pro Search", "Reasoning"], default: "Pro Search" }
      ],
      effortLabels: ["Best", "Pro Search", "Reasoning", "Research"],
      toggles: [],
      planPatterns: [["Max", /\bperplexity\s+max\b|\bmax\s+plan\b/i], ["Pro", /\bperplexity\s+pro\b|\bpro\s+plan\b/i]]
    },
    "Meta AI": {
      hosts: ["www.meta.ai", "meta.ai"],
      selectorKind: "model",
      selectorLabel: "model",
      tiers: ["Free"],
      defaultModel: { id: "muse-spark", label: "Muse Spark" },
      models: [{ label: "Muse Spark", minTier: "Free", efforts: ["Instant", "Thinking"], default: "Instant" }],
      effortLabels: ["Instant", "Thinking"],
      toggles: [],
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
      effortLabels: [],
      toggles: [],
      planPatterns: [["c.ai+", /\bc\.ai\+|character\.ai\+/i]]
    },
    Poe: {
      hosts: ["poe.com"],
      selectorKind: "bot",
      selectorLabel: "bot",
      tiers: ["Free", "Subscriber"],
      defaultModel: { id: "assistant", label: "Assistant" },
      models: [{ label: "Assistant", minTier: "Free", efforts: [] }],
      effortLabels: [],
      toggles: [],
      planPatterns: [["Subscriber", /\bsubscriber|subscription\b/i]]
    },
    Pi: {
      hosts: ["pi.ai", "hey.pi.ai"],
      selectorKind: "assistant",
      selectorLabel: "assistant",
      tiers: ["Free"],
      defaultModel: { id: "pi", label: "Pi" },
      models: [{ label: "Pi", minTier: "Free", efforts: [] }],
      effortLabels: [],
      toggles: [],
      planPatterns: []
    },
    Vibe: {
      hosts: ["chat.mistral.ai"],
      selectorKind: "mode",
      selectorLabel: "Vibe mode",
      tiers: ["Free", "Pro", "Team", "Enterprise"],
      defaultModel: { id: "vibe-chat", label: "Vibe Chat" },
      models: [{ label: "Vibe Chat", minTier: "Free", efforts: ["Vibe Work", "Vibe Code", "Vibe Chat", "Research"], default: "Vibe Chat" }],
      effortLabels: ["Vibe Work", "Vibe Code", "Vibe Chat", "Research"],
      toggles: [],
      planPatterns: [["Enterprise", /\benterprise\b/i], ["Team", /\bteam\s+plan\b/i], ["Pro", /\bpro\s+plan\b/i]]
    },
    Qwen: {
      hosts: ["chat.qwen.ai"],
      selectorKind: "model",
      selectorLabel: "model",
      tiers: ["Free"],
      defaultModel: { id: "qwen3.6", label: "Qwen3.6" },
      models: [
        { label: "Qwen3.6", minTier: "Free", efforts: ["Normal", "Thinking"], default: "Normal" },
        { label: "Qwen3.6 Max Preview", minTier: "Free", efforts: ["Normal", "Thinking", "Heavy"], default: "Thinking" },
        { label: "Qwen3.6 Plus", minTier: "Free", efforts: ["Normal", "Thinking"], default: "Normal" },
        { label: "Qwen3.6 Flash", minTier: "Free", efforts: ["Normal", "Thinking"], default: "Normal" },
        { label: "Qwen3.6-35B-A3B", minTier: "Free", efforts: ["Normal", "Thinking"], default: "Normal" },
        { label: "Qwen3.6-27B", minTier: "Free", efforts: ["Normal", "Thinking"], default: "Normal" },
        { label: "Qwen3-Max Thinking", minTier: "Free", efforts: ["Thinking", "Heavy"], default: "Thinking" }
      ],
      effortLabels: ["Normal", "Thinking", "Heavy", "Deep Research"],
      toggles: [],
      planPatterns: []
    },
    Kimi: {
      hosts: ["www.kimi.com"],
      selectorKind: "model",
      selectorLabel: "model",
      tiers: ["Adagio", "Moderato", "Allegretto", "Allegro", "Vivace"],
      defaultModel: { id: "kimi-k2.6", label: "Kimi K2.6" },
      models: [{ label: "Kimi K2.6", minTier: "Adagio", efforts: ["Instant", "Thinking", "Agent", "Agent Swarm"], default: "Instant" }],
      effortLabels: ["Instant", "Thinking", "Agent", "Agent Swarm"],
      toggles: ["Web search"],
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
      effortLabels: [],
      toggles: [],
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

  function sanitizeModelLabels(provider, values) {
    const normalized = unique((values || []).map(normalizeOption));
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

  function recognizeModels(provider, values) {
    const joined = (values || []).map(normalizeOption).join("\n");
    const found = [];
    let matches = [];
    if (provider === "ChatGPT") {
      matches = joined.match(/\b(?:GPT[-\s]?[0-9]+(?:\.[0-9]+)*(?:\s+(?:Sol|Terra|Luna))?|o[0-9]+(?:[-\s][a-z0-9]+)?)\b/gi) || [];
      matches = matches.map((value) => /^gpt/i.test(value)
        ? `GPT-${value.replace(/^gpt[-\s]?/i, "").replace(/\b(sol|terra|luna)\b/i, (word) => word[0].toUpperCase() + word.slice(1).toLowerCase())}`
        : value.toLowerCase());
    } else if (provider === "Claude") {
      matches = joined.match(/\b(?:Claude\s+)?(?:Fable|Opus|Sonnet|Haiku)\s+[0-9]+(?:\.[0-9]+)*\b/gi) || [];
      matches = matches.map((value) => value.replace(/^Claude\s+/i, "").replace(/^(fable|opus|sonnet|haiku)/i, (word) => word[0].toUpperCase() + word.slice(1).toLowerCase()));
    } else if (provider === "Gemini") {
      matches = joined.match(/\b(?:Gemini\s+)?[0-9]+(?:\.[0-9]+)*\s+(?:Flash(?:[-\s]Lite)?|Pro)\b/gi) || [];
      matches = matches.map((value) => /^gemini/i.test(value) ? value : `Gemini ${value}`);
    } else if (provider === "Grok") {
      matches = joined.match(/\bGrok\s+[0-9]+(?:\.[0-9]+)*\b/gi) || [];
      matches = matches.map((value) => value.replace(/^grok/i, "Grok"));
    } else if (provider === "DeepSeek") {
      matches = joined.match(/\bDeepSeek[-\s]?V?[0-9]+(?:\.[0-9]+)*(?:[-\s](?:Pro|Flash))?\b/gi) || [];
      matches = matches.map((value) => value
        .replace(/^deepseek[-\s]?/i, "DeepSeek ")
        .replace(/\bv(?=\d)/i, "V")
        .replace(/[-\s]+(pro|flash)$/i, (_match, mode) => ` ${mode[0].toUpperCase()}${mode.slice(1).toLowerCase()}`));
    } else if (provider === "Perplexity" || provider === "Poe") {
      matches = joined.match(/\b(?:Sonar|GPT[-\s]?[0-9]+(?:\.[0-9]+)*(?:\s+(?:Thinking|Pro))?|Claude\s+(?:Opus|Sonnet|Haiku)\s+[0-9]+(?:\.[0-9]+)*|Gemini\s+[0-9]+(?:\.[0-9]+)*\s+Pro|Grok\s+[0-9]+(?:\.[0-9]+)*|DeepSeek[-\s]?V?[0-9]+(?:\.[0-9]+)*(?:[-\s](?:Pro|Flash))?|Qwen[0-9.]+(?:[-\s][\w]+)*|Kimi\s+K?[0-9.]+)\b/gi) || [];
    } else if (provider === "Meta AI") {
      matches = joined.match(/\bMuse\s+Spark\b/gi) || [];
      matches = matches.map(() => "Muse Spark");
    } else if (provider === "Character.AI") {
      const styles = ["Dynamic", "PipSqueak", "Prime", "Braniac", "Brainiac", "Flash", "Goro", "Pawly"];
      matches = styles.filter((style) => new RegExp(`\\b${style}\\b`, "i").test(joined));
      matches = matches.map((value) => value === "Brainiac" ? "Braniac" : value);
    } else if (provider === "Qwen") {
      matches = joined.match(/\bQwen[0-9.]+(?:[-\s](?:Max|Plus|Flash|Thinking|Preview|[0-9]+B|A[0-9]+B))*\b/gi) || [];
      matches = matches.map((value) => value.replace(/^qwen/i, "Qwen"));
    } else if (provider === "Kimi") {
      matches = joined.match(/\b(?:Kimi\s+)?K[0-9]+(?:\.[0-9]+)*(?:[-\s](?:Instant|Thinking|Agent|Code))*\b/gi) || [];
      matches = matches.map((value) => {
        const branded = /^kimi/i.test(value) ? value.replace(/^kimi/i, "Kimi") : `Kimi ${value}`;
        return branded.replace(/[-\s]+(?:Instant|Thinking|Agent|Code)$/i, "");
      });
    }
    found.push(...matches.map(normalizeOption));
    return sanitizeModelLabels(provider, found);
  }

  function recognizeEfforts(provider, values) {
    const config = PROVIDERS[provider] || PROVIDERS.AI;
    const texts = (values || []).map(normalizeOption);
    const aliasesFor = (label) => {
      const normalized = label.toLowerCase().replace(/[^a-z0-9]+/g, "");
      return normalized === "extrahigh" ? ["extrahigh", "xhigh", "extra"]
        : normalized === "prostandard" ? ["prostandard", "prostandardreasoning"]
          : normalized === "proextended" ? ["proextended", "proextendedreasoning"]
            : [normalized];
    };
    const found = new Set();
    texts.forEach((text) => {
      const compact = text.toLowerCase().replace(/[^a-z0-9]+/g, "");
      const matches = config.effortLabels.flatMap((label) => aliasesFor(label)
        // Menu rows normally start with the level, while collapsed provider
        // controls commonly end with it (for example "Model: Opus 4.8 Low").
        .filter((alias) => compact === alias || compact.startsWith(alias) || compact.endsWith(alias))
        .map((alias) => ({ label, length: alias.length })));
      // Prefer the most specific option when one label prefixes another. For
      // example, an "Agent Swarm" row must not also unlock plain "Agent".
      matches.sort((a, b) => b.length - a.length);
      if (matches[0]) found.add(matches[0].label);
    });
    return config.effortLabels.filter((label) => found.has(label));
  }

  function recognizeToggles(provider, values) {
    const config = PROVIDERS[provider] || PROVIDERS.AI;
    const texts = (values || []).map((value) => normalizeOption(value).toLowerCase());
    return config.toggles.filter((label) => texts.some((text) => text === label.toLowerCase() || text.startsWith(`${label.toLowerCase()} `)));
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
    const compact = normalizeOption(value).toLowerCase().replace(/[^a-z0-9.]/g, "");
    if (!compact) return [];
    const withoutState = compact.replace(/^(?:selected|currentmodel)/, "");
    const withoutBrand = withoutState.replace(/^(?:chatgpt|claude|gemini)/, "");
    return unique([compact, withoutState, withoutBrand]);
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
    if (provider === "ChatGPT") {
      if (efforts.has("pro standard") || efforts.has("pro extended") || efforts.has("extra high")) {
        return { label: "Pro", confidence: "high", source: "capabilities" };
      }
      if (capabilities?.modelSelector && (efforts.has("medium") || efforts.has("high"))) {
        return { label: "Plus or workspace", confidence: "medium", source: "capabilities" };
      }
      if (!capabilities?.modelSelector) return { label: "Free", confidence: "medium", source: "capabilities" };
      return { label: "Paid or workspace", confidence: "low", source: "capabilities" };
    }
    if (provider === "Claude") {
      if (!capabilities?.modelSelector) return { label: "Free", confidence: "medium", source: "capabilities" };
      return { label: "Pro or Max", confidence: "medium", source: "capabilities" };
    }
    if (provider === "Gemini") {
      if (efforts.has("deep think")) return { label: "AI Ultra", confidence: "high", source: "capabilities" };
      // Flash-Lite, Flash, and Pro are now visible across consumer tiers. Their
      // presence no longer distinguishes Free, AI Plus, or AI Pro.
      return { label: "Plan not exposed", confidence: "low", source: "capabilities" };
    }
    if (provider === "Grok") {
      if (efforts.has("multi-agent") || efforts.has("expert")) {
        return { label: "SuperGrok or higher", confidence: "medium", source: "capabilities" };
      }
      return { label: "Free or paid", confidence: "low", source: "capabilities" };
    }
    if (provider === "DeepSeek") return { label: "Free", confidence: "medium", source: "capabilities" };
    if (["Meta AI", "Pi", "Qwen"].includes(provider)) return { label: "Free", confidence: "medium", source: "capabilities" };
    if (provider === "Kimi") return { label: "Plan not exposed", confidence: "low", source: "capabilities" };
    if (provider === "Character.AI") return { label: explicit || "Free or c.ai+", confidence: explicit ? "high" : "low", source: explicit ? "page" : "capabilities" };
    if (provider === "Poe") return { label: explicit || "Free or subscriber", confidence: explicit ? "high" : "low", source: explicit ? "page" : "capabilities" };
    if (provider === "Copilot") return { label: explicit || "Free or Microsoft 365", confidence: explicit ? "high" : "low", source: explicit ? "page" : "capabilities" };
    if (provider === "Perplexity") {
      const advanced = (capabilities?.models || []).some((model) => !/^Best$/i.test(normalizeOption(model)));
      if (advanced) return { label: "Pro or Max", confidence: "medium", source: "capabilities" };
      return { label: "Free or paid", confidence: "low", source: "capabilities" };
    }
    if (provider === "Vibe") return { label: explicit || "Plan not exposed", confidence: explicit ? "high" : "low", source: explicit ? "page" : "capabilities" };
    return { label: "Unknown", confidence: "low", source: "capabilities" };
  }

  function sanitizeCapabilitySnapshot(provider, snapshot, extensionVersion = "") {
    if (!snapshot || typeof snapshot !== "object") return null;
    if (snapshot.schemaVersion !== CAPABILITY_SCHEMA_VERSION) return null;
    if (extensionVersion && snapshot.extensionVersion !== extensionVersion) return null;

    const config = PROVIDERS[provider] || PROVIDERS.AI;
    const efforts = unique(snapshot.efforts || []).filter((label) => config.effortLabels.includes(label));
    const toggles = unique(snapshot.toggles || []).filter((label) => config.toggles.includes(label));
    const models = sanitizeModelLabels(provider, snapshot.models || []);
    return {
      ...snapshot,
      provider,
      schemaVersion: CAPABILITY_SCHEMA_VERSION,
      extensionVersion: extensionVersion || snapshot.extensionVersion || "",
      selectorKind: config.selectorKind || "model",
      selectorLabel: config.selectorLabel || config.selectorKind || "model",
      models,
      efforts,
      toggles,
      modelSelector: Boolean(snapshot.modelSelector && (models.length > 1 || efforts.length || toggles.length)),
      effortSelector: Boolean(snapshot.effortSelector && (efforts.length || toggles.length))
    };
  }

  root.ShikiProviderAdapters = Object.freeze({
    CAPABILITY_SCHEMA_VERSION,
    PROVIDERS,
    providerForHost,
    normalizeOption,
    recognizeModels,
    recognizeEfforts,
    recognizeToggles,
    sanitizeModelLabels,
    sanitizeCapabilitySnapshot,
    inferPlan,
    modelOptionScore,
    unique
  });
})(typeof globalThis !== "undefined" ? globalThis : window);
