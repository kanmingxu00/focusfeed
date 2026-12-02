# Channel track — using the creator on feed cards

Question: how much does knowing the creator help on feed cards, and how should it be used?

## Answer in one paragraph

It helps, and by a clear margin on cards: **mAP 87.0 → 90.6, macroF1 76.9 → 81.0, cvMacroF1 73.8 → 80.1,
persona accuracy 96.5 → 97.1, wrongly hidden 22.7 → 16.1** (wrongly shown 6.1 → 5.7). That closes about three
quarters of the card-to-watch gap in ranking and in wrongly-hidden videos, and card+channel beats the baseline watch
tier on F1. The form matters more than the profile details: the channel must be a **one-sided lift** — it may raise a
title's score towards the channel's score, never lower it, and never replace it.

```
u_i = shipping title score of the i-th recent upload's title        (up to 15 uploads, the video itself excluded)
c   = mean of the 3 largest u_i                                     (channel profile)
s   = max(b, (b + c) / 2)                                           (b = shipping score of the card)
```

At a threshold τ a hidden card is shown only when `c − τ ≥ τ − b`: **the channel's surplus must cover the title's
deficit**. That one sentence is also the debug label ("matched guitar via channel Paul Davids: 'The EVOLUTION of the
Electric Guitar Solo'").

## Results (development split; harness numbers, `node eval/experiments/channel/variants.mjs`)

`cvAll` is my own lower-variance version of the headline: the same "threshold from one half of the topics, applied to
the other half", averaged over all 462 balanced splits instead of the single even/odd split (the single split moves by
±2 points when one threshold candidate changes). I selected on cvAll and report both.

| variant | tier | mAP | macroF1 | cvMacroF1 | cvAll | persona acc | wrongly shown | wrongly hidden |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| baseline | card | 87.0 | 76.9 | 73.8 | 74.8 | 96.5 | 6.1 | 22.7 |
| baseline | watch | 91.6 | 78.8 | 74.9 | 75.9 | 96.7 | 6.2 | 14.0 |
| **lift: max(b, (b + top3)/2), 15 uploads** | card+channel | **90.6** | **81.0** | **80.1** | **79.3** | **97.1** | 5.7 | 16.1 |
| **same** | watch+channel | 92.8 | 80.8 | 78.8 | 78.7 | 96.9 | 6.3 | 13.2 |
| lift, top1 (best single upload) | card+channel | 90.9 | 80.6 | 79.1 | 78.8 | 97.1 | 6.0 | 14.9 |
| lift, top5 | card+channel | 90.3 | 80.7 | 79.8 | 79.3 | – | – | – |
| lift, mean of all uploads | card+channel | 88.3 | 76.9 | 75.2 | 74.8 | 96.4 | 6.4 | 23.0 |
| lift, true centroid of title vectors | card+channel | 90.4 | 80.4 | 76.5 | 78.3 | – | – | – |
| lift, 15 titles concatenated (1 embedding) | card+channel | 90.1 | 79.7 | 75.0 | 77.5 | 97.1 | 5.7 | 18.3 |
| lift, uploads as title + description | card+channel | 90.3 | 80.7 | 78.3 | 79.0 | 97.0 | 6.1 | 15.4 |
| lift, only 5 uploads | card+channel | 89.3 | 79.2 | 78.0 | 77.4 | 96.9 | 5.8 | 19.0 |
| lift, weight 0.3 | card+channel | 89.5 | 79.8 | 78.8 | 78.6 | 96.8 | 6.0 | 15.2 |
| lift, weight 0.7 | card+channel | 91.0 | 80.7 | 78.9 | 79.0 | 97.2 | 6.1 | 12.8 |
| channel as proof: max(b, top3) | card+channel | 88.9 | 79.1 | 77.5 | 77.5 | 96.7 | 7.1 | 11.3 |
| linear: b + 0.5·mean(uploads) | card+channel | 89.2 | 77.4 | 73.2 | 74.2 | 96.8 | 6.6 | 15.4 |
| linear: b + 0.5·top3 | card+channel | 90.0 | 78.5 | 73.1 | 75.6 | 97.1 | 6.1 | 14.5 |
| penalty only: b + 0.5·min(0, top3 − 1) | card+channel | 87.5 | 76.2 | 73.8 | 73.6 | – | – | – |
| channelSelf only: max(b, title + own feed description) | card+channel | 88.2 | 77.0 | 74.9 | 74.8 | 96.6 | 6.0 | 20.6 |
| lift + channelSelf | card+channel | 90.6 | 80.8 | 77.7 | 79.0 | 96.9 | 6.2 | 17.8 |
| title only, channel name removed | card | 83.0 | 72.4 | 71.3 | – | – | – | – |
| channel profile alone (top3, no title) | card+channel | 81.5 | 74.0 | 74.0 | – | – | – | – |

Paired bootstrap over videos (300 resamples), lift − baseline: card **mAP +3.6 [90% interval 2.0, 5.3], macroF1 +4.6
[2.5, 6.8]**, lift ahead in 100% of resamples; watch mAP +1.2 [0.3, 2.3], macroF1 +2.3 [1.0, 4.1]. Persona accuracy
improves on both halves on cards (A 96.5 → 97.4, B 96.5 → 96.8); on the watch page it is A +0.4, B 0.0, i.e. noise.

## The sub-questions

**Channel profile.** Top-k of the per-upload scores works; anything that averages over *all* uploads does not (mean,
median: no gain in lift form), because most channels are mixed and many on-topic titles are individually unrecognisable
("Agh, Google Made It Worse!"). k = 1…5 are indistinguishable (cvAll 78.3–79.5); I ship k = 3 because the maximum of 15
noisy scores is the most upward-biased choice and three uploads make the debug label a pattern rather than a fluke. A
true vector centroid and a single concatenated-titles embedding are close behind (and concatenation is not cheaper: one
256-token input costs about the same as fifteen 15-token ones, and it loses the per-upload explanation).

**Titles vs titles + descriptions.** No gain (card 81.0 vs 80.7 macroF1, watch 80.8 vs 80.4), and RSS descriptions are
mostly sponsor links and newsletter boilerplate. Titles only.

**How many uploads.** Gains grow steadily: n = 1 → mAP 87.7, 3 → 88.1, 5 → 89.3, 8 → 90.1, 10 → 90.2, 15 → 90.6
(macroF1 77.7, 78.2, 79.2, 79.8, 80.2, 81.0). Five uploads give about half the benefit. Use all 15 the feed returns.

**Blending.** One-sided beats two-sided, and a partial lift beats proof:
- Linear blends improve ranking (mAP +2 to +3) but not cross-topic calibration (cvAll 74.2–75.6 vs 74.8): they add the
  channel's noise to every negative and push strong topics up more than weak ones.
- Penalising off-topic channels hurts (cvAll 73.6): an on-topic video from a general channel is exactly what the user
  wants to keep.
- "Channel as proof" (weight 1) is worse than the half-way lift on mAP (88.9 vs 90.6) and wrongly shown (7.1 vs 5.7).
  Direct test of "a cooking channel can post a vlog" (first phrasing, τ = 3.06): among videos whose channel profile
  passes the threshold for a topic, 131 are on-topic and 40 are off-topic. The lift shows 124 of the 131 and only 7 of
  the 40; proof would show all 40. Correctly held back, for example: "don't let AI rob you" (Hussein Nasser, system
  design: title −2.18, channel 5.62 → 1.72), "Try Not to Laugh Part 1 Clean" (mukbang channel), "It's Collapsing… -
  Tech News November 22" (Paul's Hardware, system design).
- Weight is flat between 0.3 and 0.7. Floors ("lift only if b ≥ 0") and caps (+3) change nothing measurable, so there
  are none.

**channelSelf.** The feed description is exactly the first 300 characters of the watch-page description (101 of 101
videos checked). On the 101 videos that have it, scoring "title. feed description" as a second text takes mAP from 79.9
to 84.0, against 85.8 for the watch page (which also has tags): about 70% of the watch-page gain. But once the channel
lift is applied it adds nothing (subset mAP 91.7 → 92.0; full-set macroF1 81.0 → 80.8, persona 97.1 → 96.9). It is off
by default (`CHANNEL.useSelf`). Note also that only 47% of dev videos are in their channel's feed, and home-feed
recommendations are often older than 15 uploads.

**How often does channel evidence change a decision, and in which direction?**
- Persona decisions (card, cross-validated parameters): **113 of 10,194 change (1.1%)**. Hidden → shown: 66 correct,
  19 wrong. Shown → hidden: 21 correct, 7 wrong. 77% of the changes are right.
- Topic decisions (video × topic phrasing), each scorer at its own best threshold (2.67 → 3.06): 72 of 7,635 change
  (0.9%): 27 on-topic videos rescued, 9 off-topic pulled in, 27 false shows removed, 9 on-topic lost (the last two
  come from the threshold moving up by 0.4).
- At the baseline's threshold the lift alone only adds shows: 40 correct, 42 wrong (macroF1 76.9 → 79.5). The benefit
  is realised fully only if the default threshold moves up with it. Lifted scores are better than title-only scores at
  every threshold from 2.4 to 3.6 (e.g. τ 3.0: 80.9 vs 75.1; τ 3.4: 77.8 vs 71.7).
- Watch page: 85 persona decisions change (0.8%); hidden → shown 21 correct / 22 wrong, shown → hidden 32 correct / 10
  wrong.

**How much of the card → watch gap does it close?** mAP 78% ((90.6 − 87.0) / (91.6 − 87.0)); wrongly hidden 76%
((22.7 − 16.1) / (22.7 − 14.0)). On macroF1, cvMacroF1 and persona accuracy card+channel is *above* the baseline watch
tier (81.0 vs 78.8, 80.1 vs 74.9, 97.1 vs 96.7). On the watch page itself the lift is worth little (see above):
apply it when the profile is already cached, do not fetch for it.

**Does the fetch have to happen for every card?** No. The lift can only flip a topic when `τ − δ ≤ b < τ`. With
δ = 2.5 every flip on dev is preserved (47 correct, 17 wrong) and the feed is needed for 8.7% of (card, topic) pairs;
per persona that is roughly 9% (δ = 2) to 22% (δ = 3) of cards, before the per-channel cache.

**Is it tied to today's scorer?** No: on raw cosine ("title — channel", no calibration) the same lift gives mAP 83.8 →
89.4, macroF1 74.1 → 79.7, cvMacroF1 73.2 → 79.4. It should stack on whatever base scorer the bake-off picks, provided
uploads are scored with the same function as the card.

## Real failure cases

Rescued by the channel (hidden by title alone):
- [mukbang] "beginners vs. pros doing the FIRE noodles challenge" — teabang (title 1.12, channel 9.54 → 5.33)
- [system design] "How Netflix Scales to Millions of Users (Deep Dive)" — yasharhabibimedia (1.26, 7.16 → 4.21)
- [guitar] "This Amp Tries The Impossible (and almost succeeds)" — Paul Davids (2.54, 6.76 → 4.65)
- [programming] "Learn React With This ONE Project" — Tech With Tim (2.23, 4.14 → 3.18)

Wrongly pulled in by the channel:
- [learn Spanish] "Watch "Happy Chinese" with Language Player!…" — Chinese Zero to Hero (title 2.66, channel 4.65 → 3.66).
  The title scorer already half-confuses the two languages; the channel profile inherits the confusion and tips it.
- [cooking] "ASMR MUKBANG BLACK BEAN FIRE NOODLES & CHICKEN NUGGETS" — Zach Choi (2.46, 4.34 → 3.40), via an upload titled
  "would you eat this? #asmr #cooking (#recipe in des…".
- [piano performances] "Guitar Instrumental of Popular Songs 2026" — Kyla Dilova (3.00, 3.35 → 3.18).

Still missed with the channel fetched:
- [guitar] "How to Use a Talk Box" — JustinGuitar (title −0.93, channel 5.88 → 2.48): the half-way lift is not enough.
- [cooking] "I Tested Viral Clickbait Recipes" — Joshua Weissman (−0.12, 4.07 → 1.97).
- [basketball] "This Comeback Should Have Been Impossible", "There May Never Be Another GOAT" — JxmyHighroller.
- [mukbang] "Eating Happy Meals in my car... until i'm Happy", "The Erling Haaland Diet Challenge" — Matt Stonie
  (channel profile only 0.77): the title scorer cannot recognise *any* of his uploads as mukbang, so the profile is
  blind too. Same for tech news ("The Real Reason NVIDIA's Board Folded" — ColdFusion, channel 1.60).
- [programming] "Rust in 100 Seconds" — Fireship (title −3.11, channel 0.56).

Lost to the higher threshold: [tech news] "AI Tech Layoffs Explained by ex-Meta Principal Engineer" — Kun Chen (2.96),
"Agh, Google Made It Worse!" — TechLinked (2.93). tech-news F1 falls (43 → 33 on cards) even though its AP rises
(68.0 → 70.1): its positives sit just above the old threshold and get no channel help.

## Open risks

1. **Corpus composition favours channels.** 72 of 215 videos were collected per creator from hand-picked topical
   channels, and 34 channels contribute 2–5 videos each. Measured separately (measurement only), the lift still helps
   query-collected videos (mAP 89.7 → 92.2, macroF1 77.9 → 82.8) as well as creator-collected ones (82.9 → 88.1,
   73.3 → 78.8), but a real home feed has more generalist channels, where the lift is simply inactive.
2. **It inherits the title scorer's blind spots and amplifies its confusions.** No help for mukbang or tech news;
   a whole confusable channel can be pulled in (Chinese lessons under "learn Spanish"). A better base scorer fixes both.
3. **Selection on dev.** Roughly 150 variants were tried on 12 topics. The recommended one sits in a flat region
   (k 1–5, weight 0.3–0.7) and transfers to a second base scorer, but the bootstrap does not cover topic sampling.
4. **Threshold coupling.** The best global threshold rises by about 0.4; cards whose channel was not fetched are then
   judged slightly more strictly on title alone (title-only macroF1 76.9 at 2.67, 75.2 at 3.06).
5. **Top-k is biased upwards**: 87% of all (video, topic) scores rise, by 0.9 on average, almost all far below any
   threshold. Harmless for decisions; a debug label should mention the channel only when the lift crossed the threshold.
6. **Staleness and drift**: the profile is the channel's latest uploads at fetch time, not at the video's upload time.
   Non-English upload titles get erratic scores (a Persian CSS tutorial is in the top 3 for "system design").
7. **Blocklists**: the lift applies to "never show me" topics too, so an ambiguous upload from a creator known for a
   blocked topic gets hidden (21 correct, 7 wrong on dev). That is the intended reading, but it is a behaviour change.

## Files

- `best.mjs` — the recommendation (`makeScorer`, `makeChannelModel` with `explain`, `CHANNEL` defaults); prints the report.
- `variants.mjs` — the results table above through `report()`.
- `analysis.mjs` — flips, persona halves, bootstrap, source breakdown, fetch gating (`--watch` for the watch tier).
- `explore1…6.mjs` — the exploration in order: profile shapes, distributions and per-topic effects, blend shapes,
  the lift family (k, n, weight, descriptions, centroid), channelSelf and guards, prior-vs-proof and transfer.
  `explore4.mjs` reads the shipping lexicon directly to score a vector centroid; nothing else leaves `eval/lib`.
- `features.mjs`, `evalkit.mjs` — shared feature extraction and measurement helpers.
