# Chrome Web Store Listing Worksheet

This is reviewer-facing copy and dashboard content. It has not been applied to the frontend or manifest.

## Library mode

The book button and popup switch turn on Library mode. Use View to choose
a document, notebook, reader, spreadsheet, editor or Markdown appearance.
Fold questions into the margin, reveal responses at your own pace, and
keep editable notes alongside a document. A shortcut switches to notes
only. You can also choose a local tab title or blur text outside a reading
window. Select a passage to save it in notes or include it in a question.
Only submit excerpts you want to share with the current provider.

Library mode uses numbered sidebar labels until you rename a document
on that site. If you choose another passage while drafting a question,
Switch draft returns you to the first question and its original quote.
In Instant mode, choose Show answer if the provider does not signal
that a response is complete. If a new document could not be matched, open
Notes in a blank document in the same tab and choose Restore previous notes.

## Store metadata

Recommended title:

Shiki - AI Chat Document View

Short description:

Turn 14 leading AI chat experiences into one multilingual document workspace.

Category:

Productivity

Language:

English, Spanish, French, German, Portuguese (Brazil), Japanese, Korean,
Chinese (Simplified), and Chinese (Traditional)

Support email:

dylancablayan07@gmail.com

Publisher/developer display:

Lapetus Software

Candidate version:

4.0.3 (pending Chrome Web Store submission)

Candidate archive:

`dist/shiki-chrome-webstore-v4.0.3.zip`

Homepage/support URL:

https://github.com/dcablayan/Shiki/issues

Privacy policy URL:

https://github.com/dcablayan/Shiki/blob/main/PRIVACY.md

## Detailed description

Shiki turns 14 supported AI chat experiences into a focused, multilingual document workspace directly in Chrome. It adds a clean writing surface, conversation sidebar, rich message formatting, image support, and local-only chat organization while the original site stays underneath.

Core features:

- Render the active AI conversation as a document.
- Switch between conversations from a local sidebar.
- Send prompts from the document composer through the AI site's real composer.
- Preserve rich formatting for headings, lists, code blocks, links, quotes, tables, and images.
- Attach images to supported AI chats from the document workspace.
- Read models, modes, bots, chat styles, and reasoning choices from the provider's own menus. Shiki labels additional choices as unverified during incomplete scans and lets you set a fallback plan.
- Open available native chat features from Extensions. When a feature requires the desktop app, Shiki offers setup guidance and an optional app link.
- Open the provider's own voice or live mode from the document composer when the account exposes that control.
- Use Shiki in nine native interface locales, selected automatically from Chrome's UI language.
- Pin, rename, or hide chats locally without modifying or deleting anything on the AI provider.
- Store preferences locally in Chrome.

Shiki has no account system, backend, analytics, ads, or telemetry. It runs in the browser and works only when the user opens a supported AI chat site.

Shiki is published by Lapetus Software. It is independent software and is not affiliated with, endorsed by, or sponsored by any supported AI chat provider.

## Privacy tab

Single purpose:

Shiki reformats supported AI chat pages into a focused document workspace in the user's browser, with local settings and local-only conversation organization.

Remote code:

No. Shiki does not execute remotely hosted code. All executable JavaScript is included in the extension package. Shiki may display image resources already present on the supported AI page, but those resources are not executable logic.

Data handling summary:

Shiki handles website content and user-provided content from supported AI chat pages so it can render conversations, submit user-requested prompts, attach user-selected images, switch conversations, and persist display preferences, notes and custom titles. The tab keeps unassigned notes and titles for recovery. To match them after navigation, Shiki temporarily keeps the first question, its request ID and position, and conversation identifiers in the extension frame’s session storage. The match expires after one minute. The tab also keeps comment fingerprints, turn positions and identifiers to restore folded comments and unfinished response display. Recent confirmation IDs stay in memory during workspace rebuilds. Saved notes, titles and separate standard and Library names remain in local extension storage. In notes-only mode, the tab also keeps draft text, unconfirmed submissions, quotes, attachments and reading position for recovery on reload. If a user submits a question about selected text, the quoted passage is included in the provider message. A custom title is visible to the page and browser. Shiki does not send data to developer-controlled servers and does not sell, transfer, or use data for advertising.

Permission justification:

`storage`: Used to save the enabled state, local notes, document titles, Library mode and reading preferences, formatting preferences, image-button preference, local chat pins/aliases/hidden-chat settings, optional custom profile picture, plan fallbacks, and locally detected provider capabilities in Chrome local extension storage.

Host permissions:

`https://chatgpt.com/*` and `https://chat.openai.com/*`: Required to run Shiki on ChatGPT pages, read the visible conversation UI, render the document workspace, switch conversations, and submit user-requested prompts or image attachments through the page's own composer.

`https://claude.ai/*`: Required to run Shiki on Claude pages, read the visible conversation UI, render the document workspace, switch conversations, and submit user-requested prompts or image attachments through the page's own composer.

`https://gemini.google.com/*`: Required to run Shiki on Gemini pages, read the visible conversation UI, render the document workspace, switch conversations, and submit user-requested prompts or image attachments through the page's own composer.

`https://grok.com/*`: Required to run Shiki on Grok pages, read the visible conversation UI and available modes, render the document workspace, switch conversations, and submit user-requested prompts or image attachments through the page's own composer.

`https://chat.deepseek.com/*`: Required to run Shiki on DeepSeek pages, read the visible conversation UI and available models/modes, render the document workspace, switch conversations, and submit user-requested prompts or image attachments through the page's own composer.

`https://copilot.microsoft.com/*`: Required to run Shiki on Microsoft Copilot, read visible conversations and response modes, render the document workspace, and submit user-requested prompts or attachments through Copilot's own composer.

`https://www.perplexity.ai/*`: Required to run Shiki on Perplexity, read visible threads, model/search-mode controls, render the document workspace, and submit user-requested prompts or attachments through Perplexity's own composer.

`https://www.meta.ai/*` and `https://meta.ai/*`: Required to run Shiki on Meta AI, read visible conversations and available modes, render the document workspace, and submit user-requested prompts or attachments through Meta AI's own composer.

`https://character.ai/*`: Required to run Shiki on Character.AI, read the visible character conversation and available chat-style controls, render the document workspace, and submit user-requested messages or attachments through Character.AI's own composer.

`https://poe.com/*`: Required to run Shiki on Poe, read visible bot conversations and bot/model controls, render the document workspace, and submit user-requested prompts or attachments through Poe's own composer.

`https://pi.ai/*` and `https://hey.pi.ai/*`: Required to run Shiki on Pi, read the visible Pi conversation, render the document workspace, and submit user-requested messages through Pi's own composer. Shiki does not invent a model selector for this assistant-based service.

`https://chat.mistral.ai/*`: Required to run Shiki on Mistral Vibe (formerly Le Chat), read visible conversations and Vibe modes, render the document workspace, and submit user-requested prompts or attachments through the site's own composer.

`https://chat.qwen.ai/*`: Required to run Shiki on Qwen Chat, read visible conversations and available Qwen model/mode controls, render the document workspace, and submit user-requested prompts or attachments through Qwen's own composer.

`https://www.kimi.com/*`: Required to run Shiki on Kimi, read visible conversations and Kimi model/agent controls, render the document workspace, and submit user-requested prompts or attachments through Kimi's own composer.

## Test instructions

Shiki does not require a Shiki account. To test:

1. Install the extension.
2. Open one supported service: `https://chatgpt.com`, `https://claude.ai`, `https://gemini.google.com`, `https://grok.com`, `https://chat.deepseek.com`, `https://copilot.microsoft.com`, `https://www.perplexity.ai`, `https://www.meta.ai`, `https://character.ai`, `https://poe.com`, `https://pi.ai`, `https://chat.mistral.ai`, `https://chat.qwen.ai`, or `https://www.kimi.com`.
3. Sign in with a reviewer-owned account for that AI provider.
4. Open any existing or new conversation.
5. Confirm Shiki displays the conversation as a document workspace.
6. Use the extension popup to toggle the workspace, run plan/control detection, and toggle rich formatting.
7. Type a short test prompt in the Shiki composer and press Enter. Confirm the prompt is submitted through the AI site's normal composer.
8. Use the sidebar to switch conversations if the account has multiple chats.
9. If the provider exposes voice/live on web, use the microphone button and confirm the provider's own voice UI opens.
10. Change Chrome's UI language to a listed locale and restart Chrome; confirm the extension name, popup, workspace navigation, composer, and accessibility labels use that locale.
11. On ChatGPT, open Extensions to inspect Skydive and Persistent mode. Check native switches against the account's actual picker. When a web control is unavailable, close the desktop instructions to stay in the current chat.

If testing paid-provider-only model options, use an account that already has access to those provider features. Shiki does not bypass provider account restrictions.

## Asset checklist

- 128x128 store icon: `store-assets/store-icon-128.png`.
- Screenshots: `store-assets/screenshot-workspace-1280x800.png` and `store-assets/screenshot-compose-1280x800.png`.
- Small promo tile: `store-assets/small-promo-440x280.png`.
- Marquee promo tile: `store-assets/marquee-promo-1400x560.png`.
- Promotional video: optional unless the dashboard requests one.
