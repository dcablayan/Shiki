# Shiki Privacy Policy

Last updated December 28, 2026

Shiki is a browser extension from Lapetus Software that changes the local interface of supported AI chat websites. It has no Shiki account system, backend, analytics, ads, or telemetry.

## Data Shiki handles

Shiki handles data from supported AI chat pages so it can render and control the document-style workspace in your browser. This can include conversation titles, message text, model labels, image URLs or image data already present on the page, and page controls needed to switch chats or submit prompts.

Shiki also handles data you provide directly to the extension, including prompts typed into Shiki's composer, images attached through Shiki before sending, a custom profile picture if you set one, and local organization settings such as pinned chats, aliases, hidden chats, display mode, formatting preferences, and provider plan fallbacks.

Shiki reads the model, reasoning, plan and voice controls exposed by the AI page to determine which choices the account can use. For limited ChatGPT features, the tab compares the visible account control and picker to detect workspace changes. Raw profile and menu text stays in memory. The browser's shared capability snapshot contains normalized labels and detection metadata. It excludes limited ChatGPT model names and the current chat's switch states. Shiki does not query billing APIs or send subscription information to Lapetus Software.

## How Shiki uses data

Shiki uses this data only to provide its single purpose: turning supported AI chat pages into a focused document workspace in your browser.

For example, Shiki reads the current page to render your conversation, sends prompts or image attachments to the AI site's own composer when you ask it to, switches conversations using the site's existing controls, and stores your local preferences so the workspace behaves consistently across tabs.

## Library mode and notes

Shiki keeps a new document’s notes and title in the current tab’s session storage. When there is a note or title to move, the tab temporarily stores the first question’s normalized text, its request ID and position, and conversation identifiers to check which document received it. This check is valid for one minute. Shiki clears those details on a verified transfer, cancellation or expiry while the frame is active. If the frame closes, Shiki checks expiry when the tab next opens the workspace.

Shiki saves the note and title in local extension storage only after matching the submission in the assigned conversation. It checks the saved copy before removing the temporary one. If it cannot verify the destination, open a blank document in the same tab and choose **Notes** and **Restore previous notes**. Closing the tab can discard unsaved notes and titles.

While notes-only mode is active, Shiki uses session storage in the extension frame to remember the cover, reading position, composer drafts, quoted passages, unconfirmed messages and comments, and attached images that fit in the browser’s storage limit. Returning to the document clears that snapshot. Shiki never resends a recovered draft automatically.

To keep questions folded during a reload, the extension frame uses session storage for turn identifiers, their positions, request IDs and local fingerprints of comment text. These fingerprints are for matching and do not contain a verbatim copy of the comment. The tab also records which question is awaiting a confirmed answer. When the workspace is rebuilt, the provider bridge can check recent request IDs held in memory to retire already confirmed drafts. Shiki does not send a new message during recovery.

Shiki stores sidebar names for standard view and Library mode separately in local extension storage. Library mode uses numbered labels until you give a document a name there. Each Library name belongs to a provider and conversation path. Older Library names that lack a provider stay in local storage and are ignored.

Shiki saves reading preferences in local extension storage. Each saved note belongs to a provider and a conversation URL within the browser profile. Clearing a conversation at the provider does not remove the local note. To clear a note, erase its text before leaving the document. Anyone using this browser profile may be able to read it.

Selecting text or adding it to notes does not send a message. When you submit a question with a quoted selection, Shiki includes that excerpt in the message sent through the provider's composer. This applies to selected note text as well.

Private tab titles change the page title in this browser. They do not rename the conversation on the provider's account. The page can read its displayed title, and the browser may record it in history. Use a neutral name. The reading window and notes-only view limit what is visible on screen. They do not change the site address, browser history or provider retention.

## Storage

Shiki stores settings and local-only organization data in your browser's local extension storage on your device. If you set a custom profile picture, that image is also stored locally in browser extension storage.

Uninstalling the extension removes that browser's extension storage. You can also reset the custom profile picture from the extension popup.

## Network and sharing

Shiki does not send data to Lapetus Software-controlled servers and does not sell or transfer your data for advertising, analytics, profiling, or data brokerage.

When you use Shiki to send a prompt or attach an image, that content is submitted to the AI service you are already using through that service's own webpage. Shiki may also display images from the AI page using image sources already present on that page, including HTTPS, blob, or data image sources. Those requests go to the relevant AI service or image host, not to Shiki's developer.

Shiki does not allow Lapetus Software or any Shiki operator to read your conversations or local extension data.

## Third-party services

When a ChatGPT feature requires the desktop app, Shiki can show a link to open app settings or a new desktop chat. The user decides whether to open the link. It contains no message, draft, conversation identifier or account information. The desktop app manages its own permissions.

Shiki works only on the supported AI chat domains declared by the extension: `chatgpt.com`, `chat.openai.com`, `claude.ai`, `gemini.google.com`, `grok.com`, `chat.deepseek.com`, `copilot.microsoft.com`, `www.perplexity.ai`, `www.meta.ai`, `meta.ai`, `character.ai`, `poe.com`, `pi.ai`, `hey.pi.ai`, `chat.mistral.ai`, `chat.qwen.ai`, and `www.kimi.com`. Those services are operated by their respective providers and are governed by their own terms and privacy policies. Shiki does not control how those services process data you enter into their websites.

## Limited Use statement

For Chrome distribution, Shiki's use of information received from Chrome extension permissions adheres to the Chrome Web Store User Data Policy, including the Limited Use requirements. Shiki uses data only to provide or improve its single purpose, does not transfer user data except as needed to perform user-requested actions on the supported AI site, does not use user data for advertising, and does not allow humans to read user data except if required by law or with explicit user consent for support.

## Contact

For privacy questions, contact Lapetus Software at [dylancablayan07@gmail.com](mailto:dylancablayan07@gmail.com).
