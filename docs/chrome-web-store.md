# Chrome Web Store submission notes

Background for [store-listing.md](store-listing.md), which holds every text to paste into the dashboard. The store
policies were last read on 2026-12-16. Re-read the current Program Policies before submitting; they change.

## Permission justifications

| Permission | Why |
| --- | --- |
| `storage` | Saves the user's topics, overrides, preferences, local show/hide counters and the times of recent lookups. |
| `offscreen` | Hosts the Web Worker that runs the bundled on-device embedding model, off the page's main thread and independent of service-worker suspension (reason: `WORKERS`). |
| Content scripts on `*://www.youtube.com/*` | Read the page address, video titles and metadata on the page, hide or block videos that do not match, and make the requests listed below. No other sites are touched. |

No `host_permissions`, `tabs`, `scripting`, `webRequest` or remote-code permissions are requested.

One of the two content scripts runs in the page's own JavaScript world. It only reads data YouTube already holds in
memory (the player response, the page manager's data and the data behind the cards), and only when the isolated script
asks about the video being checked or about cards whose channel is not readable on the page, which it does only while
filtering is on. It posts plain values back, makes no requests and patches nothing on the page.

## Remote code

None. All JavaScript, the ONNX Runtime WebAssembly binary, the model weights and the topic knowledge base are inside
the package. CSP: `script-src 'self' 'wasm-unsafe-eval'; object-src 'self'`. `'wasm-unsafe-eval'` is required to
instantiate the bundled WebAssembly module; nothing is fetched or evaluated from a remote origin.

## Data usage disclosure

Data processed only on the device still counts as handled and must be disclosed, with a privacy policy (user data FAQ,
question 3). Since the July 1, 2026 policy update (enforced from August 1, 2026) all data collection must be disclosed
prominently, even when it is closely related to the single purpose.

- In the privacy practices form, tick **Website content** and nothing else. "Web history" was considered: the store
  describes it as the list of web pages a user has visited. The extension reads the address, title and details of a
  video in order to judge that video, and a tab remembers them until it is closed or reloaded; it writes no such list to
  disk and sends none anywhere. "Location" does not apply: it reads no language or region, and its transcript requests
  state the same ones for everyone. "User activity" means logging clicks, scrolling or keystrokes, which it does not do.
  (It reads channels' public names and handles, never comment authors or avatars.)
- Certify: not sold or transferred, not used for unrelated purposes, not used for creditworthiness.
- Link [PRIVACY.md](../PRIVACY.md) from a public URL on a site you control. It already contains the Limited Use
  statement the policy asks for.
- In-product disclosure and consent: built in. On first run Guestlist shows "Before Guestlist starts" (what it reads,
  where it is processed, what it asks YouTube for, what is stored, and that choosing **Start filtering** means agreeing)
  and reads, hides or holds nothing on YouTube until the user chooses it. Google's own documents disagree on whether a
  store-listing disclosure alone is enough, so both are provided: repeat the same points in the listing description.
- Storage worth mentioning in the listing: embeddings cached in IndexedDB are keyed by a hash of the text, never by
  video id; a topic being typed is held in `chrome.storage.session`, and when the popup closes it normally joins the
  topic list in `chrome.storage.local`; one flag (`focusfeed:active`, no data) is kept in YouTube's own site storage so
  the page can be hidden before it paints.

## Requests to YouTube

All of them go to `www.youtube.com` only, with `credentials: 'omit'` (no cookies, nothing that ties a request to the
user's account), a referrer reduced to the origin, a minimal client description, `redirect: 'manual'` (a redirect is
treated as a failure and is never followed to another host), and `cache: 'no-store'` (YouTube lets browsers keep a
channel's feed for 15 minutes; without this, Chrome writes it to its disk cache).

- **The opened video's own watch page**, as a fallback when YouTube's in-page data has not described the video within
  a few seconds. Always cookie-free, aborted after 5 seconds, and only for the video the user opened.
- **"Look closer when unsure"** (on by default, one switch in Advanced settings): for close calls only, the start of
  the transcript of the video the user opened, or the public RSS feed of a channel (for a feed card, or for the opened
  video's own channel).

The block screen's **topic suggestions** (off by default) add no requests: they are worked out on the device from the
evidence already read and the bundled knowledge base, and a topic is added only when the user taps it.

Design constraints that keep the lookups low-risk, all implemented:

- requested only when the extra evidence could change the decision; on the development corpus about 9 % of feed-card
  decisions and 12 % of watch-page decisions ask for one, and channel feeds are cached for the page;
- rate limited (a small token bucket per tab, transcripts and the opened video's lookups first), at most 30 channel
  feeds per 10 minutes across all tabs, and switched off for an hour in every tab after an HTTP 429 or 403 or three
  redirects in a row;
- transcripts are never requested for videos the user has not opened, and their text is never written to storage
  (numbers computed from it are in the embedding cache), never shown or exported. The last one stays in the tab's memory
  until another is asked for or the tab closes.

Deliberately **not** built, because the risk was judged high: looking up details of videos the user has not opened
through YouTube's player endpoint, and anything that needs minting attestation tokens or imitating another client.
Comments are never read: measured on real videos they added about one point of accuracy at best.

## Things reviewers and YouTube care about

- **Not an ad blocker.** Sponsored cards are left exactly as YouTube rendered them, in every mode, and ad requests are
  never touched. While a video is being checked or is blocked, the whole player is paused and hidden, an ad included. Do
  not describe the extension as blocking ads.
- **Name.** "X for YouTube™" is the accepted pattern, with the ™; "YouTube" must not lead the name or imply affiliation.
  The listing ends with the independence line and the trademark line the branding guidelines ask for.
- **Guestlist** replaced the first name, FocusFeed, on 2026-12-16: nine store listings already used that name, two of
  them YouTube filters, and the listing guidelines say to avoid titles similar to existing extensions. A search of the
  store and the web found no other extension called Guestlist; trademarks were not checked.
- **Licences.** The package carries `THIRD_PARTY_NOTICES.txt` (every bundled npm package), `ort/LICENSE` (ONNX Runtime,
  MIT), `ort/ThirdPartyNotices.txt` (the libraries compiled into it) and
  `models/Xenova/all-MiniLM-L6-v2/LICENSE` (Apache-2.0), all written by `npm run build`.
- **Not a downloader, not an engagement tool.** It never downloads media, likes, comments or subscribes.

## Publisher account

Checked 2026-12-16 against [Register your developer account](https://developer.chrome.com/docs/webstore/register),
[Set up your account](https://developer.chrome.com/docs/webstore/set-up-account),
[the review process](https://developer.chrome.com/docs/webstore/review-process) and
[the August 2026 review update](https://developer.chrome.com/blog/cws-review-updates-2026):

- Register yourself, with an email address you will keep: it cannot be changed once the account exists. There is a
  one-time fee of US$5, and 2-Step Verification must be on before anything can be published.
- Since August 2026 each publisher account can publish a limited number of extensions, two by default. One is enough
  here.
- Google says most reviews take a few days and some a few weeks, with a closer look at new developers and new
  extensions. After three weeks without an answer, contact developer support. Review times, slow earlier in 2026, were
  reported back to normal in August.
- The "Featured" badge is being retired, so do not plan around it.

## Before you submit

- [ ] Raise `version` in `package.json`: every upload needs a higher number than the one before, also one that only
      corrects a draft. The name, the summary and the icon in the package cannot be edited in the dashboard.
- [ ] Run `npm test`, `npm run test:e2e -- --youtube` and `node tests/e2e/evidence.live.mjs` on the exact build you
      upload.
- [ ] If the interface changed, take the store pictures again: `node scripts/store-pictures.mjs` writes them to
      `docs/store`. Screenshots are 1280×800; the 440×280 tile is optional, but extensions without one are shown after
      those that have it. The images in `docs/screenshots` come from automated test runs and include third-party video
      titles: do not use them in the store.
- [ ] Merge to `main` first: the listing links to the [privacy policy](https://github.com/kanmingxu00/focusfeed/blob/main/PRIVACY.md)
      there, and it must match what the extension does.
- [ ] Expect a longer first review: the package is about 53 MB unpacked and uses WebAssembly.
