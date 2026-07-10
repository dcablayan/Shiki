# Shiki - Docs Style for AI Chat

[![Chrome Web Store](https://img.shields.io/badge/Chrome%20Web%20Store-v1.3.0-4285F4?logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/shiki-docs-style-for-ai/mkppiidnbghccgkfcahljijmimboolme)
[![Direct download](https://img.shields.io/badge/Direct%20download-v1.5.0-111827)](https://github.com/dcablayan/Shiki/releases/download/v1.5.0/shiki-chrome-webstore-v1.5.0.zip)
![GitHub release](https://img.shields.io/badge/GitHub%20release-v1.5.0-C6A554)
![Safari coming soon](https://img.shields.io/badge/Safari-coming%20soon-64748B)
![No telemetry](https://img.shields.io/badge/no%20telemetry-local%20only-16A34A)

Tags: `chrome-extension` `ai-chat` `docs-style` `multilingual` `local-first`
`chatgpt` `claude` `gemini` `grok` `deepseek` `copilot` `perplexity`
`meta-ai` `character-ai` `poe` `pi-ai` `mistral-ai` `qwen` `kimi`

Shiki is a Chrome extension that turns supported AI chat pages into a clean
Docs-style workspace. Conversations become document pages with a sidebar,
toolbar, rich formatting, image support, and local-only organization.

Everything runs in Chrome. Shiki has no account system, backend, analytics, ads,
or telemetry.

## Download

- [Direct download: Shiki v1.5.0 ZIP](https://github.com/dcablayan/Shiki/releases/download/v1.5.0/shiki-chrome-webstore-v1.5.0.zip)
- [Chrome Web Store download](https://chromewebstore.google.com/detail/shiki-docs-style-for-ai/mkppiidnbghccgkfcahljijmimboolme)

After installing, open any supported AI chat page. Shiki should appear
automatically. Safari support is coming soon.

**Chrome may show a trusted-developer warning because Shiki is published by a
new developer account that has not built trusted developer status yet. That
warning is expected while the publisher account is new.**

## What's New In 1.5.0

- Removes stale capability snapshots on update and versions every new scan, so
  retired or truncated labels such as Claude `Opus 4` cannot survive an upgrade.
- Updates current consumer fallbacks for Claude, Gemini, Grok, DeepSeek, Qwen,
  and Kimi, including Opus 4.8, Gemini 3.1/3.5, Grok 4.5, DeepSeek V4, and K2.6.
- Stops inferring a paid Gemini plan from the Pro model row now that Google
  exposes the model family across consumer tiers.
- Distinguishes models, conversation modes, Poe bots, Character.AI chat styles,
  and single-assistant experiences instead of presenting them as one control type.
- Adds Character.AI chat-style discovery, Poe bot-row discovery, the full current
  Grok and Kimi plan ladders, and Qwen3.6 Flash/35B-A3B fallbacks.
- Adds native support and public documentation for ChatGPT, Claude, Gemini,
  Grok, DeepSeek, Copilot, Perplexity, Meta AI, Character.AI, Poe, Pi, Le Chat,
  Qwen, and Kimi in one 14-provider release.
- Fixes the workspace, toolbar, and keyboard visibility toggles; the shortcut is
  now `Alt+Shift+D` (`Option+Shift+D` on macOS).
- Adds nine interface languages, a reproducible optimized Store package, and
  refreshed Chrome Web Store promotional assets for the v1.5 provider set.

## What's New In 1.4.2

- Keeps provider-native model and reasoning menus visually hidden while Shiki
  confirms a selection, then closes them before returning control to the user.

## What's New In 1.4.1

- Fixes Free-tier ChatGPT detection so the unavailable model picker stays disabled.
- Keeps Shiki's selected-model label tied to the provider's confirmed state.
- Matches branded Gemini labels to shortened native rows and recognizes Claude's Fable 5, Sonnet 5, and Opus 4.8 menu.
- Improves Gemini and Claude plan-class detection from live capabilities and account labels.

## What's New In 1.4.0

- Detects the models, reasoning levels, modes, voice availability, and plan
  class exposed to the signed-in account across 14 AI chat providers; manual
  tiers remain a fallback.
- Routes model and reasoning selections through each provider's real controls
  instead of changing Shiki's label only.
- Adds Grok, DeepSeek, Copilot, Perplexity, Meta AI, Character.AI, Poe, Pi,
  Vibe (formerly Le Chat), Qwen, and Kimi support.
- Includes future-ready recognition for GPT-5.6 Sol, Terra, and Luna, but does
  not offer them in ChatGPT today because OpenAI's current preview excludes
  ChatGPT consumer plans.
- Adds a microphone button that opens the provider's own voice or live mode when
  that control is available, without adding a Shiki microphone permission.
- Reports selector failures in the document UI instead of silently pretending a
  model or reasoning change succeeded.
- Adds native English, Spanish, French, German, Brazilian Portuguese, Japanese,
  Korean, Simplified Chinese, and Traditional Chinese interface localization.

## Preview

![Shiki document workspace showing an AI chat rendered as a Docs-style page](store-assets/screenshot-workspace-1280x800.png)

![Shiki image prompt flow showing the sidebar, document canvas, and rich formatted output](store-assets/screenshot-compose-1280x800.png)

## Supported Sites

- ChatGPT: `chatgpt.com`, `chat.openai.com`
- Claude: `claude.ai`
- Gemini: `gemini.google.com`
- Grok: `grok.com`
- DeepSeek: `chat.deepseek.com`
- Copilot: `copilot.microsoft.com`
- Perplexity: `www.perplexity.ai`
- Meta AI: `www.meta.ai`, `meta.ai`
- Character.AI: `character.ai`
- Poe: `poe.com`
- Pi: `pi.ai`, `hey.pi.ai`
- Le Chat (Vibe): `chat.mistral.ai`
- Qwen: `chat.qwen.ai`
- Kimi: `www.kimi.com`

## Features

- Docs-style chat surface with header, toolbar, ruler, page canvas, and sidebar.
- Conversation switcher with local pins, renames, and hidden chats.
- Provider-aware model, bot, mode, and reasoning controls wherever the provider
  exposes them. Character.AI uses its real chat-style control, Poe uses bot
  choices, and Pi stays a single assistant without an invented model picker.
- Automatic capability and plan-class detection, with per-provider manual
  fallbacks for rollout or workspace-policy edge cases.
- Provider-native voice/live launcher when the signed-in account exposes one.
  Shiki temporarily reveals the provider page for the live session; use the
  extension toggle or `Alt+Shift+D` (`Option+Shift+D` on macOS) to return to the
  document workspace.
- Rich replies for headings, lists, code blocks, tables, quotes, links, and images.
- Message sending from the document composer, including Shift+Enter new lines.
- Image attachments, custom profile picture, rich/plain text toggle, and sync refresh.
- Native interface localization for nine browser locales.

## Privacy

Shiki reads the visible AI chat page only to render the document workspace and
relay user actions back to the site's own controls. Settings, pins, renames, and
profile pictures are stored locally in Chrome extension storage.

Shiki does not send data to developer-controlled servers, sell data, run ads, or
track usage.

## Notes

- Provider page layouts change often, so selectors may need updates if a site
  redesigns conversation, composer, model, or image controls.
- Image attachment support is best-effort because each provider handles file
  inputs and drag/drop differently.
- Some generated images use short-lived `blob:` URLs that cannot always be copied
  into the document view.

## Development

Core files:

| File | Purpose |
| --- | --- |
| `manifest.json` | Chrome extension manifest (MV3) |
| `provider-adapters.js` | Shared provider catalogs, label recognition, and conservative plan inference |
| `i18n.js` / `_locales/` | Native Chrome interface localization |
| `content.js` | Reads the host page and bridges actions |
| `index.html` | Docs-style overlay markup and styles |
| `skin.js` | Overlay rendering, composer, settings, and storage |
| `popup.html` / `popup.js` | Toolbar popup settings |

Install the pinned build dependency once, then create the optimized Chrome
package:

```sh
npm install
npm test
npm run package
```

The package build minifies JavaScript and inline CSS, compacts manifest/locale
JSON, validates the optimized provider adapter, syntax-checks every shipped
script, and emits entries in deterministic order. Readable source files remain
unchanged in the repository.

## Support

Report bugs by email:
[dylancablayan07@gmail.com](mailto:dylancablayan07@gmail.com?subject=Shiki%20bug%20report)

Include the AI site, what happened, and screenshots if useful.
