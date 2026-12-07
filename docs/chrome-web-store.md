# Chrome Web Store submission notes

Build the upload with `npm run zip` → `.output/focusfeed-<version>-chrome.zip`.

These notes reflect the store policies as researched on 2026-11-30 (see "What changed in 2026" below). Re-read the
current Program Policies before submitting; they change.

## Single purpose

Filter YouTube by topic: show only videos that match topics the user wants, and hide videos that match topics the
user never wants.

## Permission justifications

| Permission | Why |
| --- | --- |
| `storage` | Saves the user's topics, overrides, preferences and local show/hide counters. |
| `offscreen` | Hosts the Web Worker that runs the bundled on-device embedding model, off the page's main thread and independent of service-worker suspension (reason: `WORKERS`). |
| Content scripts on `*://www.youtube.com/*` | Read video titles and metadata on the page and hide or block videos that do not match. No other sites are touched. |

No `host_permissions`, `tabs`, `scripting`, `webRequest` or remote-code permissions are requested.

One of the two content scripts runs in the page's own JavaScript world. It only reads data YouTube already holds in
memory (the player response and the page manager's data), and only when the isolated script asks about the video being
checked, which it does only while filtering is on. It posts plain values back, makes no requests and patches nothing on
the page.

## Remote code

None. All JavaScript, the ONNX Runtime WebAssembly binary, the model weights and the topic knowledge base are inside
the package. CSP: `script-src 'self' 'wasm-unsafe-eval'; object-src 'self'`. `'wasm-unsafe-eval'` is required to
instantiate the bundled WebAssembly module; nothing is fetched or evaluated from a remote origin.

## Data usage disclosure

What changed in 2026: since the July 1, 2026 policy update (enforced from August 1, 2026), processing page content
**locally** counts as handling user data and must be disclosed, with a privacy policy, even when nothing is transmitted.

- In the privacy practices form, tick **Website content**. Nothing else applies: no personally identifiable
  information, no authentication data, no location, no web history. (FocusFeed does not read comment authors,
  handles or avatars at all.)
- Certify: not sold or transferred, not used for unrelated purposes, not used for creditworthiness.
- Link [PRIVACY.md](../PRIVACY.md) from a public URL on a site you control. It already contains the Limited Use
  statement the policy asks for.
- In-product disclosure and consent: built in. On first run FocusFeed shows "Before FocusFeed starts" (what it reads,
  where it is processed, the optional lookups, what is stored) and reads, hides or holds nothing on YouTube until the
  user chooses **Start filtering**. Google's own documents disagree on whether a store-listing disclosure alone is
  enough, so both are provided: repeat the same points in the listing description.
- Storage worth mentioning in the listing: embeddings cached in IndexedDB are keyed by a hash of the text, never by
  video id; half-typed topics live in `chrome.storage.session` only; one flag (`focusfeed:active`, no data) is kept in
  YouTube's own site storage so the page can be hidden before it paints.

## Requests to YouTube

All of them go to `www.youtube.com` only, with `credentials: 'omit'` (no cookies, nothing that ties a request to the
user's account), a referrer reduced to the origin, a minimal client description, and `redirect: 'manual'` (a redirect
is treated as a failure and is never followed to another host).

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
- transcripts are never requested for videos the user has not opened, never written to storage, never shown or
  exported (the start of the open video's transcript is held in memory while it is open).

Deliberately **not** built, because the risk was judged high: looking up details of videos the user has not opened
through YouTube's player endpoint, and anything that needs minting attestation tokens or imitating another client.
Comments are never read: measured on real videos they added about one point of accuracy at best.

## Things reviewers and YouTube care about

- **Not an ad blocker.** Sponsored cards are left exactly as YouTube rendered them, in every mode; player ads and ad
  requests are never touched. Do not describe the extension as blocking ads.
- **Name.** "X for YouTube" is the accepted pattern; "YouTube" must not lead the name or imply affiliation. Say in the
  listing that the project is independent and not affiliated with YouTube or Google.
- **"FocusFeed" is already taken** (checked 2026-12-06). Several store listings use the name, two of them YouTube
  filters by other developers: [FocusFeed — Quiet YouTube](https://chromewebstore.google.com/detail/focusfeed-%E2%80%94-quiet-youtube/mpkmkmaklmnflneklenkndpjmfiionhn)
  (a word filter for the feed, close to this extension's purpose) and
  [FocusFeed - Block YouTube Recommendations & Shorts](https://chromewebstore.google.com/detail/pendhjahnpicgjdlchacmneijhmhfojn).
  Publish under a distinct name.
- **Licences.** The package carries `THIRD_PARTY_NOTICES.txt` (every bundled npm package), `ort/LICENSE` (ONNX Runtime,
  MIT) and `models/Xenova/all-MiniLM-L6-v2/LICENSE` (Apache-2.0), all written by `npm run build`.
- **Not a downloader, not an engagement tool.** It never downloads media, likes, comments or subscribes.

## Publisher account

Checked 2026-12-06 against [Register your developer account](https://developer.chrome.com/docs/webstore/register),
[the review process](https://developer.chrome.com/docs/webstore/review-process) and
[the August 2026 review update](https://developer.chrome.com/blog/cws-review-updates-2026):

- Register yourself, with an email address you will keep: it cannot be changed once the account exists.
  Registration is open only in listed countries and has a one-time fee; the official page does not state the amount
  (third-party guides report US$5).
- Since August 2026 each publisher account can publish a limited number of extensions, two by default. One is enough
  here.
- Google says review usually takes a few days and can take a few weeks; new developers, new extensions and large
  packages take longer. Review times, slow earlier in 2026, were reported back to normal in August.
- The "Featured" badge is being retired, so do not plan around it.

## Before you submit

- [ ] Choose a name that is not already in the store (see above) and use it everywhere, the manifest included.
- [ ] Bump `version` in `package.json`.
- [x] Contact in `PRIVACY.md` (GitHub issues). Its public URL for the listing:
      <https://github.com/kanmingxu00/focusfeed/blob/main/PRIVACY.md>. Use a dedicated email instead if you prefer.
- [ ] End the listing description with: "FocusFeed is an independent project, not affiliated with or endorsed by
      YouTube or Google." 
- [ ] Take your own store screenshots (1280×800) and a 440×280 promo tile. The images in `docs/screenshots` come from
      automated test runs and include third-party video titles.
- [ ] Run `npm test`, `npm run test:e2e -- --youtube` and `node tests/e2e/evidence.live.mjs` on the exact build you
      upload.
- [ ] Expect a longer first review: the package is about 52 MB unpacked and uses WebAssembly.
