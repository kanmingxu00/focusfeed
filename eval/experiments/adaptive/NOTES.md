# Track "adaptive" — can the classifier improve itself from the unlabeled videos it sees?

## Short answer

| Idea | Verdict |
| --- | --- |
| Online calibration (per-topic mean/std from the feed, alone or blended) | **Do not ship.** The gain on the benchmark is an artefact of every topic being equally common in it. In a feed dominated by one topic it cuts that topic's recall from 75% to 41%. |
| Prototype refinement (confident matches become extra anchors) | **Not now.** Ranking improves (+1.2 mAP) but the score scale moves, sibling topics bleed into each other, and at an unchanged strictness it is a wash (+0.3 card, -1.3 watch). |
| Channel memory (shrink toward the channel's earlier scores) | No measurable effect on cvMacroF1 (+0.1 card, -0.5 watch). |
| **Neighbour smoothing** (pull a score toward the mean score of the most similar cards seen earlier) | **Ship, low risk, modest gain.** +1.8 card / +2.5 watch cvMacroF1 with half the videos as memory, never negative in any stress feed, works at an unchanged threshold, cold start is exactly today's behaviour. |

`best.mjs` implements neighbour smoothing as a wrapper around any base scorer.

## Protocol

- **Split-half** (`protocol.mjs`): shuffle the 215 development videos, the scorer may *remember* one half (title, channel —
  never labels), it is evaluated on the other half, both ways, seeds 1–10 → 20 folds. Every variant sees the same folds,
  so deltas are paired. Reported: mean Δ vs the static baseline, standard error over folds, share of folds that improved.
  Folds reuse the same 215 videos, so the standard errors are optimistic; I treat < 1.5 points as noise unless it
  repeats across tiers and feeds.
- **Fixed threshold** (`fixed.mjs`): the variant is cut at the *baseline's* best threshold of the fold — "the feature
  ships and the strictness slider does not move". This matters: some mechanisms only look good once the threshold is re-tuned.
- **Feed scenarios** (`scenarios.mjs`). The development half is a flattering feed: 12 topics, each ≈ 7% of it. Real feeds
  are not like that, so each mechanism was also run on: `topicAbsent` (nothing on the topic was ever seen),
  `halfTopicsAbsent` / `unevenFeed` (topics present at 0%, 33% or 100% of their natural rate in the same feed),
  `offTopicOnly` (only videos with no development label, ≈ 17 per fold), `heavy30/50` (every topic is 30/50% of its own
  feed) and a **dominant topic** (one topic is 40% of the feed). Scenario builders read labels to shape the feed; the scorers never do.
- The memory is always feed cards (`title — channel`) with card-tier scores, also when the scored video is on a watch
  page, because that is what the extension has for almost everything it sees.
- `lib.mjs` with no options reproduces the baseline exactly (87.0 / 76.9 / 73.8 card; `check-baseline.mjs`).
  `static.json` is a snapshot of the lexicon and reference corpus (`snapshot-static.mjs`) so nothing imports from `src/`.

Split-half reference (mean of 20 folds, ~107 test videos): card mAP 87.7, cvMacroF1 73.4; watch 91.8, 75.2.

## Results

Δ cvMacroF1 vs the static baseline, card / watch, 20 split-half folds. "fixed τ" = Δ macro-F1 at the baseline's threshold.

| variant | natural feed | uneven feed | topic absent | fixed τ (natural) | notes |
| --- | --- | --- | --- | --- | --- |
| online feed stats (mean+std from the feed) | **+3.6 / +4.6** | **-3.1 / -2.9** | +1.5 / +3.6 | n/a (rescales) | half topics absent: -2.4 / -3.5; 5 videos seen: -11.6 / -12.9 |
| online pool (reference ∪ feed) | +2.7 / +3.9 | +0.5 / +0.1 | +1.3 / +2.2 | -2.7 / -1.0 | dominant topic: recall 75 → 67 (card), 82 → 72 (watch) |
| online pool, sigma-clipped (drop z ≥ 2) | -1.8 / -1.5 | -1.6 / -0.4 | -1.1 / -1.2 | | removing the on-topic tail removes the gain |
| online feed, lower-half ("left") stats | +0.1 / +1.2 | -1.6 / -0.8 | | | off-topic-only feed: -4.1 / -3.8 |
| static control: 510 KB example titles as background | -0.9 / -1.3 | (same) | (same) | | a bigger static background is not the answer either |
| online proto (5 anchors, conf 3.7, ≥ 2, weight 0.5) | +2.8 / +2.6 | +1.0 / +1.0 | -0.1 / -0.2 | +0.3 / -1.3 | mAP +1.2 / +0.7; conf 3.0 with topic absent: -2.3 / -1.4 |
| online proto, Rocchio centroid (max / avg) | +1.5 / +1.5, +1.6 / +2.3 | +1.0 / +0.6, +1.3 / +0.7 | +0.2 / -0.1 | | |
| online channel memory (α 1, κ 2) | +0.1 / -0.5 | +0.8 / +0.3 | +0.1 / +0.4 | | mAP +1.1 / +0.3 |
| **online neighbour smoothing (k 5, cos ≥ 0.5, α 0.5)** | **+1.8 / +2.5** | **+1.3 / +0.3** | **+1.8 / +2.5** | **+1.5 / +1.7** | mAP +0.8 / +0.7; fixed-τ win rate 100% of folds |
| online proto + neighbour smoothing | +4.0 / +3.9 | +1.4 / +1.7 | +1.7 / +2.5 | +2.2 / +1.1 | inherits proto's problems |

Neighbour smoothing, more detail:

| measurement | card | watch |
| --- | --- | --- |
| transductive `report()` (memory = the same 215 videos minus the scored one): mAP / macroF1 / cvMacroF1 | 88.2 / 79.4 / 77.1 (baseline 87.0 / 76.9 / 73.8) | 92.4 / 82.4 / 80.9 (baseline 91.6 / 78.8 / 74.9) |
| … persona accuracy / wrongly shown / wrongly hidden | 97.0 / 5.8 / 19.5 (baseline 96.5 / 6.1 / 22.7) | 97.0 / 7.1 / 14.1 (baseline 96.7 / 6.2 / 14.0) |
| split-half persona accuracy (natural), both persona halves | 96.7 vs 96.5 (A 96.6, B 96.8) | 97.1 vs 96.7 (A 97.1, B 97.0) |
| split-half wrongly hidden (natural) | 20.1 vs 22.4 | 13.6 vs 14.3 |
| precision / recall at the baseline threshold (natural) | 91.7 / 75.4 (baseline 88.7 / 75.0) | 87.9 / 82.7 (baseline 84.1 / 83.0) |
| other stress feeds, Δ cvMacroF1: half topics absent / heavy50 / off-topic only | +1.4 / +1.0 / -0.3 | +2.1 / +0.7 / +0.1 |
| dominant topic (40% of feed): that topic's F1 | 77.3 vs 76.9 | 79.9 vs 79.1 |
| on a weaker base (topic name only, no lexicon) | +1.2 | +2.4 |
| neighbours restricted to *other* channels / to the *same* channel | +1.4 / -0.1 | +2.0 / +0.4 |
| sensitivity (natural, Δ cv): k 3 / 10 | +2.4 / +1.3 | +3.0 / +1.4 |
| sensitivity: cos ≥ 0.4 / 0.6 | +2.4 / +0.5 | +3.6 / +0.7 |
| sensitivity: α 0.3 / 0.7 | +1.1 / +2.0 | +1.5 / +3.9 |

Cold start (natural feed, Δ cvMacroF1 by number of remembered videos, card / watch):

| remembered | neighbour smoothing | proto | feed stats | pool |
| --- | --- | --- | --- | --- |
| 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| 5 | +0.1 / +0.1 | +0.1 / -0.1 | **-11.6 / -12.9** | -0.1 / +0.4 |
| 10 | +0.1 / +0.7 | -0.1 / -0.1 | -3.8 / -4.7 | +0.4 / +0.6 |
| 20 | +0.4 / +0.7 | +0.1 / -0.3 | -0.3 / -0.5 | +1.2 / +2.2 |
| 40 | +0.9 / +1.2 | +0.7 / +0.4 | +1.1 / +2.6 | +1.7 / +2.4 |
| 70 | +1.3 / +2.4 | +1.0 / +1.2 | +3.8 / +4.7 | +3.2 / +3.7 |
| 107 | +1.8 / +2.4 | +2.7 / +2.5 | +4.0 / +4.6 | +2.9 / +3.9 |
| 214 (transductive, other protocol) | +3.3 / +6.0 | | | |

## What I learned, mechanism by mechanism

### 1. Online calibration — the gain is a property of the benchmark, not of the method

Replacing the reference statistics by the feed's looks like the biggest win of the track (+3.6 / +4.6). Decomposing it
(`exp2`): the std does almost all of it (std only +3.2 / +3.8, mean only +0.4 / +2.1), and it disappears the moment the
on-topic tail is excluded (clipped -1.8, lower-half stats +0.1). So the useful part *is* the on-topic videos inflating
the std. For a two-cluster score distribution in which a share p of the feed is on topic, the positives land at
z ≈ √((1 − p)/p). When every topic has the same p (the benchmark: ≈ 7% each) that puts all topics' positives at the same
z and looks like perfect cross-topic calibration. When p differs between topics it does the opposite:

- half the topics absent, or uneven presence: **-2.4 / -3.5** and **-3.1 / -2.9**, persona accuracy -1.1 / -1.3;
- one topic at 40% of the feed (the normal outcome of using FocusFeed: you whitelist a topic, the feed fills with it):
  that topic's recall falls **75.2 → 41.4** (card) and **82.4 → 37.5** (watch). The more you watch a topic the more of
  it gets hidden — a self-defeating loop;
- five videos seen: -11.6.

Blending with the fixed background (pool, roughly 50/50 here) caps the damage (uneven +0.5 / +0.1, dominant-topic recall
75 → 67) but keeps the same dependence, and at an unchanged threshold it is negative (-2.7 / -1.0) because it rescales.
Robust statistics that ignore the on-topic tail are prevalence-proof but then nothing is gained. A 510-title static
background drawn from the knowledge base does not help either (-0.9 / -1.3). Conclusion: **not worth the risk**, in any form.

### 2. Prototype refinement — better ranking, moving scale, real drift

Design tested: a frozen teacher (the un-refined scorer) picks the cards with score ≥ 3.7 (one unit above the usual
threshold), the 5 best or 5 most recent (no difference: +2.8 vs +2.5) become extra anchors, each z-scored like any
anchor; score = max(base, 0.5·bestPseudo + 0.5·base); nothing happens with fewer than 2 confident matches.

- Ranking really improves (mAP +1.2 card) and the constants are not delicate (weight 0.3–0.7, k 3–10 all within a point).
- The guards work as intended: with the topic absent the result is the baseline (-0.1); dropping the confidence to 3.0
  drifts (-2.3), allowing a single match drifts (-0.7).
- But the cvMacroF1 gain needs a re-tuned threshold. At an unchanged threshold precision drops 88.7 → 84.5 and recall
  rises 75.0 → 79.3: +0.3 card, **-1.3 watch**. With a re-tuned threshold the topics that already work get better
  (system design 81.9 → 91.3) and the weak ones, which rarely produce confident matches, fall further behind
  (tech news F1 41.4 → 28.2, mukbang 47.5 → 40.6 on watch).
- Drift is concrete. Transductive run at the baseline threshold: 27 false negatives recovered, **46 new false positives**
  (`exp12`). The teacher's own mistakes become anchors, see failure cases.

### 3. Channel memory

Shrinking a score toward the mean score of the same channel's earlier videos moves mAP (+1.1 card) but not F1.
Same-channel-only neighbour smoothing confirms it (-0.1 / +0.4). Channels are too mixed (Fireship: programming and tech
news; Kendra's Language School: Chinese and Spanish) for a channel-level prior to be safe.

### 4. Neighbour smoothing — the one that holds up

    N        = the 5 most similar remembered cards with cosine ≥ 0.5 (never the video itself)
    adjusted = s + 0.5 · (|N|/5) · (mean of N's own un-smoothed scores − s)

Why it works: a single title is a noisy sample; the average over a handful of near-identical titles is not. Almost all of
the gain is precision (88.7 → 91.7 at unchanged recall): a video that scores high by accident ("Guitar Lesson 1 –
Absolute Beginner?" for *programming tutorials*, score 3.30) is pulled down by its neighbours, which do not (mean 0.74).
That is also why the gain survives when the topic was never seen (+1.8 / +2.5): it mostly learns what is *not* the topic.

Why it is safe where the other two are not:
- no neighbours → no change, so cold start and a feed of unrelated videos are exactly the baseline (off-topic-only: 0.0 at fixed τ);
- neighbours contribute their *un-smoothed* scores and the topic anchors never move → nothing compounds, no drift loop;
- it is a convex combination of scores on the same scale → the strictness threshold keeps its meaning (the fixed-threshold
  gain is as large as the re-tuned one) and it cannot depend on how common a topic is (dominant topic: +0.4 / +0.8);
- every value of the three constants that I tried was ≥ baseline in every feed. I kept the a-priori defaults; the
  sensitivity table suggests cos ≥ 0.4 or α 0.7 may be a little better, which I would only adopt after the holdout exam.

It is not a same-channel trick: restricted to neighbours from other channels it keeps +1.4 / +2.0.

## Real failure cases

Neighbour smoothing (transductive, baseline threshold; card: 24 false positives removed, 4 false negatives recovered,
3 new false positives, 0 new false negatives; watch: 40 / 2 / 0 / 4):
- new false positive, *Chinese language learning*: "Learn Spanish in 4 Hours | All the Basics You Need" (Fluent with
  Isabella) 2.58 → 2.73 — its five neighbours are other Spanish lessons that all score ≈ 2.9 for Chinese learning. A whole
  sibling cluster sitting just under the threshold drags its members over it. Smoothing cannot fix a systematic bias of the base scorer.
- new false negative, *NBA*: "5 Game-Changing Shooting Drills for Perfect Footwork | Basketball Shooting Drills"
  (BreakthroughBBall) 2.93 → 2.74 — a single neighbour, "Dave Rice: Continuous Shooting Drill", which the base scorer misses (0.98).
- new false negative, *tech industry drama*: "Life Lessons From Big Tech Workers Who Got Laid Off" (Business Insider) 3.06 → 2.73.
- new false negative, *food challenges*: "YUMMY Foods Mukbang | Extra Huge Lobster, King Crab, …" (Sorah Mukbang) 2.85 → 2.76 —
  the other mukbang videos score low for this phrasing; mukbang and tech news are not helped at all (F1 42.1 → 41.6, 42.8 → 42.1).

Prototype refinement:
- *system design*: "No AI Slop Manifesto" (The PrimeTime) 0.99 → 3.30 because "Scaling Slop" from the same channel was a confident match.
- *Chinese language learning*: "Learn Spanish in 35 minutes: The 100+ everyday Spanish sentences you need to know!"
  (Butterfly Spanish) 2.63 → 4.00 because "Efficient training of Spoken Spanish listening" (Kendra's Language School,
  which teaches both languages) had been accepted as a confident Chinese-learning match.
- *food challenges*: "I Cook Dinner But My Budget Doubles Every Day" (Joshua Weissman) 2.66 → 4.58 via another Joshua Weissman cooking video.
- *personal finance*: "BE READY FOR THESE MOVES THIS WEEK!🚨 (BTC Price Prediction)" (Cilinix Crypto) 2.49 → 2.97 via "Breaking Down My Investment Portfolio".

Online feed statistics with one topic at 40% of the feed:
- *system design*: "Partitioning vs Sharding vs Replication – Explained in 5 Minutes for Interviews" (CodeView): baseline 3.70 (threshold 2.35) → 1.35 (threshold 1.53), hidden.
- *cooking*: "Easy Sourdough Starter Guide: Just Flour & Water!" (Natashas Kitchen) 2.81 → 1.21, hidden.

## Recommendation

Ship neighbour smoothing as an optional last step of scoring; do not ship online calibration; do not ship prototype
refinement until the base scorer is settled and the threshold can be re-tuned on held-out topics.

Product sketch: remember the last ~500 distinct cards the extension scored, shown or hidden (vector + un-smoothed score
per active topic; ≈ 0.8 MB as float32, or just an index into the existing embedding cache). Per card: one pass of dot
products over the memory, no extra embedding, no request. When a topic is added or edited, recompute the remembered
scores from the stored vectors. Debug label: `system design 2.86 (own 2.50; 2 similar earlier videos average 4.32,
e.g. "How Netflix Scales to Millions of Users")`. Whitelist and blacklist topics are treated identically.

## Open risks

- **Benchmark density.** The development set is 12 tight clusters; 58% of test videos find a neighbour in a memory of
  107. Of the 33 unlabeled "ordinary YouTube" videos, 55% have no neighbour among the other 214. In a real, more varied
  feed the effect is probably smaller than measured — but by construction it then decays to "no change", not to harm.
- **Overlap with other tracks.** Most removed false positives are sibling-topic or title-format confusions ("lesson",
  "for beginners"). A competing-label or video-side normalisation fix would remove many of them statically, so the gains
  will not simply add. `withNeighbourSmoothing(makeBase)` wraps any scorer: re-measure on the combined scorer before shipping.
- **Decisions are no longer a pure function of the video.** The same card can flip as the memory fills. Cache the decision
  per video for the session, and expose the neighbour evidence in the debug label.
- **Memory size beyond 214 is untested**, as is a memory dominated by one near-duplicate series (five uploads of the same
  show become all five neighbours). The gain grew monotonically up to 214; I would cap at 500 and revisit.
- **Systematic base errors are reinforced, not fixed** (the Spanish-for-Chinese case). Smoothing reduces noise, never bias.
- Persona-level effect is small (+0.2 to +0.5 accuracy points; wrongly hidden -2.3 points on cards); on the transductive
  watch run wrongly shown rose 6.2 → 7.1 while accuracy still rose 0.3.
- Standard errors come from re-splitting the same 215 videos and understate the true uncertainty.
- The memory is a local record of what the user saw; it must stay on the device like the embedding cache.

## Files

- `best.mjs` — recommended scorer (`makeScorer`, `withNeighbourSmoothing`, `makeOnlineScorer`, `params`); prints the `report()` table, then the split-half check (`--quick` skips it).
- `lib.mjs` — the experimental scorer with every option; `protocol.mjs`, `fixed.mjs`, `scenarios.mjs` — evaluation.
- `exp1`–`exp3` calibration (and its stress tests, robust statistics, static control); `exp4`, `exp5` prototypes, channel memory;
  `exp6` dominant topic; `exp7` cold start; `exp8` personas and per-topic; `exp9` fixed threshold; `exp10`, `exp11` neighbour smoothing; `exp12` failure titles.
