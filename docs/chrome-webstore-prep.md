# Chrome Web Store Prep

Candidate metadata updated: December 28, 2026. Policy references below were last
reviewed July 9, 2026 and were not rechecked for this UI update.

The last recorded Chrome Web Store version is v1.3.0. The current live listing
version is unverified. The v4.0.3 package is a Chrome Web Store upload candidate.
Safari is coming soon.

## Official requirements checked

- Chrome Web Store Program Policies: https://developer.chrome.com/docs/webstore/program-policies/policies
- Manifest V3 additional requirements: https://developer.chrome.com/docs/webstore/program-policies/mv3-requirements
- Privacy fields: https://developer.chrome.com/docs/webstore/cws-dashboard-privacy
- User Data FAQ: https://developer.chrome.com/docs/webstore/program-policies/user-data-faq
- Publishing flow: https://developer.chrome.com/docs/webstore/publish
- Test instructions: https://developer.chrome.com/docs/webstore/cws-dashboard-test-instructions
- Listing images: https://developer.chrome.com/docs/webstore/images
- Branding guidelines: https://developer.chrome.com/docs/webstore/branding
- Tabs API permissions: https://developer.chrome.com/docs/extensions/reference/api/tabs
- Keyword spam guidance: https://developer.chrome.com/docs/webstore/troubleshooting/#keyword-stuffing
- Spam policy FAQ: https://developer.chrome.com/docs/webstore/program-policies/spam-faq#keyword-spam

## Rejection follow-up: Yellow Argon

The June 20, 2026 Chrome Web Store rejection identified keyword spam in the item
description and flagged the brand/company list in the affiliation disclaimer.
For resubmission, keep the public description focused on Shiki's functionality,
avoid lists of company or service names, and put exact supported hosts only in
permission justifications and reviewer test instructions where they add direct
context.

Applied compliance changes:

- Removed the flagged affiliation sentence from the Store Listing description.
- Replaced public summary/description wording with "supported AI chat pages"
  instead of listing service names.
- Bumped the Chrome package for the public Chrome Web Store release.
- Updated promo copy so promotional images do not list supported services as
  standalone keywords.

## Current infra comparison

| Area | Current Shiki state | Web Store implication | Action |
| --- | --- | --- | --- |
| Manifest version | `manifest_version: 3` | Required for new Chrome Web Store extension submissions. | Good. |
| Background | MV3 service worker in `background.js`. | Reviewable and self-contained. | Good. |
| Remote code | No remote JS, no `eval`, no `Function`, no `importScripts`. `index.html` loads packaged `skin.js`. | MV3 prohibits remotely hosted executable logic; image resources are allowed when not executable logic. | Good. Declare "No remote code" in dashboard. |
| Permissions | Now only `"storage"` plus scoped host permissions for the supported AI chat hosts. | Minimum-permission policy favors narrow permissions. Removed unneeded `activeTab` and `tabs`; `chrome.tabs.query()` and `tabs.sendMessage()` can be used without the `tabs` permission when not querying sensitive tab fields. | Done. |
| Host permissions | Scoped to 17 exact host patterns for 14 supported AI providers. | Narrower than broad host patterns. Still sensitive because the extension reads page content on those sites. | Keep each host justified in the privacy tab and reviewer instructions. |
| User data | Reads conversation/page content locally; stores settings/profile image/pins/aliases locally; sends prompts/images to the AI site's own composer only on user action. | Because the extension handles website content/user-generated content locally, a privacy policy is still required. | Added `PRIVACY.md`; use `https://github.com/dcablayan/Shiki/blob/main/PRIVACY.md` once pushed. |
| Network | No Shiki backend, telemetry, ads, or analytics. May render HTTPS images already present on the AI page. | Privacy policy and dashboard disclosures must not say "no network" absolutely. | Covered in `PRIVACY.md`. |
| Listing assets | Existing 16/32/48/128 icons, screenshots, and promo tiles are in `store-assets/`. | Store listing needs at least one screenshot and a 128x128 icon; dashboard may request promo assets. | Ready. |
| Review testing | Functionality requires opening a supported AI provider page. No Shiki account required. | Test instructions are optional but useful if reviewer needs a paid or restricted account. | Drafted in `docs/chrome-webstore-listing.md`. |
| Packaging | The local build minifies and validates the staged Store files, fixes timestamps, and sorts ZIP entries. | Keeps readable source and makes identical builds reproducible. | The v4.0.3 ZIP passed the archive integrity check. See Current release for its size and checksum. |

## Data inventory for dashboard

Recommended conservative disclosures:

- Website content: conversation text, rendered message content, conversation titles, model labels, image resources from supported AI pages.
- User-generated content includes prompts, selected passages, images, notes, document titles, aliases, pins and profile images. The tab holds unassigned notes and titles for recovery. It can keep the first question, request ID, turn position and conversation identifiers for a one-minute match after navigation. The tab uses turn identifiers, positions and local fingerprints to restore folded comments and can track an unfinished response. Notes-only mode temporarily stores drafts, unconfirmed submissions, quotes and attachments in the tab. Shiki stores assigned notes and titles and separate sidebar names for each mode in local extension storage.
- Personal communications: use this if the dashboard treats AI chats as personal communications or if launch messaging says users may draft personal content.
- Web browsing activity: Shiki is limited to supported host pages and does not collect browsing history. If the dashboard asks whether host-page URLs/domains are handled, disclose the supported-site URLs/domains and explain they are used only to provide the extension's page-specific UI.

Certifications to select only if still true at submission:

- Shiki does not sell or transfer user data for unrelated purposes.
- Shiki does not use user data for advertising.
- Shiki does not use user data for creditworthiness or lending.
- Shiki does not allow humans to read user data.
- Shiki uses data only for its single purpose.

## Frontend or branding status

Approved text-only copy pass completed:

- Third-party document-product references were replaced with Docs-style/document workspace language.
- "Disguise" UI copy was replaced with "style" copy.
- ChatGPT Pro popup copy now says options are shown/hidden rather than access-grant language.
- Publisher/developer name is Lapetus Software.
- Promo copy describes the count and multilingual workspace without presenting a
  keyword-style list of provider brands.

Remaining visual review item: `icons/` should still be reviewed against the branding guidelines before upload.

## Current release

- Last recorded public Chrome Web Store version: `1.3.0` (current listing unverified).
- [GitHub release and packaged ZIP](https://github.com/dcablayan/Shiki/releases/tag/v4.0.3)
- Next candidate: `4.0.3` (pending Chrome Web Store submission).
- Candidate upload package: `dist/shiki-chrome-webstore-v4.0.3.zip`.
- The ZIP contains 154,940 bytes (151.3 KiB).
- SHA-256 is `1c2c826d566e2997e7069b0bbfa7c2c953af2eb701de97687b41ee7896d0a3bf`.
- The build reduced the runtime payload from 847,705 to 476,044 bytes (43.8%) before ZIP compression.
- Check the book button and popup switch. Change styles in View, add a
  passage to Notes and test the notes-only shortcut with a draft open.
  Submit only test data. Confirm each document retains its own notes and
  title when switching, and that signing in shows the native provider page.
- Run `npm run test:browser` to rebuild the candidate and exercise Back,
  one-character questions, full navigation, delayed confirmation, draft
  recovery, sidebar names and interrupted responses at both window sizes.
  Include a frame rebuild while a send is confirmed and while history is
  arriving in batches. Check that names on two sites sharing a path stay
  separate and that each draft keeps its selected quote.
- The [December 28 model audit](model-audit-2026-12-28.md) covers the updated
  catalog, public picker observations and limits of the local browser tests.
- The candidate includes adaptive model discovery, verified switching,
  GPT-6.3 Pro, six Chat reasoning levels, account-specific model checks,
  Skydive handoff and Persistent mode controls. It also includes automatic
  ChatGPT plan handling, independent DeepSeek switches, settings from the
  avatar and Meet-style ChatGPT voice. The performance update lets users
  read an active reply during startup, checks for native control changes
  sooner and preserves unchanged turns when the transcript advances.
- Check image-heavy conversations both on open and after scrolling. Shiki
  reserves space for images, requests visible attachments in small batches
  and reuses an unchanged profile picture while a reply streams.
- In a test chat, delay the provider's response and press Send twice. A single
  native submission should occur. Check that unconfirmed sends preserve the
  draft and that failed settings changes return to the saved value. Repeat
  with a signed-in test account before publishing. Local fixture timings
  exclude the provider's network and model generation time.
- Packaging and ZIP integrity checks passed. The embedded manifest version
  is `4.0.3`. Earlier feature evidence
  and its limits are recorded in `docs/native-features-verification-2026-10-16.md`
  and `docs/cross-provider-verification-2026-10-16.md`. Historical report versions
  and archive hashes identify the earlier builds that were tested.
  The older unattributed fixture-console exception remains unresolved; Gemini's
  browser-owned Live panel and production-generated Intelligent UI remain outside
  verified coverage. Historical signed-in selector checks do not establish
  current account availability. Native animation limitations remain documented in
  `docs/animation-audit-2026-10-04.md`.
