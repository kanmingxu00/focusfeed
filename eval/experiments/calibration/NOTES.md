# Calibration track — making scores comparable across topics

Question: with the topic representation held fixed (the baseline's anchors: phrase + lexicon starter terms,
`max(name, 0.6·bestTerm + 0.4·name)`, max over the video's texts), which normalisation lets ONE threshold work for
every topic?

## Short answer

1. **Topic-side z-scoring does nothing.** Every topic has almost the same background distribution (mean cosine
   0.04–0.12, sd 0.06–0.12 against any background), so `z` is nearly an affine map of raw cosine. Baseline, raw
   cosine, bigger backgrounds, robust statistics, tail quantiles and percentiles are all within noise of each other
   (card split-averaged cvMacroF1 71–75; baseline 74.4, raw cosine 74.1). The contrast penalty is worth +1 mAP and
   0 on calibration.
2. **What a topic's threshold really depends on is how high its true positives score**, and background statistics do
   not know that. Raw-cosine thresholds needed per phrase range from 0.16 ("mukbang") to 0.44 ("spanish lessons");
   correlation with background mean: 0.07, with background sd: 0.2–0.4, with the mean of the topic's 10 nearest
   background titles: 0.60, with the sd over the actual feed: 0.82.
3. **Recommended (static, cold start): CSLS local scaling.** `s − ½·ceiling(anchor) − ½·crowd(video)`, where
   `ceiling` = mean of the anchor's 10 nearest background titles and `crowd` = mean of the video text's 10 nearest
   KB topic names. No extra embeddings. Card: cvMacroF1 73.8 → 77.6, wrongly hidden 22.7 → 20.5, wrongly shown
   6.1 → 5.1. Watch: cvMacroF1 74.9 → 83.0, oracle gap 11.6 → 7.9. The card gain is modest (see "How sure").
4. **Biggest lever found (online, optional): take the ceiling from titles the user has actually been shown.**
   Same formula, top-10 over static titles ∪ feed titles. Card cvMacroF1 80.8, watch 85.1, oracle gap 9.5 → 5.4 and
   11.6 → 5.2, card wrongly hidden 22.7 → 14.5. It degrades to the static scorer on an empty feed, but has a
   transition risk when some topics are present in the feed and others are not (below).
5. **Competing-label rules against the KB hurt** unless softened to exactly the `crowd` term above. Margin against
   the best rival costs 3–13 mAP points, and still 3–7 with neighbours excluded.
6. **The in-sample oracle gap overstates miscalibration.** Choosing each topic's threshold on half of the videos and
   testing on the other half ("honest" per-topic thresholds) beats the global threshold by only 1.1 (card) / 4.8
   (watch) points for the baseline, 2.5 / 1.9 for static CSLS and −1.2 / −0.2 for the online ceiling. Most of the
   9–11 point gap is the oracle fitting ~13 positives. What remains after this track is ranking error
   (tech-news, mukbang, programming), which is a representation problem.

## How it was measured

- Harness metrics unchanged (`mAP`, `macroF1`, `cvMacroF1`, `oracleF1`), `gap = oracleF1 − macroF1`.
- `splitF1`: cvMacroF1 averaged over all 924 ways to split the 12 topics 6/6 (the harness uses one split; its value
  moves by ±5 points depending on the split, see the `±sd` column of the scripts). Variants are compared **paired**
  over those splits (`Δsplit`, and the share of splits won).
- Persona metrics for the sweep use the harness's cross-validation on a grid scaled to each scorer's own units
  (`evalkit.mjs`), because the default grid assumes z-score units. `best.mjs` rescales its score so the harness
  default grid applies directly; the numbers quoted for baseline and `best.mjs` are from `report()`.
- Nothing reads labels inside a scorer. Scripts named "online" use the unlabeled evaluation videos as the feed.
  Scripts named "online-sim" / "MIXED" additionally use labels **only to construct a simulated feed** (how many
  on-topic videos it contains); they are robustness analyses, not candidates.

## Results (development split)

`splitF1` is the number to compare; differences under ~1.5 are noise.

| variant | card mAP | macroF1 | cvF1 | oracle | gap | splitF1 | watch mAP | macroF1 | cvF1 | oracle | gap | splitF1 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| raw cosine, name only | 83.8 | 74.1 | 73.2 | 82.7 | 8.6 | 72.6 | 89.3 | 78.3 | 77.1 | 87.8 | 9.5 | 76.2 |
| raw cosine (baseline anchors) | 86.0 | 76.2 | 73.3 | 85.0 | 8.8 | 74.1 | 91.0 | 79.6 | 76.8 | 89.1 | 9.5 | 77.3 |
| z vs 123 reference titles | 86.0 | 75.8 | 74.8 | 85.0 | 9.2 | 74.5 | 91.1 | 77.9 | 75.9 | 89.6 | 11.7 | 75.1 |
| **baseline** = z ref + contrast 0.5 | 87.0 | 76.9 | 73.8 | 86.4 | 9.5 | 74.4 | 91.6 | 78.8 | 74.9 | 90.4 | 11.6 | 75.5 |
| z vs 12.4k KB example titles | 86.2 | 73.9 | 68.5 | 85.0 | 11.1 | 71.0 | 91.1 | 78.4 | 75.1 | 89.6 | 11.2 | 75.7 |
| z vs 1.5k KB titles (1 per topic) | 86.1 | 75.1 | 69.7 | 85.1 | 10.0 | 72.6 | 91.1 | 79.5 | 76.0 | 89.5 | 10.0 | 77.5 |
| z vs 12.4k KB titles + contrast | 87.0 | 76.0 | 75.0 | 86.1 | 10.1 | 73.0 | 91.6 | 78.6 | 75.4 | 90.4 | 11.8 | 76.4 |
| centre only (s − mean) | 86.2 | 76.1 | 74.0 | 85.1 | 9.1 | 73.7 | 91.2 | 80.2 | 76.6 | 89.5 | 9.3 | 77.2 |
| scale only (s / sd) | 85.8 | 76.3 | 74.3 | 84.4 | 8.1 | 74.6 | 90.8 | 80.3 | 77.8 | 89.0 | 8.7 | 78.1 |
| robust z (median, IQR), 12.4k | 86.1 | 73.6 | 70.6 | 85.0 | 11.4 | 71.0 | 91.0 | 76.9 | 70.5 | 89.5 | 12.7 | 74.4 |
| tail scale (s−q99)/(q99.9−q99), 12.4k | 86.1 | 75.5 | 73.2 | 85.3 | 9.8 | 72.1 | 91.4 | 79.6 | 78.0 | 90.1 | 10.5 | 77.4 |
| percentile among 12.4k titles (−log10 tail share) | 86.2 | 75.8 | 70.7 | 85.2 | 9.4 | 72.5 | 91.4 | 79.2 | 78.3 | 89.9 | 10.8 | 77.2 |
| percentile among 123 titles | 84.4 | 73.3 | 72.5 | 82.3 | 9.0 | 71.0 | 89.4 | 77.4 | 75.0 | 84.8 | 7.4 | 75.5 |
| video-side z only (cohort = 1,530 KB names) | 86.7 | 75.6 | 72.1 | 86.5 | 10.9 | 73.0 | 91.6 | 78.3 | 74.7 | 90.4 | 12.1 | 75.2 |
| S-norm (z topic + z video)/2 | 86.9 | 77.7 | 74.6 | 86.7 | 9.1 | 75.3 | 91.8 | 80.3 | 78.0 | 90.8 | 10.6 | 77.5 |
| AS-norm, top-200 both sides | 87.2 | 77.2 | 72.1 | 87.4 | 10.2 | 74.6 | 92.3 | 82.0 | 82.1 | 90.9 | 8.9 | 79.6 |
| AS-norm, top-50 both sides | 87.0 | 76.8 | 76.5 | 87.3 | 10.5 | 74.1 | 92.2 | 81.7 | 81.5 | 91.0 | 9.3 | 79.1 |
| ZT-norm (z topic, then z over KB topics per video) | 86.2 | 75.1 | 71.9 | 86.3 | 11.3 | 72.2 | 90.8 | 77.6 | 76.8 | 89.7 | 12.1 | 74.2 |
| double centring | 86.5 | 75.4 | 72.4 | 86.6 | 11.2 | 73.0 | 91.7 | 78.6 | 76.5 | 90.9 | 12.3 | 75.8 |
| CSLS K=10, 12.4k titles / KB names | 88.1 | 78.8 | 76.5 | 87.4 | 8.6 | 76.4 | 92.0 | 82.4 | 81.6 | 90.6 | 8.3 | 80.6 |
| **CSLS K=10, 1.5k titles / KB names (`best.mjs`)** | **88.1** | **78.8** | **77.6** | **87.6** | **8.8** | **76.1** | **92.0** | **83.0** | **83.0** | **90.9** | **7.9** | **81.2** |
| margin vs best KB rival, z-space, no exclusion | 74.1 | 66.5 | 64.4 | 75.6 | 9.1 | 64.5 | 78.5 | 69.3 | 67.8 | 79.1 | 9.8 | 66.8 |
| margin vs best KB rival, z-space, neighbours ≥0.5 excluded | 79.6 | 71.4 | 69.1 | 79.8 | 8.4 | 69.7 | 84.0 | 75.7 | 73.4 | 83.8 | 8.1 | 74.2 |
| margin vs best KB rival, raw, neighbours ≥0.5 excluded | 83.1 | 74.4 | 69.8 | 82.8 | 8.4 | 72.1 | 87.2 | 78.9 | 78.1 | 86.3 | 7.4 | 77.7 |
| margin vs mean of top-5 rivals, z, excl. 0.5 | 84.0 | 75.5 | 72.5 | 84.2 | 8.7 | 73.6 | 87.8 | 79.7 | 76.0 | 87.0 | 7.3 | 78.2 |
| softmax over rivals, z, T=1, excl. 0.5 | 85.0 | 75.4 | 73.1 | 85.3 | 9.9 | 73.3 | 89.2 | 77.8 | 75.9 | 88.4 | 10.6 | 75.0 |
| softmax over rivals, raw, T=0.05, excl. 0.5 | 86.1 | 75.8 | 71.7 | 86.0 | 10.2 | 73.6 | 90.6 | 80.6 | 75.8 | 89.7 | 9.2 | 78.4 |
| rank among rivals, z, excl. 0.5 | 86.9 | 76.6 | 72.4 | 86.5 | 9.9 | 73.9 | 91.6 | 80.0 | 77.0 | 89.8 | 9.8 | 77.4 |
| z − 0.5·max(0, best rival − z), excl. 0.5 | 84.5 | 74.7 | 73.8 | 84.5 | 9.7 | 72.1 | 89.2 | 78.3 | 78.3 | 88.1 | 9.7 | 76.1 |
| online: z vs the evaluation videos | 86.1 | 80.3 | 75.8 | 85.3 | 5.1 | 78.5 | 91.0 | 83.4 | 82.2 | 89.7 | 6.3 | 82.9 |
| **online: CSLS with ceiling over static ∪ feed titles** | 88.2 | 82.4 | 80.8 | 87.8 | 5.4 | 81.1 | 91.9 | 85.4 | 85.1 | 90.6 | 5.2 | 84.9 |

Persona view (`report()`, harness default grid):

| scorer | card acc | wrongly shown | wrongly hidden | watch acc | wrongly shown | wrongly hidden |
| --- | --- | --- | --- | --- | --- | --- |
| baseline | 96.5 | 6.1 | 22.7 | 96.7 | 6.2 | 14.0 |
| static CSLS (`best.mjs`) | 96.9 | 5.1 | 20.5 | 97.2 | 5.4 | 12.0 |
| online ceiling | 97.0 | 5.1 | 14.5 | 97.5 | 4.0 | 13.2 |

Both persona halves agree for static CSLS (sweep grid: card A 96.5 → 96.8, B 96.1 → 96.9; watch A 96.4 → 97.1,
B 96.8 → 97.4).

## Why the z-score does not calibrate

`diagnose.mjs` prints, per phrase, where positives and negatives sit in raw cosine and every label-free statistic of
the anchor. Background mean and sd barely move between topics, while the positives move a lot:

| phrase | positives (q25–median) | negatives q99 | background mean / sd |
| --- | --- | --- | --- |
| spanish lessons | 0.55–0.62 | 0.32 | 0.09 / 0.09 |
| piano performances | 0.50–0.53 | 0.32 | 0.08 / 0.09 |
| system design | 0.22–0.40 | 0.20 | 0.06 / 0.06 |
| tech commentary | 0.22–0.29 | 0.32 | 0.12 / 0.12 |
| mukbang | 0.10–0.23 | 0.23 | 0.09 / 0.07 |

A z-score cannot tell "spanish lessons" (needs ~0.44) from "tech commentary" (needs ~0.27). The hard negatives are
siblings ("Learn Chinese…" scores 0.45 against "learn Spanish"), and generic background titles never contain them.

## What CSLS does, term by term (`csls-decomp.mjs`, `round5.mjs`)

Paired Δ splitF1 vs baseline, card / watch:

| change | card | watch |
| --- | --- | --- |
| final: W = 0.5 both, K = 10 | +1.7 | +5.6 |
| video-side term only (no ceiling) | +0.7 | +3.8 |
| topic-side term only (no crowd) | +0.0 | +3.2 |
| W = 0.25 / 0.75 / 1.0 | +1.6 / +1.9 / −0.8 | +4.0 / +5.0 / +1.0 |
| K = 5 / 20 / 40 | +2.2 / +1.5 / +1.1 | +5.4 / +5.0 / +4.6 |
| ceiling from all 12.4k KB titles | +2.0 | +5.0 |
| ceiling from the 123 reference titles, K = 3 | +2.5 | +5.6 |
| ceiling from KB names instead of titles | +1.5 | +3.6 |
| ceiling over titles ∪ KB names ∪ aliases | +3.4 | +6.7 |
| video cohort 500 names (K=3) / 200 (K=2) / 100 (K=1) | +1.5 / +2.0 / +0.8 | +4.0 / +3.1 / +0.9 |
| cohorts quantised to int8 | +1.9 | +5.7 |
| crowd without the topic's KB neighbours, rho 0.7 / 0.6 / 0.5 | +2.8 / +3.3 / +2.1 | +6.9 / +6.6 / +5.1 |
| CSLS divided by the anchor's background sd | +1.5 | +4.1 |
| CSLS plus the baseline's contrast penalty | +1.8 | +4.7 |
| ratio forms s/√(rT·rV), s/((rT+rV)/2) | +2.6 / +2.7 | +4.7 / +5.0 |

The configuration sits on a plateau (W 0.25–0.75, K 5–40, any title background). The `crowd` term is a soft
competing-label rule: "is the user's topic within reach of this text's ten best KB topics?". It also raises card mAP
by 2 points. It matters most on the watch tier because tag-stuffed texts are close to everything (hubs).
Excluding the topic's own KB neighbours from the cohort, and adding KB aliases to the ceiling background, each add
about +1 on both tiers; that is under the noise bar and each costs a parameter or 2.7 MB of vectors, so neither is
in `best.mjs`.

## How sure

- Watch tier: solid. +5.6 splitF1 (93% of splits), +8.1 harness cvMacroF1, leave-one-topic-out F1 75.8 → 82.4,
  better on 8 topics, worse on 3.
- Card tier: small. +1.7 splitF1 (72% of splits), +3.8 harness cvMacroF1, leave-one-topic-out 76.6 → 77.4,
  better on 5 topics, worse on 4 (system-design 82.6 → 71.2, programming 56.7 → 48.3; tech-news 43.2 → 57.5,
  cooking 80.0 → 88.2). The sign is consistent across tiers, persona halves and every nearby setting, but on cards
  alone this would not clear the 1.5-point bar with confidence.
- Online ceiling: +6.8 card / +9.3 watch splitF1, wins 100% of splits, leave-one-topic-out 81.1 / 84.8. The gain is
  real on this corpus; the corpus is, however, unusually rich in on-topic and sibling videos (170 of 215 videos are
  positive for some development topic).

## The online ceiling and its failure modes (`round2.mjs`, `round3.mjs`, `round4.mjs`)

Why it works: the static ceiling comes from synthetic KB titles, which rarely contain the topic's own words. Real
titles do. Static vs feed ceilings (name anchor): "learn Spanish" 0.31 vs 0.61, "piano recitals" 0.39 vs 0.51,
"system design" 0.30 vs 0.42, "cooking" 0.44 vs 0.38, "eating shows" 0.38 vs 0.34.

| simulated feed (card / watch splitF1) | card | watch |
| --- | --- | --- |
| static only | 76.1 | 81.2 |
| feed contains 0 on-topic videos for the scored topic | 77.3 | 81.5 |
| 1 / 3 / 6 on-topic videos | 77.6 / 79.1 / 80.1 | 83.0 / 84.1 / 85.0 |
| the real feed (≈7% on-topic per topic) | 81.1 | 84.9 |
| negatives thinned to 1 in 5 (≈27% on-topic) | 81.4 | 84.8 |
| scored video left out of its own feed | 81.1 | 84.9 |
| feed made of card texts while scoring watch texts | – | 84.9 |
| MIXED: some topics present, the others absent (5 ways) | 75.2–78.4 | 79.5–82.7 |

- Monotone in the amount of on-topic content and never below static when every topic is in the same state.
- **Transition risk.** When some topics are warm and others cold, their ceilings differ by about 0.1 cosine for a
  reason that has nothing to do with the topics, and one threshold fits worse: card splitF1 75.2–78.4 (static 76.1)
  and, in one of five mixed configurations, persona accuracy 95.2 (baseline 96.3). Adding a constant +0.10 to the
  static titles' cosines before taking the top 10 narrows this (mixed 76.0–78.6, persona 96.6–96.8) and costs 1.3
  when everything is warm. That constant is tuned on this corpus and is not in `best.mjs`.
- **The tuned threshold moves** between regimes: 3.38 (static) vs 2.67 (online) on cards. Shipping online means
  re-centring the default strictness by about −0.5 to −0.7.
- Online **z-scoring** is the wrong online design: all of its gain comes from on-topic videos inflating the sd
  (median/IQR version: −0.7 vs baseline). It gives 0 gain at 0% on-topic, +3.5 to +3.7 at 2–20%, +1.6 at 40% and
  −0.8 at 60%, where persona accuracy drops to 94.7. The top-K ceiling does not have this dependence on prevalence.

## Real failure cases (card tier, first phrasing, each scorer at its own global threshold)

Still wrong after calibration (ranking problems; no threshold fixes these):
- "system design", hidden by all: "you won't forget how postgres works after this — Hussein Nasser",
  "How Netflix Scales to Millions of Users (Deep Dive) — yasharhabibimedia".
- "mukbang", hidden by all: "Eating Happy Meals in my car... until i'm Happy — Matt Stonie",
  "KOREAN FIRE NOODLE CHALLENGE! w/ our DAD — SIS vs BRO".
- "tech news", hidden by all: "Why Xbox is Dying — ColdFusion", "Scaling Slop — The PrimeTime".
- "programming tutorials", hidden by all: "Rust in 100 Seconds — Fireship"; shown by all:
  "Guitar Lesson 1 - Absolute Beginner? Start Here! [Free 10 Day Starter Course] — Andy Guitar" (the word "tutorials").
- "basketball", hidden by all: "There May Never Be Another GOAT — JxmyHighroller".

Fixed by static CSLS:
- "Spanish language learning" no longer shows "Learn Chinese in 5 Hours (for Beginners) - HSK Level 1 …",
  "Python for Beginners - Learn Coding with Python in 1 Hour — Programming with Mosh" (4 of 7 sibling errors fixed;
  the online ceiling fixes all 7).
- "tech news" now shows "Finally AI is making new Jobs — The PrimeTime" and
  "Why Big Tech Is Incompatible with Democracy | Bruno Giussani | TED".
- "cooking" no longer shows "ASMR MUKBANG | Fried Chicken, Triple Cheeseburger, …  — Zach Choi".

Introduced by static CSLS:
- "mukbang" now shows "Python for Beginners - Learn Coding with Python in 1 Hour — Programming with Mosh" (3.89 vs
  threshold 3.38). "mukbang" has the lowest ceiling of all phrases (0.27) because the model barely knows the word,
  and a low ceiling lifts every score for that topic.
- "tech news" now shows "Tom Lee: "Big Week for BTC & ETH! Something REALLY MASSIVE Is Coming" — Crypto Nutshell".
- "cooking" now hides "Easy Sourdough Starter Guide: Just Flour & Water! — Natashas Kitchen" (3.26).
- "piano performances" now shows "I Can't Believe How Good He is at Guitar [Tommy Emmanuel] — Paul Davids".

Introduced by the online ceiling:
- "personal finance" shows crypto videos ("Most People Aren't Ready for What Crypto Does Next. — Altcoin Daily"),
  "cooking" shows mukbang ("Eating Happy Meals in my car... — Matt Stonie"): topics whose real positives score low
  get a lower bar, and their siblings come in.

## Open risks

1. A low ceiling means either "abstract topic" (lowering the bar is right) or "the model does not understand the
   phrase" (lowering the bar lets noise in: "mukbang"). The static scorer cannot tell them apart.
2. The static ceiling depends on KB coverage and on synthetic titles. A shipped sample of a few thousand real
   YouTube titles would probably move the static scorer most of the way to the online one; not testable offline here.
3. Online ceiling: transition between cold and warm topics, threshold re-centring, and dependence on window size
   (the simulation corresponds to a window of ~215 videos with K = 10; K = 5–20 gives 80.7–81.5 on cards). Needs a
   check on real feeds before it is on by default.
4. The development corpus is dense in sibling topics by construction. `crowd` helps exactly there. On a feed with
   few siblings the static gain is likely nearer the card-tier figure than the watch-tier one.
5. All thresholds here are tuned on 12 topics. The static threshold is nearly tier-independent (3.38 card,
   3.50 watch; the baseline's are 2.67 and 2.80), which is a small practical advantage for a single strictness slider.
6. The topic representation was held fixed. With richer anchors (KB terms, example titles) the ceiling and crowd
   terms should be re-checked, because more anchors change how often the max fires.

## Files

- `best.mjs` — recommended scorer (`makeScorer`, static) and `makeOnlineScorer`; prints both `report()` tables.
- `common.mjs`, `evalkit.mjs`, `variants.mjs`, `sweep.mjs` — shared context, metrics (splitF1, paired), every
  normalisation in the table. `node eval/experiments/calibration/sweep.mjs '^(A|B)'` etc.
- `csls-decomp.mjs`, `round2.mjs`, `round5.mjs` — CSLS ablations; `round2.mjs`, `round3.mjs`, `round4.mjs` — online
  variants and feed simulations; `diagnose.mjs` — per-phrase statistics; `final-compare.mjs [card|watch] [--cases]`
  — leave-one-topic-out, honest gap, failure cases.
- `baseline-anchors.json` (+ `snapshot.mjs`) — snapshot of the shipping lexicon and reference corpus, so the
  baseline's anchors can be used without importing from `src/`.
