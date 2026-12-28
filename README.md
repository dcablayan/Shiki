# Shiki - Docs Style for AI Chat

[![Chrome Web Store](https://img.shields.io/badge/Chrome%20Web%20Store-Available-4285F4?logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/shiki-docs-style-for-ai/mkppiidnbghccgkfcahljijmimboolme)
![Upload candidate](https://img.shields.io/badge/Upload%20candidate-v3.0.0-C6A554)
[![Previous GitHub release](https://img.shields.io/badge/Previous%20GitHub%20release-v1.7.1-111827)](https://github.com/dcablayan/Shiki/releases/tag/v1.7.1)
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

- [Shiki v3.0.0 ZIP](dist/shiki-chrome-webstore-v3.0.0.zip) is a local upload candidate. Run `npm run package` to build it.
- [Previous GitHub release: Shiki v1.7.1](https://github.com/dcablayan/Shiki/releases/tag/v1.7.1)
- [Chrome Web Store download](https://chromewebstore.google.com/detail/shiki-docs-style-for-ai/mkppiidnbghccgkfcahljijmimboolme)

The last recorded Chrome Web Store version is **1.3.0**; the current live listing
version was not reverified for this candidate.

After installing, open any supported AI chat page. Shiki should appear
automatically. Safari support is coming soon.

**Chrome may show a trusted-developer warning because Shiki is published by a
new developer account that has not built trusted developer status yet. That
warning is expected while the publisher account is new.**

## What's New In 3.0.0

- **ChatGPT 6.3 Pro.** Pick GPT-6.3 Pro when it appears in Chat. The reasoning
  menu supports Light, Medium, High, XHigh, Ultra and Pro. Extra High maps to
  XHigh. In the combined picker, the Pro shortcut selects the native Pro level
  when Default or GPT-6.3 Astra offers it. Limited releases appear only on
  accounts where the current page shows access.
- **Skydive and Persistent mode.** Open Extensions in a ChatGPT document.
  Skydive hands the workspace to the provider's own control. Persistent mode
  also appears in Reasoning when the page exposes a switch. Shiki checks the
  result before showing a change. Turn Persistent mode off to edit reasoning.
  On desktop-only rollouts, Shiki offers an app link and setup instructions.
  Your browser chat and draft stay in place.
- **Automatic model selection.** On the manual ChatGPT Free and Go plans,
  the workspace shows the active model without opening an empty picker.
  Switch the plan back to Auto in Shiki settings to follow the site.
- **Independent DeepSeek controls.** DeepThink and Search now show their
  own checked states and can be changed separately.
- **Updated model and reasoning menus.** Shiki recognizes GPT-6.3 Astra,
  Claude Sonnet and Opus 5.6, Gemini Helium, Neon and Carbon, Kimi K3.2 Flash
  and Qwen3.8-Max. It also follows Perplexity's updated Search choices and
  preserves the full names of Poe bots. Availability depends on your account.
- **Shorter model menus.** Current versions stay up front, with superseded
  versions in an expandable Older models section. The selected model stays
  visible, and unfamiliar model names and specialized variants remain visible.
- **Avatar opens the main menu.** Click the top-right profile circle to open
  the full Shiki extension menu: Docs style on/off, detection and rescan,
  appearance, profile picture, and provider settings. The compact popup keeps
  the toggle and detection visible, with appearance and diagnostics expandable.
- **ChatGPT native features stay accessible.** The Extensions menu opens Health,
  Your dot, and detected interactive responses in ChatGPT's own interface,
  preserving their controls and providing a Return to document button.
- **Meet-style ChatGPT voice.** Starting voice from the composer automatically
  styles the native call controls. Mute, voice settings, and End remain ChatGPT
  controls; ending the conversation returns to the document workspace. The
  call view places your profile name and picture in the center and
  moves the native transcript into a collapsible chat panel on the right. Click
  the centered avatar to open Shiki's full settings menu at the display-name
  field. Saved local name and picture changes update the call view immediately.
  The chat transcript scrolls independently while its composer stays in place.
- **Faster startup and switching.** You can start typing while a late model
  picker loads. If a reply is already streaming when you open the tab, you
  can read it while Shiki waits to check the controls. Shiki checks for a
  confirmed model or reasoning change as soon as the provider responds.
- **Faster repeat startup.** A fresh, verified session snapshot skips the full
  boot scan when the observed model, reasoning, controls, and exact route match.
  Changed or stale state uses the normal boot sequence. Discovery still refreshes
  in the background, and delayed cache reads cannot replace newer live results.
- **Clearer workspace controls.** Responsive model and effort menus, readable
  conversation titles, and consistent keyboard focus make the workspace easier
  to navigate on desktop and narrow screens.
- **Smoother streaming.** Replies update more frequently than toolbar changes.
  Shiki keeps unchanged paragraphs and images in place as the most recent
  200 turns advance. The reply caret keeps its animation through updates,
  and scrolling respects the system reduced-motion preference.
- **Image-heavy chats.** Shiki reserves space for pictures as you scroll,
  loads visible attachments first and reuses your profile photo between
  updates. It uses smaller image versions when the page supplies them.
- **Feedback while saving.** Reversible controls show your choice immediately
  and return to the saved value if the change fails. While a message is
  pending, Shiki blocks repeat sends. If it cannot confirm a send, check
  the original chat before trying again.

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
- ChatGPT Extensions menu for Skydive, Persistent mode, Health, Your dot and
  detected interactive responses. Return to document restores the workspace
  after a native handoff. Web search and Think harder appear under Reasoning
  when the composer exposes their on/off state. Provider eligibility and
  onboarding still apply.
- Meet-style presentation of ChatGPT's native voice session, applied when voice
  starts from the composer. End the native call to return to Docs; the Return
  button cannot conceal an active call. A centered profile and collapsible
  native-transcript panel retain native chat controls, with dark assistant text
  on white and blue user-message bubbles. Other providers retain native handoff
  where a supported voice/live control is exposed.
- Rich replies for headings, lists, code blocks, tables, quotes, links, and images.
- Message sending from the document composer, including Shift+Enter new lines.
- Image attachments, local profile name and picture, rich/plain text toggle,
  and sync refresh. The voice view reuses the profile saved in Shiki's settings.
- Native interface localization for nine browser locales.

## Privacy

Shiki reads the visible AI chat page only to render the document workspace and
relay user actions back to the site's own controls. Settings, pins, renames,
profile names, and profile pictures are stored locally in Chrome extension storage.

Shiki does not send data to developer-controlled servers, sell data, run ads, or
track usage.

## Notes

- Provider page layouts change often, so selectors may need updates if a site
  redesigns conversation, composer, model, or image controls.
- Image attachment support is best-effort because each provider handles file
  inputs and drag/drop differently.
- Some generated images use short-lived `blob:` URLs that cannot always be copied
  into the document view.
- Gemini Live in Chrome belongs to Chrome's built-in panel, which this extension
  cannot restyle. Gemini website dictation remains separate from Live and does
  not activate the Meet-style view. Shiki does not add camera or screen-sharing
  capabilities that a provider does not expose.

See the [ChatGPT control notes](docs/model-audit-2026-12-28.md#chatgpt)
and [earlier voice verification](docs/native-features-verification-2026-10-16.md)
for account requirements and testing limits.

## Model and effort audit

The [December 28, 2026 audit](docs/model-audit-2026-12-28.md) covers all 14
providers since v1.7.1 and links to their model and plan documentation.
In Auto mode, Shiki reads the site's picker. During an incomplete scan, it
marks extra catalog choices as **Unverified**. Shiki checks model changes
against the site and keeps your selection when the catalog updates.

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
