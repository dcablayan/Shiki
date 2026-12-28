# Shiki model audit · December 28, 2026

## Comparison and scope

The last push to [main, v1.7.1 on July 19](https://github.com/dcablayan/Shiki/commit/5c66838b802d32bf9912f65fd949c2f09c2c2fb9) is the baseline. The local v2.5.0 candidate already included the [October 16 refresh](model-audit-2026-10-16.md). This update preserves that work where the evidence still applies. It covers all 14 chat providers in [the shared catalog](../provider-adapters.js). Dates below refer to provider notices or observations. An undated help page establishes what the provider currently documents.

In Auto mode, Shiki uses the current site controls. If a scan is incomplete, extra choices from the catalog carry an **Unverified** label. With no native selector, Shiki keeps the active identity. A manual plan sets a fallback and cannot grant access. Schema 13 invalidates older model and reasoning snapshots. Updating the extension does not select a new model on the user's behalf.

## Model pickers

### ChatGPT

[OpenAI's picker guide](https://help.openai.com/en/articles/20001354-choosing-a-model-in-chatgpt) describes a combined picker and a separate Chat picker. The latter still documents 6 Pro on some accounts. Shiki now lists GPT-6 and GPT-6 Pro only when observed. The current Chat labels **6.3 Pro** and **6.3**, and the six reasoning choices **Light, Medium, High, XHigh, Ultra, Pro**, follow the account report for this release. The extension recognizes both Extra High and XHigh. A Pro suffix on a model is separate from the Pro reasoning control.

Default, GPT-6.3 Astra, GPT-6.2 Sol and GPT-6.1 Terra are the Work fallbacks. A combined picker can expose GPT-6.3 Pro as a shortcut to the verified Pro reasoning level on Default or Astra. Shiki keeps the provider's model name and reasoning level visible separately. A native 6.3 Pro row takes precedence. Speed controls remain separate. The signed-out [web composer](https://chatgpt.com/) showed a Web search button with a pressed state inside Add files and more. Shiki reads Web search and Think harder independently when the site exposes those switches.

Limited models require an enabled option in the current tab's settled picker. Old conversation labels and manual plans cannot establish access. Shiki checks the row again before selection. The shared capability cache excludes limited names and the current chat's switch states. Shiki drops transient access observations on account, picker, tab visibility and route changes.

Reasoning choices depend on the model, plan and workspace. A Pro option alone cannot establish a personal subscription. Free and Go use automatic routing, so Shiki displays ChatGPT if the site provides no model identity. See [ChatGPT tools and reasoning](https://help.openai.com/en/articles/20001275-agentic-tools-in-chatgpt).

**Extensions → Skydive** looks for the provider's actual action and exposes the native interface with a Return to document button. **Extensions → Persistent mode** checks the native control. A readable switch also appears in Reasoning. Shiki waits for confirmation before showing a new state. Persistent mode fixes the reasoning level while active.

OpenAI documents [Skydive](https://help.openai.com/en/articles/20001745-using-skydive-on-mac-and-windows) and [the Persistent mode switch](https://learn.chatgpt.com/docs/long-running-work?surface=app) in the desktop app. If the web action is absent, a dialog offers the [documented desktop app links](https://learn.chatgpt.com/docs/app/commands). Skydive opens a new local chat where you can press the sidebar icon. Persistent mode opens Settings, where General enables the ∞ control beside the Astra slider. Opening a link requires a separate click. The links include no prompt, chat ID or workspace path. Shiki cannot grant system permissions or carry a browser conversation into a desktop session.

The [October 14 retirement notice](https://learn.chatgpt.com/docs/changelog?date=2026-09-10&index=2) also covered ordinary Chat, correcting the earlier October audit. The [December 23 model release notes](https://help.openai.com/en/articles/9624314-model-release-notes) describe GPT-5.6 retirements and exceptions. Older models can still appear where the native menu exposes them.

### Claude

[Sonnet 5.6 and Opus 5.6](https://claude.com/changelog/claude-opus-5-6-and-sonnet-5-6) and [Fable 5.2](https://claude.com/changelog/claude-fable-5-2-and-mythos-5-2) join the October candidate's Haiku 5.5. Sonnet 5.6 is the free fallback. The new entries use five [effort levels](https://support.claude.com/en/articles/8664678-change-the-model-effort-and-thinking-settings) and always have thinking enabled. The plan list includes Ultra. [Fable on Pro can require usage credits](https://claude.com/pricing).

Removed [Haiku 4.5](https://support.claude.com/en/articles/17444146-claude-haiku-4-5-was-removed-from-the-model-selector) and [Sonnet 4.6](https://support.claude.com/en/articles/18537562-claude-sonnet-4-6-was-removed-from-the-model-selector-and-model-list) from consumer fallbacks after the October 29 and December 8 changes. Shiki can still learn them on eligible workspaces.

### Gemini

[Google's Chats table](https://support.google.com/gemini/answer/18648722?co=GENIE.Platform%3DDesktop&hl=en) starts at Auto, adds Helium on AI Plus, Neon on AI Pro and Carbon on AI Ultra. Manual models have Low, Medium and High thinking. Auto chooses its own level. These rules apply to Chats. Tasks and agent chats have their own behavior.

On December 28 the [signed-out app](https://gemini.google.com/app) showed Auto selected and the three manual options locked. Their model names appeared below descriptive headings. Shiki now reads those sublabels, skips disabled choices and ignores the sign-in action. Older Flash and Pro badges no longer imply a particular July version. Explicit older labels such as Gemini 4 Argon still work when observed.

### Perplexity

The [December 19 Search table](https://www.perplexity.ai/help-center/en/articles/10354919-what-advanced-ai-models-are-included-in-my-subscription) replaces the previous Sonar 2 and GPT-5.6 era list. Best handles automatic selection. The 13 manual choices are grouped below by lowest individual plan.

| Plan | Additional Search choices |
| --- | --- |
| Pro | GPT-6.2 Sol, Gemini Helium, Gemini 4 Neon, Claude Sonnet 5.5 and 5.6, Kimi K3, GLM 5.3, Grok 4.7, Nemotron 3.5 Super VL |
| Max | GPT-6.3 Astra, Claude Opus 5.5 and 5.6, Claude Fable 5.2 |

Learn Mode is a workflow. Computer has its own inventory. Releases seen only in Computer stay outside the Search fallback.

### Qwen

The public [Qwen Chat picker](https://chat.qwen.ai/) showed Qwen3.7-Plus with Auto selected and offered Qwen3.8-Max on December 28. The [October browser check](cross-provider-verification-2026-10-16.md) also recorded Qwen3.8-Omni-Flash. Both 3.8 models join the fallback, with reasoning levels discovered from the page. Qwen3.7-Plus stays the starting label. The [QwenCloud changelog](https://docs.qwencloud.com/changelog/models) lists newer Qwen4 models. Shiki preserves those names and dated variants if they appear, without assuming Qwen Chat offers every API model.

### Kimi

The [Kimi model guide](https://www.kimi.com/en/help/others/model-mode-selection) and December 28 [public picker](https://www.kimi.com/) agree on K3.1 Pro, K3.2 Flash and Instant, with K3 and K2.8 Preview under More models. The paid default is K3.1 Pro and the free fallback is Instant. The actual selected model takes priority. Instant supports Standard and High in Chat. K3.1 Pro, K3.2 Flash and K3 also support Max. K3.1 Pro and K3 start at High. Swarm is a tool, and High-Speed is separate from effort.

The public picker displayed Instant with High and offered two effort options. Shiki now handles its nested radio menus alongside older popovers. The [membership list](https://www.kimi.com/resources/kimi-k3-2-flash-pricing) covers Free, Go, Plus, Pro, Max and Ultra. Older saved plan names remain valid. Access can depend on credit balance.

## Modes, styles, bots and single assistants

| Provider | Decision and evidence |
| --- | --- |
| Grok | Keep Fast, Auto, Expert and Heavy modes and the generic Grok identity. The [Grok 4.7 announcement](https://x.ai/news/grok-4-7) covers Build, coding and API availability. The public page did not establish a manually selectable text-chat version. |
| DeepSeek | Preserve Instant, Expert and Vision as inherited fallbacks. Detect enabled inline radio buttons. Recognize full versioned names such as [V4.1-Flash](https://www.deepseek.com/en/news/deepseek-v4-1-flash/) when exposed. The [service status page](https://status.deepseek.com/) gives no current mode inventory. |
| Microsoft Copilot | Use Auto, Quick response and Think Deeper from [Microsoft's mode guide](https://learn.microsoft.com/en-us/copilot/plan/copilot-overview). Keep Smart, Search, Study and learn and Guided Learning available on observation. The [updated experience](https://copilot.com/) can redirect traffic away from `copilot.microsoft.com`. This catalog update leaves host permissions unchanged. |
| Meta AI | Retain Muse Spark with Instant and Thinking. Learn explicit version names if the site supplies them. [Spark 1.1](https://research.meta.ai/blog/introducing-muse-spark-meta-model-api) and [Meta's December summary](https://about.fb.com/news/2026/12/meta-2026-highlights-ai-glasses-data-centers-muse-youth-well-being/) describe technology behind Meta AI without establishing a separate Muse Wonder chat picker. |
| Character.AI | Keep [PipSqueak 3 and ShortSqueak](https://blog.character.ai/new-styles-new-plan/) on Free, with limited DeepSqueak and LongSqueak on lite and wider access on c.ai+. Preserve PipSqueak 2 and Rawr in line with the [legacy menu](https://support.character.ai/hc/en-us/articles/56218227570715-Legacy-Menu). |
| Poe | Retain Assistant and learn the available bots. Preserve hyphens and suffixes from [Poe's directory](https://poe.com/explore), including GPT-6.3-Astra, Claude-Opus-5.6, Gemini-4-Neon and Kimi-K3.1-Pro, as well as [Qwen4-Max](https://poe.com/Qwen4-Max) and [Mistral-Large-4](https://poe.com/Mistral-Large-4). |
| Pi | Keep the single assistant and disable switching when no selector exists. [Pi's help center](https://help.pi.ai/en/articles/13171529-how-do-i-choose-which-large-language-model-powers-pi) confirms that users cannot choose the underlying model. |
| Mistral Vibe | Keep Fast and Think in Work, with Code as the other surface. [Mistral's guide](https://docs.mistral.ai/vibe/choose-chat-work-code) documents the Chat merger and Deep Research as a skill. Older Chat and Research controls remain detectable. |

## Verification limits

The public observations above were read-only. Tests used the optimized extension in a disposable Chromium profile with simulated provider pages and the real Shiki popup. The checks covered desktop and mobile layouts, exact names, older choices, mode and effort changes, locked options, incomplete scans, failed confirmations and manual plan settings. The fixtures exercise Shiki's behavior. They do not establish paid entitlements, signed-in slider behavior or support for sites outside the manifest. No prompts were submitted.
