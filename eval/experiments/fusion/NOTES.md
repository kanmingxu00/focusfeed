# Fusion track — how to combine evidence from several pieces of text

Question: given separately embedded pieces of evidence about one video (title, description chunks, tags,
chapters, …), what rule should combine their per-topic scores into one score?

The topic model is held fixed throughout (the shipping one: phrase + lexicon terms, z-score against the
reference titles, contrast penalty — `calibratedAnchors` / `scoreAgainst`). Only the pieces and the combination
rule vary. Development split only: 215 videos, 12 topics x 3 phrasings.

## Recommendation: "title-anchored votes"

```
t       = score("title — channel")
s_f     = one score per supporting SOURCE f (aggregate over that source's pieces)
s_f'    = -2.10 + (s_f - mu_f) * 1.78 / sd_f          put the source on the title's null scale
gap_f   = max(0, s_f' - t)                            a source may raise the score, never lower it
score   = t + (g1 + g2 + g3) / 3                      the three largest gaps; missing sources cast no vote
```

| source | pieces embedded | aggregate | mu_f | sd_f |
| --- | --- | --- | --- | --- |
| description | first 900 chars, 3 chunks of 300 | max | -1.02 | 1.62 |
| tags | first 12, joined with ", " (1 piece) | — | -1.84 | 1.86 |
| chapters | titles joined with ". " (1 piece) | — | -1.84 | 1.83 |
| hashtags | first 8, joined with ", " (1 piece) | — | -1.33 | 1.88 |
| comments (close calls) | each top comment (up to 20) | mean of top 3 | 0.14 | 1.08 |
| channel uploads (close calls) | each recent upload title (up to 14) | mean of top 3 | -0.26 | 1.35 |
| transcript (close calls) | first 3,000 chars, 5 chunks of 600 | mean of top 2 | -1.32 | 1.46 |

Why this shape:

- **Equal thirds (K = 3).** Any single source can close at most one third of the distance between the title's
  score and its own; three agreeing sources close all of it. That is the whole robustness mechanism, and it
  needs no hard cap. K is the only real knob: K=2 is noticeably easier to fool, K=4 costs recall on the plain
  watch page where a video typically has only 2–3 supporting sources.
- **One-sided.** Cross-validated fits put the weight on "field below title" at 0.00 ± 0.1 with inconsistent sign
  in every fold and every field set; allowing fields to lower the score costs 3.7 mAP on the watch tier.
  A low description score is not evidence against a topic (descriptions are full of links and boilerplate).
- **One vote per source.** Letting the three description chunks vote separately gives the same accuracy but one
  on-topic description then fills all three slots (attack flips 52.7% instead of 3.4%).
- **Null-matching (mu_f, sd_f).** Single pieces of any text type already have nearly the title's null
  distribution (mean -1.8…-2.3, sd 1.65…1.86), so the shipping calibration transfers across text types. What
  breaks comparability is taking a max / top-k over many pieces (comments top-3: mean +0.14 instead of -2.10).
  The constants undo that. They are label-free (60 unrelated knowledge-base topics x the dev videos,
  `fieldstats.mjs`), stable to ±0.05 between video halves, and barely affect ranking (±0.3 on every mean or
  ±15% on every sd moves mAP by ≤0.7) — what they buy is one threshold that works for cards, watch pages and
  close calls alike (best per-tier thresholds span 2.67–3.04 with them, 2.67–3.60 without, 2.67–4.87 for max).
- **Missing fields** are simply absent: a video with no tags is scored exactly as if tags had agreed with the
  title. A watch page with no usable metadata scores exactly like its feed card.

Debug label comes for free: `3.73 = title 0.92 + tags +1.42 + transcript +1.31 + channel uploads +0.07`
(`explain()` in `best.mjs`; prepend the topic model's own "via <anchor>" for the winning piece).

## Results

Official harness metrics (`evaluateTier`), plus two things added for this track because they decide the answer:

- `cvAll` — the harness's cvMacroF1 averaged over all 462 ways to halve the 12 topics. The harness's single split
  is jumpy: the baseline's own scores gave 74.9 (official run) and 76.2 (same scores recomputed to within 1e-7).
- `worst flip` — single-field replacement attack: one field of an off-topic video is replaced by the same field
  of a genuinely on-topic video; share of correctly hidden (video, topic) pairs that become shown at the rule's
  own threshold, for the worst field. Labels build the attack; rules never see them.

Watch tier (primary):

| variant | mAP | macroF1 | cvMacroF1 | cvAll | persona acc | wrongly shown | wrongly hidden | worst flip |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| title only (= card) | 87.0 | 76.9 | 73.8 | 74.8 | 96.5 | 6.1 | 22.7 | — |
| baseline: max(title, "title. tags. desc300") | 91.6 | 78.8 | 74.9 (76.2) | 75.9 | 96.7 | 6.2 | 14.0 | 24.3 tags / 40.4 desc |
| max over title + fields | 88.8 | 76.5 | 72.6 | 73.0 | 96.6 | 6.8 | 14.6 | 70.5 |
| mean over title + fields | 88.8 | 76.6 | 74.8 | 74.0 | 96.7 | 6.3 | 16.5 | 4.8 |
| top-3 mean over title + fields | 90.0 | 78.8 | 77.8 | 76.5 | 97.1 | 6.6 | 16.7 | 6.2 |
| second best of title + fields | 88.8 | 77.5 | 77.4 | 74.9 | 96.9 | 6.3 | 17.3 | 1.5 |
| noisy-OR (mu=3, T=1) | 89.5 | 77.5 | 77.1 | 74.2 | 96.8 | 6.5 | 15.1 | 52.4 |
| title + bonus from best field, cap 1.5 | 88.5 | 76.6 | 73.4 | 72.6 | 96.6 | 6.6 | 19.2 | 1.9 |
| fitted per-field weights, one-sided (in-sample) | 91.3 | 79.4 | 76.9 | 76.1 | 96.3 | 6.4 | 14.2 | 11.1 |
| votes K=3, two-sided | 87.6 | 76.7 | 75.7 | 74.7 | 96.8 | 6.6 | 15.5 | 7.6 |
| votes K=3, raw scores | 91.2 | 79.9 | 78.7 | 77.4 | 97.2 | 5.7 | 13.4 | 5.3 |
| votes K=2 | 91.1 | 79.3 | 77.7 | 76.6 | 97.0 | 6.6 | 13.8 | 10.9 |
| votes K=4 | 90.5 | 79.4 | 77.9 | 76.9 | 97.0 | 6.4 | 18.3 | 1.8 |
| **votes K=3, null-matched (recommended)** | 91.3 | 80.1 | 77.6 | 77.6 | 97.1 | 6.3 | 16.0 | **3.4** |

Watch+all (comments, channel uploads, transcript added):

| variant | mAP | macroF1 | cvMacroF1 | cvAll | persona acc | wrongly shown | wrongly hidden | worst flip |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| baseline (cannot use the extras) | 91.6 | 78.8 | 74.9 | 75.9 | 96.7 | 6.2 | 14.0 | as above |
| max over title + fields | 86.7 | 75.1 | 66.7 | 72.7 | 96.3 | 7.3 | 20.1 | 61.4 |
| mean over title + fields | 91.5 | 78.5 | 76.1 | 75.7 | 97.0 | 6.9 | 16.8 | 0.7 |
| top-3 mean over title + fields | 92.7 | 80.3 | 78.8 | 78.2 | 97.0 | 6.8 | 14.0 | 5.0 |
| second best of title + fields | 92.3 | 80.7 | 77.3 | 78.7 | 97.4 | 6.7 | 12.1 | 1.3 |
| noisy-OR (mu=3, T=1) | 92.6 | 79.3 | 77.4 | 77.0 | 97.4 | 6.1 | 13.3 | 18.2 |
| fitted per-field weights, one-sided (in-sample) | 94.1 | 81.5 | 75.5 | 78.6 | 97.2 | 6.1 | 13.2 | 3.0 |
| votes K=3, raw scores | 93.1 | 80.6 | 77.9 | 78.3 | 97.3 | 6.8 | 13.7 | 4.2 |
| votes K=4 | 93.5 | 81.6 | 80.9 | 79.4 | 97.2 | 6.1 | 12.9 | 2.7 |
| **votes K=3, null-matched (recommended)** | 93.6 | 81.6 | 79.2 | 79.4 | 97.2 | 6.2 | 11.5 | 6.1 |

Recommended rule on every tier (`node eval/experiments/fusion/best.mjs`):

| tier | mAP | macroF1 | cvMacroF1 | persona acc | wrongly shown | wrongly hidden |
| --- | --- | --- | --- | --- | --- | --- |
| card | 87.0 | 76.9 | 73.8 | 96.5 | 6.1 | 22.7 |
| watch | 91.3 | 80.1 | 77.6 | 97.1 | 6.3 | 16.0 |
| watch+comments | 92.8 | 80.6 | 75.2 | 97.0 | 6.7 | 13.5 |
| watch+channel | 92.4 | 81.0 | 77.7 | 97.1 | 6.0 | 15.7 |
| watch+transcript | 92.2 | 80.5 | 80.8 | 97.2 | 6.2 | 13.9 |
| watch+all | 93.6 | 81.6 | 79.2 | 97.2 | 6.2 | 11.5 |

Paired bootstrap over videos, recommended minus baseline (300 resamples, 90% interval):

| tier | delta mAP | delta macroF1 |
| --- | --- | --- |
| watch | -0.2 [-1.8, +1.0], wins 42% | +1.4 [-0.6, +3.5], wins 88% |
| watch+all | +2.1 [+0.6, +3.6], wins 99% | +2.9 [+0.6, +5.2], wins 98% |

Persona halves: watch A 97.4 vs 96.6, B 96.8 vs 96.9; watch+all A 97.4 vs 96.6, B 97.1 vs 96.9.

**Honest reading.** On the plain watch page the rule is *not* more accurate than what ships: every sensible rule
lands at mAP 90–92 and the differences are noise (wrongly hidden is 16.0 vs 14.0, persona accuracy 97.1 vs 96.7).
The baseline's single early-fusion text is a strong, cheap competitor. What the rule buys on the watch page is
robustness (3.4% vs 24–40% of off-topic videos flipped by one stuffed field) and a threshold that stays put.
The accuracy gain is real only once extra evidence arrives, which early fusion cannot absorb (too long for one
256-token embedding) and which max-style rules turn into a loss (86.7 mAP, below title only at the joint threshold).

## What was tried, in order

1. **Per-field diagnostics** (`explore.mjs`). No field alone beats the title (title 87.0 mAP; bare description
   83.0, tags 83.0, chapters 76.2, transcript first chunk 85.0, comments top-3 84.6, channel top-3 82.0; YouTube
   category 36.2 and useless as a z-scored voter). Title-prefixed pieces are better alone (88–89) but correlate
   0.9 with the title instead of 0.76.
2. **The classic families** (`compare.mjs`, `pass2.mjs`): max, mean, top-k mean, second best, soft mean, noisy-OR,
   title + capped bonus, two-sided shrinkage; bare vs title-prefixed pieces; with and without the composite text.
   All inside a 2-point band; max and noisy-OR are the worst on calibration and robustness.
3. **Weights fitted across topic halves** (`fit.mjs`, logistic regression on `t` and `(s_f - t)`, two different
   halvings, weights and threshold both taken from the training half). Three consistent findings: only the
   positive part of `(s_f - t)` carries weight; the weights sum to about 0.9–1; the individual weights are
   unstable between folds (description 0.08 vs 0.43, comments -0.06 vs 0.39). Held-out mAP 91.1 / 90.7 (watch)
   and 93.7 / 92.1 (watch+all) — no better than the unfitted equal-thirds rule (91.3, 93.6).
4. **One-sided additive family** (`pass3.mjs`): field weights vs rank weights, caps. Rank weights (field-agnostic)
   match field weights and handle missing fields naturally. Every hard cap on the bonus costs 1–2 mAP, because
   real positives with uninformative titles need large lifts ("Rust in 100 Seconds": title -3.1).
5. **Stress tests** (`stress.mjs`, `stress2.mjs`, `attack.mjs`): the spam attack above and a missing-field test
   (half of the videos lose everything but the description, threshold unchanged: F1 78.8 vs 80.1 on watch,
   79.2 vs 81.6 on watch+all; max drops to 68.6).
6. **Null-matching and K** (`fieldstats.mjs`, `pass4.mjs`, `finalists.mjs`), **ablations** (`ablate.mjs`),
   **cascade trigger and constant sensitivity** (`extra.mjs`), **bare vs prefixed pieces** (`prefixed.mjs`).

## Ablations around the recommended rule (mAP / macroF1 / cvAll / worst flip)

| change | watch | watch+all |
| --- | --- | --- |
| recommended | 91.3 / 80.1 / 77.6 / 3.4 | 93.6 / 81.6 / 79.4 / 6.1 |
| no null-matching | 91.2 / 79.9 / 77.4 / 5.3 | 93.1 / 80.6 / 78.3 / 4.2 |
| shift only, no rescale | 91.1 / 80.2 / 77.7 / 3.9 | 91.9 / 81.3 / 78.8 / 3.0 |
| K=1 (max) | 89.9 / 77.8 / 74.8 / 66.7 | 91.0 / 77.7 / 75.1 / 55.4 |
| K=2 | 91.1 / 79.3 / 76.6 / 10.9 | 93.1 / 80.4 / 77.7 / 14.6 |
| K=4 | 90.5 / 79.4 / 76.9 / 1.8 | 93.5 / 81.6 / 79.4 / 2.7 |
| weights .5/.3/.2 | 91.3 / 80.2 / 77.7 / 9.7 | 93.4 / 80.6 / 77.8 / 13.4 |
| cap total bonus at 3 | 90.1 / 78.7 / 76.2 / 2.8 | 92.2 / 80.1 / 77.7 / 3.9 |
| two-sided | 87.6 / 76.7 / 74.7 / 7.6 | 92.3 / 80.2 / 78.4 / 5.0 |
| description chunks vote separately | 91.2 / 79.9 / 77.4 / 52.7 | 92.9 / 80.9 / 77.8 / 41.7 |
| + composite text as a voter | 91.9 / 79.7 / 76.7 / — | 93.9 / 81.1 / 78.4 / — |
| + category as a voter | 91.8 / 80.2 / 77.7 / 4.0 | 93.7 / 81.6 / 79.7 / 6.6 |
| − description | 90.1 / 78.6 / 76.2 | 93.9 / 82.0 / 79.9 |
| − tags | 89.6 / 79.2 / 77.2 | 93.2 / 81.2 / 79.0 |
| − chapters | 90.9 / 79.5 / 77.1 | 93.7 / 81.8 / 79.6 |
| − hashtags | 91.0 / 79.8 / 77.4 | 93.7 / 81.6 / 79.7 |
| − comments | | 92.8 / 81.3 / 79.1 |
| − channel uploads | | 93.1 / 81.2 / 78.3 |
| − transcript | | 93.3 / 81.5 / 79.0 |
| comments: top-3 of the first 8 only | | 92.9 / 80.7 / 78.4 |
| title-prefixed pieces instead of bare (raw) | 91.4 / 79.5 / 77.1 | |

Aggregator choices inside a source (first / max / mean / top-k) all sit within ±0.3 mAP: not worth tuning.
Adding the composite text next to its own ingredients double-counts one noisy source (a field-weighted variant
with composite + tags flipped 29.6% under tag spam), so it is left out. Category is harmless but adds nothing.
Tags are the most valuable watch-page source, the description second; with a transcript the description is redundant.

Close-call cascade (`extra.mjs`, threshold fixed at 2.93): fetching the extras only when the watch score is within
±0.5 of the threshold touches 2.8% of (video, topic) pairs and gives macroF1 80.5 (never: 79.4, always: 80.2);
"hidden, but one source alone reaches the threshold" touches 1.7% and gives 81.0. Differences are within noise;
the point is that a narrow band is enough for the decision-level gain.

## Real failure cases (watch tier unless noted, first phrasing)

Fixed relative to the baseline:
- OFF "XRP WILL CHANGE HISTORY ON DEC 11TH!!!!" for *personal finance*: baseline shows it (composite text), votes
  hide it (`1.29 = title -0.24 + description +1.10 + tags +0.43`).
- OFF "I Got My Fortune Told in Japan (Easy Spanish Vlog)" for *Chinese language learning*: hidden.
- ON "How Netflix Scales to Millions of Users (Deep Dive)" for *system design*: shown (`title 1.26 + description
  +1.30 + tags +0.67`).
- ON "Rust in 100 Seconds" (Fireship) for *programming tutorials*: title scores -3.11 (rust the metal); still
  hidden on the watch page, shown at watch+all (`3.47 = title -3.11 + comments +2.55 + tags +2.46 + transcript +1.58`).

Broken relative to the baseline (the price of requiring agreement):
- ON "This Comeback Should Have Been Impossible" and "There May Never Be Another GOAT" (JxmyHighroller) for
  *basketball*: only the tags say basketball (`1.39 = title 0.03 + tags +1.36`); one lone source is not enough.
  Recovered with the close-call extras.
- ON "you won't forget how postgres works after this" (Hussein Nasser) for *system design*: two sources, 2.00.
- ON "Rust for Dummies in 12 Minutes" for *programming tutorials* at watch+all: 2.96 vs threshold 3.04.

Not fixable by fusion (the topic model is wrong in every piece, or right in none):
- OFF "Learn Chinese for Beginners | Beginner Chinese Lesson 1" for *Spanish language learning* (title alone 3.08)
  and, at watch+all, OFF "Basic Chinese Words Flashcards 1179" (`4.35 = title 0.66 + comments +1.35 + tags +1.22 +
  transcript +1.12`): every source says "language learning". More evidence lifts sibling topics as much as true ones.
- OFF Matt Stonie eating challenges for *cooking* at watch+all (transcript and chapters are about food).
- ON "Scaling Slop", "No AI Slop Manifesto" (The PrimeTime) for *tech news*; ON "KOREAN FIRE NOODLE CHALLENGE!
  w/ our DAD" for *mukbang*: no source scores above the title.

## Open risks

- **Sibling topics.** A one-sided rule can never rescue a title-driven false positive, and corroboration from
  comments or transcript raises confusable neighbours too (Chinese vs Spanish lessons, eating vs cooking).
  This needs the competing-labels work, applied before fusion to each piece's score.
- **Noise.** About 13 positives per topic. Watch-tier differences between the top five rules are not significant;
  the choice among them rests on the attack and on cross-tier calibration, which are large effects.
- **The attack is synthetic.** It replaces one field with a real on-topic field. Two stuffed fields (tags and
  hashtags and description all spammed) will pass, by design: at that point the page genuinely claims the topic.
- **Null constants** were measured on the dev videos (no labels, unrelated topics). They depend on how many pieces
  a source has (20 comments, 14 uploads, 5 transcript chunks, 3 description chunks); with fewer pieces the vote is
  slightly conservative. If chunking changes, rerun `fieldstats.mjs`; an online running mean/sd per source
  converges to nearly the same behaviour (93.3 vs 93.6 mAP).
- **Lone-source positives** on the watch page lose out versus the baseline (wrongly hidden 16.0 vs 14.0); the
  close-call fetch is what recovers them, so the trigger band matters.
- **Cost**: 7 embeddings per watch page instead of 2.

## Files

`best.mjs` (the scorer; prints the report), `fuse.mjs` (the rule and the constants), `lib.mjs` (fast evidence
matrix, identical to `scoreAgainst` to 2e-7), `evalx.mjs` (all-splits cv, paired bootstrap), `attack.mjs`,
then the experiments in the order above: `explore`, `compare`, `pass2`, `fit`, `pass3`, `stress`, `fieldstats`,
`pass4`, `finalists`, `stress2`, `ablate`, `extra`, `prefixed`, `table`, `cases` (`rules.mjs` holds the classic families).
