# Guestlist — a topic filter for YouTube

> Don't quit YouTube. Decide what YouTube is allowed to show you.

Guestlist is a Chrome extension (Manifest V3) that turns YouTube into an intentional feed. You type, separated by
commas, the topics you want ("system design, piano performances, learn Mandarin") and the ones you never want
("crypto, mukbang"). Guestlist hides everything else on the home page, in search, in the sidebar, in subscriptions, on
channel pages and in the player itself.

Matching is semantic, not keyword-based, and runs **on your device** with a bundled, quantized `all-MiniLM-L6-v2`
model and a bundled knowledge base of 1,530 topics. There is no backend, no account, no API key and no telemetry.

| Topics | Advanced settings | Blocked video |
| --- | --- | --- |
| ![Topics](docs/screenshots/popup-topics.png) | ![Advanced settings](docs/screenshots/popup-advanced.png) | ![Blocked](docs/screenshots/youtube-blocked.png) |

## Install

Requirements: Node 22.18 or later (or 23.6+; some scripts and tests import TypeScript directly) and Chrome 116+. Building
on a Mac needs Apple silicon: the ONNX Runtime package used at build time no longer supports Intel Macs.

```bash
npm install
```

```bash
npm run build
```

`npm run build` first runs `scripts/fetch-assets.mjs`, which copies the ONNX Runtime WebAssembly binary out of
`node_modules`, downloads the model once from Hugging Face and the runtime's licence notices from GitHub (pinned
revisions, every file checked against a SHA-256) into `public/`, and writes the licences of everything bundled into
`THIRD_PARTY_NOTICES.txt`; then `scripts/build-kb.mjs`, which packages the topic knowledge base (`kb/kb.json`) with one
precomputed embedding per topic name. After that, everything is local. `npm install` also downloads Chrome for Testing
(about 300 MB, 600 MB on disk, into `~/.cache/puppeteer`) for the end-to-end tests; set `PUPPETEER_SKIP_DOWNLOAD=1` if
you only want to build. If npm skipped that download (npm 12 does by default), `npx puppeteer browsers install` makes up
for it.

Then load it: open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose
`.output/chrome-mv3`. On a Mac, press Cmd+Shift+. in that dialog to see the hidden `.output` folder. After a later build,
press the reload button on Guestlist's card there: restarting Chrome alone keeps the old background script running. For
development with hot reload: `npm run dev`.

## Using it

The popup is just the two lists, an on/off switch and a count of what was hidden today. Everything else is under
**Advanced settings** at the bottom of the popup (and of the options page), and none of it needs touching.

- **First run.** Guestlist explains what it reads and where it is processed, and touches nothing on YouTube until you
  choose **Start filtering**. Reload YouTube tabs that were open before you installed it: Chrome does not run a new
  extension in them.
- **Show me / Never show me.** Type topics separated by commas (or paste a list). Select a topic to see how it was
  understood ("Also matches: load balancing and caching, database scaling, …"). With at least one "Show me" topic,
  everything else is hidden. With only "Never show me" topics, everything is shown except those.
- **The block screen.** A video you open that does not match is held, with **Back to my feed**, **Allow this video**
  and **Always allow** for its channel.

Under **Advanced settings**:

- **Strictness.** How closely a video has to match. Stricter always hides more, in both modes.
- **Try a title.** Paste any title to see its score for every topic on both lists.
- **Hide Shorts.** Removes Shorts shelves, tabs and the Shorts player.
- **Suggest topics on the block screen** (off by default); see [Topic suggestions](#topic-suggestions).
- **Look closer when unsure** (on by default). For close calls, Guestlist may fetch a channel's public upload feed or
  the start of the opened video's transcript; see [What Guestlist reads](#what-guestlist-reads-and-why).
- **Debug mode** labels every card with its score and the topic and evidence behind it, and dims hidden cards instead
  of removing them. **Acceleration** (WebGPU, experimental) and clearing the **Embedding cache** are here too.
- **Overrides.** Always allow or always block a channel or a single video; the block screen's buttons add them.
  Overrides beat topics; a video override beats a channel override. A video several channels made together counts as its
  uploader's, and on the page of a channel that took part as that channel's. A music video uploaded to the label's
  channel (such as RihannaVEVO) counts as the artist's, under whose name YouTube shows it.

Sponsored cards and ads are left exactly as YouTube shows them: Guestlist is not an ad blocker.

## Show me and never show me: how the two lists combine

Both lists are scored the same way, on the same scale. Then:

- **only "never show me" topics**: a video is hidden when it matches one of them;
- **otherwise**: a video is shown when it matches a "show me" topic, **and** that match is stronger than its best
  "never show me" match. A tie goes to "never show me".

The obvious alternative, "a never-show match always wins", was measured and rejected. Never-show topics are usually
carve-outs right next to a show-me topic ("investing" but not "crypto"), and neighbouring topics always score a little
against each other: an absolute veto made the same useful blocks with three to seven times as many wrong ones, and a
safety margin on top of "wins ties" bought about one more useful block for every two wrong ones. Where extra evidence is
involved, the never-show list keeps its priority in another way: a channel or a transcript can raise a never-show
match far from the threshold, but never lower one, and never raise a show-me match there.

## Topic suggestions

Off by default (**Advanced settings → Suggest topics on the block screen**). With it on, when a video you open is
hidden only because it matches nothing on your "Show me" list, the block screen offers up to three named topics that
would show it, below its buttons. One tap adds one to "Show me". Nothing is ever added by itself.

<img src="docs/screenshots/youtube-blocked-suggestions.png" alt="The block screen offering two topics below its buttons, “music videos” and “lyric videos”" width="560">

- **Only named topics from the knowledge base**, never words picked out of titles: the topics whose names are nearest
  the video, and only those about as near as the nearest one ("budgeting", "Italian food", "retirement planning").
- **Each is checked like a typed topic.** It is offered only if adding it shows this video, judged on what has been
  read so far; with **Look closer when unsure** on, a topic whose score still hangs on the transcript is left out,
  since the transcript could lower it. It is never already on either list (other names for the same topic
  included), and never the same thing as one of your "never show me" topics ("Bitcoin" when you never want
  "crypto"). If looking closer later lifts a "never show me" topic above it, the video stays hidden: that list keeps
  the last word.
- **Namesakes.** A one-word name can belong to something else that the video is about: "Tesla" (the cars) for a film
  about Nikola Tesla, "Netflix" (the shows) for a talk on how Netflix's servers scale. Such a topic is offered only
  when the video also fits its related terms, not just its name. That catches many namesakes, not all: "Rust" (the
  programming language) is still offered for a video on removing rust from old tools, and "jazz" for a Utah Jazz
  game. Read a topic before you tap it.
- **Only for misses.** Nothing is offered for a video hidden by a "never show me" topic or an override, when you
  have only "never show me" topics, or when "Show me" is full (40 topics).
- **On the device, from what was already read.** Suggestions make no requests of their own.

Measured on the development set (`tests/classification/suggestions.test.ts`; the rules were tuned on these videos, so
the numbers are optimistic). 14 personas, each with its topics phrased three ways, judged the 215 development videos
as opened watch pages. A wanted video was hidden for matching nothing 55 times (25 distinct videos). Every time, at
least one topic was suggested (1.3 on average), and every suggestion would have shown its video. The price is that a
topic also shows other videos: accepting a suggestion also showed 1.6 unwanted videos out of the 215, on average (+0.8
points of "wrongly shown"), and brought back 2.2 wanted ones, this one included; 57 % of suggestions let in nothing
unwanted. Broad suggestions cost the most: "tech deals", offered for a video about a tech sell-off, let in 12. The
namesake check's bar was set on the same videos. Across all their hidden watch pages it removes 4 of the 360 (topic,
video) pairs offered, all four namesakes ("Netflix" three times for talks on Netflix's architecture, "cryptids" for a
list of crypto coins), and no suggestion of the right meaning. It leaves namesakes whose related terms fit the video
too: "wildfires" for a Fireship video, "cleaning" for a guitar video on clean and dirty tone, "anthropology" for one
about Anthropic. On 18 pages written while designing it, it keeps out "Tesla", "Netflix", "Swift", "Apple", "sumo" and
"Blender" where they mean something else, still offers "coffee", "fishing", "TypeScript", "Bitcoin" and three others
on pages about them, and misses "Rust", "jazz", "sharks", "nails", "React" and "Fallout". The same test has a held-out
half that has not been run yet.

## What Guestlist reads, and why

Every signal a page offers was measured on real videos before deciding whether to use it (see
[Accuracy](#accuracy)). In order of what they are worth:

| signal | where | used | what it is worth (development topics) |
| --- | --- | --- | --- |
| title and channel name | every card | always | the starting point: 88 mAP with the final scoring |
| related terms for the typed topic | knowledge base, curated lexicon | always | removing them costs 4–5 points of F1 |
| tags and hashtags | watch page | always | the most valuable free field: −2.4 F1 without them |
| description (first 600 characters) | watch page | always | −1.4 F1 without it |
| YouTube's category | watch page | always | worth nothing on narrow topics, +18 F1 on broad ones ("sports", "technology") |
| chapter titles | watch page | no | adds nothing |
| the channel's 15 latest upload titles | public RSS feed, one request per channel | close calls | the biggest gain on feed cards: −3.2 F1 without it; wrongly hidden 20.9 → 16.7 % |
| the start of the transcript | one request per opened video | close calls | a second opinion for watch pages near the threshold: −2.3 F1 without it |
| comments | one request per video | **no** | weak: ranked on their own they are worse than the title (83 vs 87 mAP), averaged in they do not help, and as a veto they hurt; the best narrow use found added 0.3 F1 once the transcript is used |

Comments looked promising and were tested hardest: they are noisy, often about something other than the video
("first!", jokes, the creator), and the one rule that helped a little (rescuing near misses) was fragile and wrong
mostly on neighbouring topics. They are never fetched.

The extra lookups are made only when a decision is close **and** the extra evidence could change it: about 9–10 % of
feed-card decisions and 12 % of watch-page decisions. They go to `www.youtube.com` without cookies, are rate limited
and back off for an hour if YouTube objects. Details: [PRIVACY.md](PRIVACY.md).

## How it decides

```
 typed topic ──▶ related terms (curated lexicon, else the knowledge base's exact entry, else a near-identical lexicon name)
                  "woodworking" ─▶ "woodworking: hand-cut dovetails", "woodworking: Paul Sellers", …

 video ──▶ texts: "title — channel"                                     (every card)
                  "category: title — channel", "… tags", "… description" (watch page)
       ──▶ score = cosine to the topic and its terms, corrected for
                    • how well the topic matches generic titles anyway   (ceiling)
                    • how many topics the text resembles at once         (crowd)
                    • how many related terms the topic has               (penalty)
       ──▶ close call?  feed card / title just under the threshold ─▶ channel uploads lift it (never lower it)
                        watch page within ±0.5 of the threshold     ─▶ transcript as a second opinion (either way)
       ──▶ show me / never show me resolution
```

- **One scale for every topic.** Raw cosine similarity is not comparable across topics: "piano performances" scores far
  higher against its videos than "system design" does against its own. Each cosine is therefore corrected by its two
  neighbourhoods (the "CSLS" idea from cross-lingual retrieval): an anchor that matches generic titles well is
  discounted, and so is a text that sits close to many of the 1,530 knowledge-base topics. Both corrections are
  centred, so a typical topic and an ordinary title are not corrected at all. Scores are in units of 0.1 cosine; the
  default threshold, 2.75, is passed by about 1 % of unrelated topic–video pairs.
- **Related terms** count only blended 60/40 with the typed topic itself, and topics with more terms pay a small
  penalty, so adding terms cannot simply add chances to match by accident. Knowledge-base terms are embedded in the
  context of the topic ("woodworking: Paul Sellers"). There is no fuzzy knowledge-base matching: a near miss would
  silently give a topic its neighbour's vocabulary.
- **Watch pages** take the best of the extra texts only if it beats the title by 0.3 (three more texts are three more
  chances to match by accident), so the feed and the watch page share one threshold.
- **Channel lift.** For a title just under the threshold: the mean of the channel's three best-matching recent uploads,
  less a bias for picking the best few, pulls the score half-way towards it, upwards only.
- **Transcript.** For a watch page near the threshold: the first 1,800 characters (three chunks, averaged) move the
  score by half their distance from a neutral point, either way.

Every constant is in [`src/engine/params.ts`](src/engine/params.ts) with where it came from. Most were derived without
labels, from how unrelated topic–video pairs score, and only then checked against the labelled videos.

**The knowledge base** (`kb/raw/*.json`, 32 domain files merged by `kb/build.mjs` into `kb/kb.json`) lists 1,530
topics people commonly type, each with other names for it and distinctive related terms. It was drafted for this
project by AI research agents and normalised by `npm run kb:build` (topics that appear in several domains are merged,
aliases shared between topics are dropped, entries with too few terms or examples are skipped); it is static data, not
something learned from users. The curated lexicon
(`src/engine/lexicon.ts`) covers 42 abstract topics where related terms matter most.

## Accuracy

Measured with the shipped engine, through the product's own flows (`tests/classification/corpus.test.ts`), at the
default strictness, on real YouTube videos:

- **development set**: 215 videos, 12 topics typed three ways each, 16 personas (whitelists and blacklists such as
  "investor, no crypto" or "blocklist only"), used while designing the scoring;
- **held-out set**: 11 further topics (woodworking, physics, chess, gaming vs. Fortnite, machine learning vs. AI news,
  …) and 10 personas, judged against all 413 videos. The held-out videos and their labels were not looked at until
  the design was frozen; the held-out topic names were visible in `eval/topics.json` throughout.

"Wrongly shown" is the share of videos that should have been hidden but were shown; "wrongly hidden" the reverse.
"Accuracy" counts every persona × video decision, most of which are easy hides, so read all three columns.

| held-out topics | accuracy | wrongly shown | wrongly hidden | lookups |
| --- | ---: | ---: | ---: | ---: |
| feed card | 97.1 % | 6.3 % | 24.8 % | — |
| feed card, looking closer | 97.1 % | 6.3 % | 20.5 % | 10.4 % |
| watch page | 97.6 % | 4.6 % | 13.0 % | — |
| watch page, looking closer | 97.7 % | 4.8 % | 13.0 % | 12.5 % |

| development topics | accuracy | wrongly shown | wrongly hidden | lookups |
| --- | ---: | ---: | ---: | ---: |
| feed card | 97.0 % | 4.3 % | 20.9 % | — |
| feed card, looking closer | 97.3 % | 3.7 % | 16.7 % | 9.4 % |
| watch page | 97.7 % | 3.2 % | 11.5 % | — |
| watch page, looking closer | 98.3 % | 2.7 % | 8.0 % | 11.5 % |

For comparison, the first version's scorer (title, description and tags, thresholds tuned on the same labels, which
flatters it) reached 96.7 % / 6.6 % / 24.5 % on held-out feed cards and 96.9 % / 6.4 % / 18.7 % on held-out watch
pages. On watch pages the redesign cut wrongly shown videos from 6.4 % to 4.6 % and wrongly hidden ones from 18.7 % to
13.0 %.

How to read this honestly:

- **Feed cards are the hard part.** A title and a channel name are thin evidence: on feed cards one in four to one in
  five videos you would want is hidden. Looking closer at the channel recovers some of them; opening a video recovers
  more.
- **Feed and player can disagree.** Of the videos the feed shows, 3.5 % (development) to 5.4 % (held out) are hidden
  once opened, because the watch page knows more. This is the cost of judging cards without fetching anything per
  video.
- **The labels are not hand-made.** Every video was labelled for every topic by three independent AI labellers
  working from written topic definitions and the watch-page metadata, combined by majority vote. They were not
  checked by a person. The labellers saw the same fields the watch page uses, which may flatter the watch-page rows.
- **Known weak spots.** Genre topics ("tech news", "tech commentary") stay weak in every setting (F1 around 57).
  Broad one-word topics ("music", "food") rank well but would need a lower threshold. Topics the knowledge base and
  lexicon do not know lose about 4–6 points of F1 (most topics people type are in the knowledge base).

The full method, every experiment and its independent verification are in [`eval/`](eval/README.md) and
`eval/experiments/` (see `REPORTS.md` and `integrate-robustness/PIPELINE.md`).

## Architecture

```
 youtube.com tab                                   extension
┌────────────────────────────────────┐   ┌─────────────────────────────────────────────────┐
│ content script (isolated world)    │   │ service worker          offscreen document      │
│  • hides cards until judged        │──▶│  • stateless router ──▶ • supervised Web Worker  │
│  • guards player, miniplayer,      │   │  • settings, stats       • Transformers.js       │
│    clips, live pages, trailers     │◀──│  • recreates offscreen   • ONNX Runtime (WASM,   │
│  • look-closer lookups (cookie-    │   │    document on demand      optional WebGPU)      │
│    free, rate limited)             │   │                          • knowledge base         │
│ page-world bridge (pull-only)      │   │                          • IndexedDB vector cache │
│  • reads YouTube's in-page data    │   └─────────────────────────────────────────────────┘
└────────────────────────────────────┘
```

- **Engine (`src/engine`)** knows nothing about YouTube or Chrome: `VideoMeta` + settings in, verdicts out.
  `classifier.ts` (overrides, scoring, resolution, which evidence could still change a verdict, and the block
  screen's topic suggestions), `scoring.ts` and `params.ts` (the maths and its constants), `topic-model.ts` (how a
  typed topic is understood), `kb.ts` (knowledge base: exact lookup, nearest topics and crowding), `resolution.ts`
  (the two lists), `embedding-service.ts` (memory → in-flight
  de-duplication → IndexedDB → batched model). Cached vectors are keyed by a hash of the text only.
- **Inference (`src/inference`, `src/entrypoints/offscreen`)** runs in a Web Worker inside an offscreen document: off
  every page's main thread and, unlike the service worker, not suspended when idle. A supervisor recreates the worker
  if it crashes or stops answering.
- **YouTube (`src/youtube`, `src/entrypoints/youtube*.ts`)**: `feed-filter.ts` (cards, batched, re-checked when
  YouTube recycles them, pauses endless loading when everything is hidden), `watch-guard.ts` (holds playback until the
  video is judged; fails closed for that one video, never for all of YouTube), `evidence.ts` / `gather.ts` (the
  look-closer lookups), `page-bridge.ts`, `youtube-bridge.content.ts` and `card-channels.ts` (read-only access to
  YouTube's in-page data, only while filtering is on: the open video's details, and the channel of cards that do not
  show it in a readable way, such as Shorts, the cards beside a video and those on a channel's own page).

## Tests

```bash
npm test
```

Unit tests (engine maths and orchestration, resolution, knowledge base, caches, overrides, extraction, the feed
filter, the watch guard, topic suggestions, the lookups and their limits, settings and the UI helpers) and, when the
evaluation corpus is present, the accuracy tests above (`tests/classification`: the filter itself, and the topic
suggestions). The corpus is not in the repository: it is other people's YouTube content
(titles, descriptions, comments, transcripts), so the accuracy tests skip on a fresh clone. Rebuilding one takes the
whole pipeline: `npm run collect-corpus` (read the warning at the top of the script first: about 1,800 automated
requests to YouTube), then `node eval/make-label-batches.mjs`, a labelling step that writes
`eval/corpus/label-out/*.json` (here three AI labellers per batch; any labeller works), `node eval/merge-labels.mjs`,
`node eval/prepare.mjs --holdout-dir <dir>`, `node scripts/collect-transcripts.mjs` and `node
eval/add-transcripts.mjs`. The accuracy tests also need `npm run build` (for `public/kb`); the held-out test needs
`FOCUSFEED_HOLDOUT_DIR`. A new collection will not reproduce the numbers above exactly.

```bash
npm run test:e2e -- --youtube
```

Loads the built extension into Chrome for Testing and checks, inside the packaged extension: only the first-run
disclosure is shown until it is accepted, the model loads under the extension CSP, verdicts come back through service
worker → offscreen → worker, everything keeps working after the service worker is stopped and restarted, the UI renders
(the popup's main screen holds only the topics, the rest is under Advanced settings), and the extension pages, the
offscreen document and the inference worker make no external requests (the service worker is not observed). On live
YouTube: nothing is read, hidden or held before consent; on-topic search results are shown and off-topic ones hidden,
sponsored cards stay visible, and endless loading pauses; a blocked direct link is blocked with playback held, and no
message about the sidebar covers the block screen; with suggestions on, the block screen offers topics, and tapping one
adds it and releases the video; an allowed video actually plays; in-page navigation is re-checked in both directions; a
close call fetches the transcript; no close-call lookup is made with "look closer" off; blocklist-only mode; an opened
playlist keeps all its videos, and the pause of the feed before does not follow to it; "Play all" on a channel's page
and a playlist started without naming a video are held like any other video; an always-allowed or always-blocked channel
is shown or hidden as a whole on its own pages, also after moving between channels without a page load, on its Playlists
tab when it was typed by name, and beside a video; a music video on the label's channel counts as the artist's; and
Shorts.
`node tests/e2e/evidence.live.mjs` checks the three anonymous requests against live YouTube with the extension's exact
options.

```bash
npm run typecheck
```

## Production build and Chrome Web Store

```bash
npm run zip
```

produces `.output/guestlist-<version>-chrome.zip`. See [docs/store-listing.md](docs/store-listing.md) for everything the
store's dashboard asks for, [docs/chrome-web-store.md](docs/chrome-web-store.md) for the policies behind it, and
[PRIVACY.md](PRIVACY.md) for the privacy policy. All executable code ships in the package: scripts, the
WebAssembly runtime, the model and the knowledge base. The CSP is `script-src 'self' 'wasm-unsafe-eval'` with no
remote origins.

## Limitations

- **English-centric.** `all-MiniLM-L6-v2` and the knowledge base handle other languages only partially.
- **YouTube changes.** Card selectors live in `src/youtube/selectors.ts` and `style.css` (a unit test keeps them in
  sync); the page bridge reads YouTube's in-page data structures. A new card type appears unfiltered until its
  selector is added; if the in-page data changes, opened videos fall back to a cookie-free fetch of their own page.
- Only `www.youtube.com`: not `m.youtube.com`, YouTube Music, or players embedded on other sites. Playlist pages you
  open yourself are not filtered row by row, but a disallowed video from one is still blocked when it plays.
- **Endless feeds.** With a strict whitelist the home feed can run dry; after 30 hidden items in a row Guestlist stops
  loading more and says so.
- **Channel overrides go by what YouTube reveals.** Shorts outside their channel's own page carry only the channel's
  "UC…" id, so an override typed as a name or an @handle misses them there. Cards of official artist channels give the
  name and the id but no @handle, so there one typed as an @handle counts only where it is the name without its spaces
  (@TaylorSwift); some other cards show only the @handle, so one typed as a "UC…" id can miss those. A joint video's
  card says "A and B", which a typed name does not match. The block screen's **Always allow** saves every id and handle
  the page gives, which holds in all these places. Old channel links (/c/… and /user/…) are not taken: the name in them
  appears nowhere else. The automatic "… - Topic" channels have no handle, and their own pages are not recognised.
- **The large rotating banner** on pages such as Gaming and Music shows several videos in turn, so it cannot be judged as
  one: with a "Show me" list it is hidden, with only a "Never show me" list it stays.
- A "show" on a channel's Playlists tab links to no video, so it cannot be judged: with a "Show me" list it is hidden,
  with only a "Never show me" list it stays, whatever is chosen for the channel.
- **Fail-closed.** A video that cannot be checked is not played ("Couldn't check this video", with Try again). If the
  model itself cannot run, feed cards stay hidden and, after a few failed attempts, the page says so with Try again;
  switch Guestlist off from the toolbar to use YouTube unfiltered.
- WebGPU is optional and off by default; for a model this small it is not meaningfully faster than WASM.

## Project layout

```
src/engine/        classification engine (no DOM, no chrome.*)
src/inference/     Transformers.js embedder + worker
src/shared/        settings, messages, drafts, stats
src/youtube/       DOM extraction, feed filter, watch guard, lookups, block screen
src/ui/            React + Tailwind popup/options
src/entrypoints/   background, offscreen, content scripts, popup, options (WXT)
kb/                topic knowledge base (source) and its build
eval/              evaluation harness, experiments and reports
tests/             unit, classification (real model, real videos), e2e (real Chrome)
scripts/           asset fetching, knowledge-base packaging, corpus collection
```

Storage keys, element ids and this repository still say `focusfeed`, the project's first name. Keep the storage keys:
renaming them would lose what people have saved.

## Third-party

- [Transformers.js](https://github.com/huggingface/transformers.js) — Apache-2.0.
- [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) — MIT.
- [`all-MiniLM-L6-v2`](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2) (ONNX export by Xenova) — Apache-2.0.
- [React](https://react.dev) — MIT.

Guestlist's own code is released under the [MIT licence](LICENSE). The model and the libraries above keep their own
licences. The model weights are downloaded at build time (pinned revision) and the ONNX Runtime binary is copied from
the `onnxruntime-web` npm package; neither is stored in this repository, but both are included in the built extension,
together with `THIRD_PARTY_NOTICES.txt` and their licence files.

Guestlist is an independent project, not affiliated with or endorsed by YouTube or Google. YouTube is a trademark of
Google LLC.
