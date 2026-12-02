# Track "fields": which watch-page fields matter, and how to turn them into text

Question: on the watch page, which free fields (title, channel, description, tags, category, chapters, hashtags)
carry signal, and what is the best small set of texts to embed?

All numbers are the development split (215 videos, 12 topics x 3 phrasings), watch tier unless stated, with the
shipping calibration unchanged (z-score against background titles minus the contrast penalty). Only the texts and
the way their scores are combined were varied.

## Recommendation

Embed four short texts per watch page (the first is the feed card's and can be reused from its cache):

| via | text | word pieces (median / max) |
| --- | --- | --- |
| title | `title — channel` | 19 / 43 |
| category | `Category: title — channel` (e.g. `Music: Nocturne Op. 9 No. 2 — Rousseau`) | ~22 |
| tags | `title — channel. tag1, tag2, …, hashtag words` (every tag, then hashtags split into words) | 81 / 210 |
| description | `title — channel. ` + first 600 characters of the raw description | 174 / 328 |

`score = max( s(title), max(s(category), s(tags), s(description)) − 0.5 )`

Chapters are not embedded. Nothing is stripped from the description. On a feed card only the first text exists, so
card-tier results are exactly today's.

| variant (watch tier) | embeddings | mAP | macroF1 | cvMacroF1 | rcvF1* | persona acc | wrongly shown | wrongly hidden |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| feed card (any recipe) | 1 | 87.0 | 76.9 | 73.8 | 74.9 | 96.5 | 6.1 | 22.7 |
| baseline: card + `title. 12 tags. description[0..300]` | 2 | 91.6 | 78.8 | 74.9 | 76.3 | 96.7 | 6.2 | 14.0 |
| **best.mjs** (handicap 0.5) | 4 (3 new) | 92.2 | 82.2 | 80.3 | 80.7 | 97.1 | 5.3 | 12.6 |
| same texts, plain max (handicap 0) | 4 | 92.2 | 83.5 | 81.9 | 82.1 | 97.4 | 5.2 | 13.6 |
| same without the category text | 3 | 91.9 | 82.2 | 81.0 | 80.9 | 97.2 | 5.4 | 13.0 |

*rcvF1 = the harness's cvMacroF1 procedure averaged over 40 random 6/6 topic splits instead of one (see "Noise").

Paired bootstrap over videos, best.mjs minus baseline: mAP +0.7 [−0.2, +1.7] (90% interval), macroF1 +3.6
[+2.1, +5.0]. The gain is mostly calibration and recall at a fixed threshold, not ranking: the baseline already ranks
well, but squeezing tags and description into one text dilutes each.

## What each field is worth

Add-one = feed card plus only that field's text; leave-one-out = recommended recipe minus that text
(`exp12-final-ablation.mjs`). Rescues/false matches are counted at the operating threshold over 510 positive and
7,125 negative (video, phrasing) pairs (`exp9-attribution.mjs`); the card text alone passes 74.7% of positives.

| field | coverage | add-one to card (mAP / macroF1) | leave-one-out (mAP / macroF1) | rescued positives : new false matches | verdict |
| --- | --- | --- | --- | --- | --- |
| channel name | 100% | title 83.0 / 72.4 → 87.0 / 76.9 (card tier) | – | – | essential; keep it in every text as the prefix |
| tags | 81% | +4.1 / +3.6 | −1.8 / −2.6 (P<0.01) | 37 : 12 | the most valuable watch field |
| description | 99.5% | +2.5 / +2.6 | −0.8 / −1.2 (P≈0.04) | 30 : 15 | second; use it raw |
| hashtags | 30% | +1.7 / +1.8 (as own text, exp1) | −0.7 / −1.0 (P≈0.01) | (inside tags text) | cheap; append to the tags |
| category | 100% | +1.5 / +0.8 | −0.3 / −0.7 (P≈0.04–0.10) | 11 : 4 | small on narrow topics, +2.7 AP on broad ones |
| chapters | 55% | +1.6 / +0.3 (exp1) | adding them: 0.0 / −0.1 | 13 : 6, only 2 unique | redundant; skip |
| game/music box | 0% in dev | – | – | – | untested |

## Findings on the recipe questions

1. **Several texts beat one composite.** Tags and description as separate texts beat merging them (merged: mAP −0.5,
   macroF1 −1.2, P=0.06). A single composite without a separate card text is worse still (mAP 88.8–90.0). Keeping the
   card text as its own embedding is worth 1.6–3 mAP.
2. **More than four texts hurts.** A chapters text, or a second description chunk [600..1200], or both (6 embeddings):
   mAP −0.2 to −0.6, macroF1 −0.1 to −1.2. Every extra text under a max is another chance for a false match.
3. **Prefix every extra text with `title — channel`.** A field on its own is noisy: tags alone as a second text +2.5
   mAP versus +3.4 with the title in front; chapters alone −1.4 versus +1.6; category alone −7.5 (!) versus +0.9.
   `title — channel` versus `title` as prefix is a wash (−0.4 / −0.2); no prefix costs macroF1 −1.2.
4. **Tags: all of them, one string.** 3 tags 89.1 mAP, 6 → 90.0, 12 → 90.4, 20 → 90.6, all → 90.8 (card + tags text).
   In the final recipe 12 instead of all costs −0.6 mAP / −0.9 macroF1 (P≈0.02). Scoring tags individually is bad:
   each alone 79.1 mAP (a lone generic tag such as "news" or "tutorial" matches anything); each as `title. tag`
   89.3 mAP for 9 embeddings; groups of four 89.7. Dropping tags that repeat the channel name: no change.
5. **Description: raw, about 600 characters.** 100 → 88.2, 200 → 89.2, 300 → 89.8, 500 → 90.0, 800 → 90.2, 1200 → 89.6
   mAP (card + description text). 300/600/1000 are indistinguishable in the final recipe; 600 is the default because it
   is the most that reliably fits a 256-piece window (157 pieces median; descriptions run 3.6 characters per piece
   because of links and emoji). Signal is spread out: [300..600] alone still adds +0.9 mAP, [600..900] +1.8, but
   chunking (max over 2–3 chunks) is no better than one text.
6. **Do not clean the description (negative result).** 40% of descriptions have a link in the first 100 characters, so
   I expected cleaning to help. It does not: stripping URLs −0.5 mAP / −0.6 macroF1; keeping only prose lines (no
   links, timestamps, promo words) −0.9 / −1.3 (P≈0.02), and at the threshold a prose-only text lets in more false
   matches (28) than it rescues (21). The "promotion" is topical: "Get a Free System Design PDF…",
   `hellointerview.com/youtube/uber`, `linktr.ee/pauldavidsguitar`, "TELEGRAM CHAT GROUP – Discuss Chinese learning".
   Channel boilerplate is effectively a description of the channel. Caveat: my prose filter is line-based and crude
   (it drops a whole paragraph when a link sits in it, e.g. the first paragraph of "Rust in 100 Seconds").
7. **Category: as a prefix on the short card text, not as a field of its own and not in the tag list.** On its own it
   is harmful (14 coarse classes; "Education" matches every "learn X" topic). As `Category: title — channel` it is
   neutral on ranking for the narrow dev topics (macroF1 +0.7 to +1.1, mAP ±0.3). The dev topics have no broad topic,
   which is where a category should matter, so `exp8-broad.mjs` builds broad pseudo-topics from unions of dev labels
   ("music" = piano ∪ guitar, "sports", "education", "technology", …; noisy negatives): mean AP 76.2 without the
   category text, 78.9 with it (music 65.7 → 74.5, sports 89.4 → 95.6, education 59.0 → 63.4). Appending the category
   to the tag list does nothing (74.9): two word pieces among a hundred are diluted.
8. **Chapters: joined or separate, they add nothing once tags and description are present.** Joined, as own text:
   +1.6 mAP over the card alone; each chapter on its own: 77.3 mAP (worse than the card); appended to tags or as a
   fifth text in the final recipe: 0.0 / −0.2 mAP. Raw descriptions usually contain the chapter list already.
9. **Field order inside a merged text does not matter** (tags first 91.6, description first 91.7 mAP) as long as
   nothing is truncated; if a single text must be used, put tags first so truncation eats the description.
10. **Aggregation: max.** Mean −1.6 mAP / −3.1 macroF1; blends of card and best-other, or max/mean mixes, are all
    worse or equal (`exp5-recipes.mjs`). Scores of the different text types are on the same scale already (negatives:
    mean −1.6 to −1.7, p99 2.5–2.9 for every text type, `exp4-distributions.mjs`), so no per-field offsets are needed.
11. **Watch handicap 0.5.** A max over more texts drifts upward: the best global threshold is 2.67 on cards but 3.13
    for the plain max over four texts, so one strictness setting would mean different things in the feed and on the
    watch page (macroF1 at the card threshold: 80.1). Subtracting 0.5 from the watch-only texts moves the watch
    optimum to 2.63 and gives 82.3 at the card threshold; 0.25 gives 82.2, 0.75 gives 81.9. Label-free cross-check
    (`exp11-drift.mjs`, 300 random knowledge-base topics): the upper tail (p95–p99.5) of "max of the three watch-only
    texts" sits 0.65–0.75 above the card score. The handicap also guarantees watch score ≥ card score, so opening a
    video never hides something the feed showed. If tiers get separate thresholds, use 0 (macroF1 83.5).

## Real failure cases (recommended recipe, threshold 2.63)

Most remaining errors are not field problems; they come through the card text or from what the topic anchor means.

False matches:
- "Efficient training of Spoken Spanish listening" (Kendra's Language School) → *Chinese language learning*, 3.94 via title. Sibling topics.
- "I Got My Fortune Told in Japan (Easy Spanish Vlog)" (Dreaming Spanish) → *Chinese language learning*, via description (card 0.96): boilerplate says "language learning" and the title says Japan.
- "Best 10 Altcoins To Invest In For 2027" (Altcoin Daily) → *personal finance*, via tags (card 2.68): tags say "invest".
- "XRP WILL CHANGE HISTORY ON DEC 11TH!!!!" (Crypto Sensei) → *personal finance*, via description (card −0.24).
- "I Cook Dinner But My Budget Doubles Every Day" (Joshua Weissman) → *personal finance*, via title ("budget").
- "Guitar Lesson 1 – Absolute Beginner? Start Here!" (Andy Guitar) → *programming tutorials*, via title ("lesson", "beginner").

Missed matches:
- "They wouldn't let me attempt their Spicy Challenge.." (Matt Stonie) → *mukbang*, −1.20: nothing on the page says mukbang; needs topic-side anchors.
- "Only 5m48s To Finish Montreal's Biggest Pizza Slice?!" (Katina Eats Kilos) → *mukbang*, −2.74.
- "The Real Reason NVIDIA's Board Folded", "Why Xbox is Dying" (ColdFusion) → *tech news*, 1.0–1.4, best text is the category one.
- "Rust in 100 Seconds" (Fireship) → *programming tutorials*: card −3.11, tags lift it to 2.20, still below 2.63.
- "I Tested Viral Clickbait Recipes" (Joshua Weissman) → *cooking*, 1.26 via description.

## Noise (read before comparing numbers)

- The quantized model is not deterministic across batches: the same text with a trailing space, embedded in a
  different batch, came back with cosine 0.9985. Thirty-three such texts moved the baseline's cvMacroF1 from 74.9 to
  76.2 with mAP and macroF1 unchanged. A single even/odd topic split with a knife-edge threshold is that fragile.
- I therefore report rcvF1 (40 random topic splits) and paired bootstrap intervals over videos next to cvMacroF1,
  and treat anything with an interval that spans zero as "no evidence".

## Open risks

- **Selection effect.** Dev positives were collected through topical searches and creators, so their tags and channel
  boilerplate are unusually on-topic and present (81% have tags). Expect a smaller gain on a random feed.
- **Handicap 0.5 is one constant tuned on dev** (flat between 0.25 and 0.5; cross-checked label-free at ≈0.7). It is
  in units of the current calibration's z-score and must be rescaled if the calibration changes.
- **Category** is within noise on narrow topics; the broad-topic evidence uses pseudo-labels with noisy negatives, and
  a broad phrase that equals a category name ("education") is partly circular. A wrong creator-chosen category
  (a "Try Not to Laugh" compilation filed under Gaming) can add a false match for broad topics.
- **Creator-written text cuts both ways**: of the 26 false matches the watch-only texts add, the description text
  passes 15 and the tags text 12 (they overlap). Tag stuffing and channel boilerplate about a neighbouring topic are
  the mechanism.
- **Truncation**: the shipped tokenizer config says 512 word pieces, not 256. The recipe stays under 256 anyway
  (4 of 215 description texts exceed it), so it behaves the same under either limit.
- **Not tested**: the game/music box (empty for all 215 videos), non-English pages, Shorts.
- The remaining errors (sibling topics, crypto vs personal finance, mukbang, tech news) need topic-side work; no
  choice of fields fixes them.

## Files

- `best.mjs` — the recommended scorer (`makeScorer`, `makeScorerWith(options)`, `buildTexts`, `combine`, `DEFAULTS`); prints the report table. `scorer.explain(video, phrase)` returns `{ score, via }` for debug labels.
- `lab.mjs` — shared helpers: field-to-text builders, aggregators, the compact runner, rcvF1, paired bootstrap.
- `exp1-contribution.mjs` add-one / leave-one-out per field · `exp2-description.mjs` length, cleaning, chunks ·
  `exp3-tags-chapters.mjs` tags, hashtags, chapters, category as text · `exp4-distributions.mjs` score scale per text type ·
  `exp5-recipes.mjs` composites and aggregators · `exp6-ablations.mjs`, `exp7-followups.mjs` one change at a time (handicap 0) ·
  `exp8-broad.mjs` category on broad pseudo-topics · `exp9-attribution.mjs` rescues, false matches, failure cases ·
  `exp10-final.mjs` threshold alignment · `exp11-drift.mjs` label-free drift of the max · `exp12-final-ablation.mjs` the definitive table ·
  `tokens.mjs` word-piece counts · `inspect.mjs`, `inspect2.mjs` field coverage and samples.
