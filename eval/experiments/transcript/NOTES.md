# Transcript track: does the start of the transcript help, and how should it be used?

## Answer

Yes, but only as a **second opinion on close calls**, and only when it is **averaged in** rather than max-ed in.

```
w = today's watch-page score for the topic (unchanged)
t = the same topic score on the centroid of the first three 600-character transcript chunks
close call (|w − τ| < 1) and usable transcript:   s = w + 0.5 · (t − 2)
otherwise:                                        s = w
```

| watch+transcript tier (dev) | mAP | macroF1 | cvMacroF1 | oracleF1 | persona acc | wrongly shown | wrongly hidden |
| --- | --- | --- | --- | --- | --- | --- | --- |
| watch, no transcript (baseline) | 91.6 | 78.8 | 74.9 | 90.4 | 96.7 | 6.2 | 14.0 |
| **recommended** (`best.mjs`) | 92.0 | **82.3** | **81.2** | 90.8 | **97.6** | **5.2** | **12.3** |
| only verify videos the page would show (τ ≤ w < τ+1) | 92.2 | 81.9 | 79.0 | 91.0 | 97.4 | 5.5 | 13.5 |
| always on (fetch for every watch page) | 91.9 | 82.5 | 81.2 | 91.1 | 97.7 | 5.3 | 11.4 |
| plain `max(w, t)`, always on | 91.2 | 79.9 | 77.4 | 89.8 | 97.2 | 6.6 | 13.4 |

- Paired bootstrap over videos (300 resamples, macroF1 at the best global threshold): recommended minus watch =
  **+3.5 points, 90% interval [2.1, 5.1]**, better in 100% of resamples. Plain max: +1.2 [−0.8, 3.4], not reliable.
- Consistent in both persona halves (accuracy A 96.6 → 98.0, B 96.9 → 97.3) and both topic folds
  (threshold fitted on A, tested on B: 80.2 → 86.7; the other way: 69.6 → 75.7).
- **What it is not**: a better ranker. mAP (+0.4) and oracleF1 (+0.4) barely move. The gain is at the one global
  threshold: the transcript removes off-topic videos that the page metadata scored just above it.

## What the transcript actually does

Threshold-free view (AUC among pairs with a usable transcript, `decide.mjs`):

| where the watch score is | on-topic / off-topic pairs | AUC of w | AUC of t | AUC of mix |
| --- | --- | --- | --- | --- |
| just above the threshold (τ ≤ w < τ+1) | 84 / 82 | 65.8 | **84.5** | 84.7 |
| just below (τ−1 ≤ w < τ) | 36 / 170 | 64.4 | 68.7 | 70.0 |
| further above (τ+1 ≤ w < τ+2) | 71 / 10 | 74.8 | 69.2 | 73.2 |

The information is concentrated just above the threshold, where the page score is close to a coin flip.

Flips at one fixed threshold τ = 2.8 (7,635 video × topic-phrasing decisions; 4.9% consult the transcript; 1.0% flip):

| | count | distinct video × topic |
| --- | --- | --- |
| fixed: shown → hidden, off topic | 46 | 36 |
| rescued: hidden → shown, on topic | 13 | 10 |
| broken: hidden → shown, off topic | 18 | 12 |
| lost: shown → hidden, on topic | 3 | 3 |

59 good flips against 21 bad. At persona level (10,194 clear decisions, parameters cross-validated by the harness):
332 errors → 243; 132 removed (93 wrongly shown, 39 wrongly hidden), 43 introduced (21 wrongly shown, 22 wrongly hidden).

Per topic (F1 at each scorer's best global threshold): programming 71.0 → 88.8, learn-chinese 80.4 → 93.8,
learn-spanish 89.3 → 96.1, crypto 88.5 → 92.9, personal-finance 67.2 → 69.1, system-design 87.3 → 88.3;
unchanged within a point: piano, cooking, mukbang; **worse: tech-news 38.1 → 33.3**, basketball 98.9 → 97.6.

## What I tried

All on the baseline's anchors and scale, so only the transcript handling varies. Scripts are listed at the end.

**1. How to combine (the decisive choice).** `lab.mjs fusion`, `fusionlab.mjs`, `boot.mjs`

| rule (always on) | macroF1 | cvMacroF1 | persona acc | comment |
| --- | --- | --- | --- | --- |
| watch only | 78.8 | 74.9 | 96.7 | |
| max(w, t), any representation | 76.0 – 80.2 | 72.2 – 78.7 | 96.5 – 97.4 | bootstrap +0.8 to +1.2, interval includes 0 |
| max(w, t − 0.5), max(w, t − 1) | 77.7 – 79.9 | 74.9 – 78.9 | 96.6 – 96.8 | no better |
| boost only: w + 0.5·max(0, t − w) | 78.8 – 79.9 | 76.0 – 78.1 | 96.7 – 97.4 | no better |
| weighted mean, transcript weight 0.25 – 0.5 | 80.1 – 82.1 | 78.0 – 82.0 | 97.2 – 97.7 | **every representation gains** |
| transcript replaces the watch score | 74.0 – 79.2 | 71.4 – 75.0 | 96.3 – 97.0 | worse than watch |
| control: mean / half-mean of the two existing watch texts | 77.1 – 79.4 | 74.5 – 76.2 | 96.5 – 96.8 | the gain is not "just averaging" |

A second weak view must be averaged; taking a max over more texts only adds chances for a false match
(the more chunks, the worse: 600-char chunks × 10 with max = cvMacroF1 72.2, below the baseline).
Choosing the weight and the threshold jointly on the other half of the topics still gives 78.4 – 79.8 cvMacroF1
versus 74.9, with weights between 0.15 and 0.6 picked: a broad plateau, so I fixed β = 0.5 (transcript counts half
as much as the page) and did not tune further.

**2. How to cut the transcript.** `final-rep.mjs` (final rule, band 1)

| representation | embeddings | macroF1 | cvMacroF1 | persona acc | close-call AUC (w alone ≈ 75.2) |
| --- | --- | --- | --- | --- | --- |
| one text, first 600 chars | 1 | 81.1 | 80.7 | 97.2 | 79.8 |
| one text, first 1,200 | 1 | 81.9 | 80.5 | 97.5 | 81.8 |
| one text, first 2,600 (the harness model's real limit, see risks) | 1 | 82.0 | 81.9 | 97.5 | 83.8 |
| 2 × 600 centroid | 2 | 82.4 | 81.9 | 97.7 | 82.6 |
| **3 × 600 centroid** | 3 | 82.3 | 81.2 | 97.6 | 83.3 |
| 3 × 600 mean of chunk scores | 3 | 81.8 | 81.4 | 97.6 | 82.2 |
| 3 × 600 top-2 mean | 3 | 81.7 | 79.7 | 97.4 | 82.4 |
| 3 × 600 max | 3 | 81.5 | 80.7 | 97.4 | 81.1 |
| 5 × 600 centroid | 5 | 82.0 | 80.5 | 97.6 | 83.2 |
| 10 × 600 centroid (all 6,000 chars) | 10 | 81.4 | 79.6 | 97.6 | 83.5 |
| title + 3 × 600 centroid | 3 | 81.3 | 79.7 | 97.5 | 81.3 |

- **Amount**: 600 characters already gives most of it; flat from 1,200 to 3,000; 6,000 is no better
  (bootstrap 3×600 → 10×600: −0.9 [−2.0, 0.3]). Videos say what they are about in the first two minutes.
- **Pooling**: centroid ≥ mean of scores ≈ top-2 > max (centroid → max: −0.9, better in only 5% of resamples).
  Averaging the content beats looking for the best-matching chunk.
- **Chunks vs one text**: the centroid of 600-char chunks is slightly better than one text of the same span
  (+0.8 to +0.9, better in 95 – 96% of resamples) and does not depend on where the model truncates.
- **Title prefix**: does not help (−0.7, better in 9% of resamples with mix 1/3; +0.2 as one text). The title is
  already in w; prepending it makes the second opinion less independent.

**3. Always on versus close calls only.** `fusionlab.mjs gate`, `analyze.mjs sides`, `final-checks.mjs`

| when the transcript is consulted | share of decisions | macroF1 | cvMacroF1 | persona acc |
| --- | --- | --- | --- | --- |
| never | 0% | 78.8 | 74.9 | 96.7 |
| \|w − τ\| < 0.5 | 3.2% | 81.4 | 80.6 | 97.6 |
| **\|w − τ\| < 1** | 6.2% (4.9% with a usable transcript) | 82.3 | 81.2 | 97.6 |
| \|w − τ\| < 1.5 or 2 | 9 – 13% | 82.5 | 81.2 | 97.7 |
| always | 100% | 82.5 | 81.2 | 97.7 |
| only above: τ ≤ w < τ+1 | 2.6% | 81.9 | 79.0 | 97.4 |
| only below: τ−1 ≤ w < τ | 3.6% | 79.2 | 76.7 | 96.9 |

Close calls only is as good as always on (bootstrap difference +0.1 [−0.1, 0.4]). Per watch page (a page is a close
call when any of the user's allow/block topics is in the band) that is a request on **10% of watch pages** per persona
in this topic-centred corpus (range 1 – 27%), 4.6% for the above-only variant; a real feed is far less topic-dense.
The below-threshold half adds nothing measurable at the default threshold (+0.3 [−0.9, 1.4] alone; 13 rescued against
18 broken). I keep it because it makes the rule safe when the user moves the slider (next point) and it is never worse.

**4. Neutral point instead of "same threshold for the transcript".** `decide.mjs`, `neutral.mjs`

A weighted mean (1−α)·w + α·t ≥ τ is the same as w + β·(t − m) ≥ τ with m = τ: the transcript would have to reach the
user's threshold to count as neutral. That ties the evidence to the slider. Sweep with the gate centred on the applied
threshold, macroF1 at that threshold:

| τ | 2.0 | 2.4 | 2.8 | 3.2 | 3.6 | 4.0 |
| --- | --- | --- | --- | --- | --- | --- |
| watch | 74.5 | 77.7 | 78.7 | 77.5 | 75.1 | 69.0 |
| weighted mean 1/3 (m = τ) | 77.3 | 80.8 | 82.1 | 79.2 | 73.6 | 68.7 |
| **w + 0.5·(t − 2)**, both sides | 77.3 | 80.3 | 82.2 | 82.4 | 79.4 | 75.6 |
| w − 0.5·max(0, 2 − t), above only | 77.3 | 80.7 | 81.8 | 78.9 | 75.0 | 67.9 |

With a fixed neutral point the rule helps at every strictness and makes the result much less sensitive to where the
threshold sits (82.2 – 82.4 from 2.8 to 3.2). Part of the gain at strict settings is simply that it loosens a too-strict
threshold for transcript-supported videos; the claim I rely on is "never worse", not "+6 at τ = 3.6".
m = 2.0 is where the two populations cross among close calls: on-topic close calls have t quartiles 2.11 / 3.12 / 3.72,
off-topic ones 0.00 / 1.05 / 2.06. Any m from 2 to 2.8 gives 82.2 – 82.4 at the default threshold.

**5. Title + transcript only** (what the transcript alone is worth, `analyze.mjs sides`)

| | mAP | macroF1 | cvMacroF1 | persona acc | wrongly hidden |
| --- | --- | --- | --- | --- | --- |
| card (title — channel) | 87.0 | 76.9 | 73.8 | 96.5 | 22.7 |
| card + 0.5·(t − 2), always on | 89.4 | 79.4 | 78.0 | 97.2 | 16.2 |
| max(card, t) | 90.2 | 80.5 | 79.1 | 97.2 | 14.6 |
| transcript score alone | 87.8 | 77.6 | 75.7 | 96.7 | 17.1 |
| watch (description, tags: free) | 91.6 | 78.8 | 74.9 | 96.7 | 14.0 |

The transcript start is worth roughly as much as the free description and tags, and the two are complementary.
(Here, where the card has little information, max works: the transcript is then the stronger view, not a noisy extra.)

**6. Does the gain survive a better watch score?** `extras.mjs C`

Most fixed errors are sibling-topic confusions (Spanish lessons shown to a Chinese learner, a Bitcoin video shown for
"personal finance"). Better calibration at the watch tier may fix some of these for free. Proxy: average of the baseline
z-score and a video-side z-score against all knowledge-base topic names (a quick S-norm; not my track's deliverable).

| | macroF1 | cvMacroF1 | persona acc |
| --- | --- | --- | --- |
| S-norm watch | 80.3 | 78.0 | 97.2 |
| + transcript, weighted mean 1/3, close calls | 82.4 | 80.7 | 97.7 |
| + transcript, weighted mean 1/3, always on | 82.3 | 80.7 | 97.6 |

Bootstrap: +2.3 [0.6, 4.1] (always on), +1.2 [−0.1, 2.5] for the above-only veto. So about half to two thirds of the gain
survives a better base. Expect **+1 to +2.5 points** of macroF1 once the other tracks land, not +3.5.

**7. Videos without a transcript, music, non-English.** `analyze.mjs populations`, `extras.mjs B`

- 25 of 215 videos have no transcript; another 11 have captions with no usable speech
  ("Heat. Heat. Heat.", "[snorts] [laughter]", movement lists such as "I. Moderato II. Adagio sostenuto", K-pop lyrics).
  Rule: after removing `[music]`-style annotations, fewer than 50 distinct words in the first 1,800 characters =
  no transcript (real speech had ≥ 75; junk had ≤ 48). These videos simply keep w.
  Unusable-transcript videos (36): recall 88.5 → 87.5 (85 → 84 of 96), false positives 4 → 1. Videos with a usable one
  (179): recall 80.2 → 80.9, false positives **92 → 56**. Because a missing transcript is exactly neutral, videos
  without one are not disadvantaged. The filter variant barely moves the metrics (80 chars / 300 chars / 50 words:
  macroF1 81.6 – 82.2), so it is a safety rule, not a tuned one.
- Music: 22 videos, 12 with captions, 7 usable (spoken introductions, lessons, one reaction video, one lyric track).
  No new false positive in any of them; the one lyric track that passes the filter ("ICONIC BY…", 110 distinct words)
  scores at most 1.4 on any topic. Lyrics could only matter inside the band, and only by ±0.5·(t − 2).
- Non-English speech: 7 usable transcripts are mostly Spanish or Chinese (all language-learning positives). The model
  still places Spanish text near "learn Spanish" (t = 4.2 – 4.9) and pinyin/hanzi text near "learn Mandarin" (4.0 – 4.4),
  and all have w ≥ 4.7, so none is consulted. **Not testable here**: a Spanish-language cooking video for the topic
  "cooking". The English-only model would likely give it a low t and veto it. The corpus has no caption-language data
  (`captionLanguages` is empty everywhere), so this is an open risk, see below.

## Real failure cases (fixed threshold 2.8)

Fixed by the transcript (shown → hidden, correctly):
- learn-chinese: "EASY SPANISH LISTENING PRACTICE, Spanish Book Reading" (w 3.50, t −0.03), "I Got My Fortune Told in Japan
  (Easy Spanish Vlog)" (3.42, −1.24), "Learn Spanish in 35 minutes…" (2.97, 0.37)
- personal-finance: "BITCOIN: WATCH BEFORE THE NEXT 48 HOURS!!!" (3.27, 0.90), "I Cook Dinner But My Budget Doubles Every Day" (3.35, 0.89)
- crypto: "Rust Programming Full Course" (2.86, 0.02); programming: "Your Very First Guitar Lesson" (2.98, −0.63)

Rescued (hidden → shown, correctly): "How Netflix Scales to Millions of Users (Deep Dive)" for system design (2.78, 4.67),
"Learn React With This ONE Project" for coding (2.62, 4.13), "I Tested Viral Clickbait Recipes" for recipes (2.54, 4.03).

Broken by the transcript (hidden → shown, wrongly):
- cooking: "YUMMY Foods Mukbang | Extra Huge Lobster, King Crab…" (2.79, 3.73) and "MOST SATISFYING TikTok Mukbangs" (2.76, 3.10)
  on all three phrasings: someone describing food sounds like cooking.
- system design: "Why Big Tech Is Incompatible with Democracy | TED" (1.97, 5.31): talks about systems, algorithms, scale.
- personal finance: "Most People Aren't Ready for What Crypto Does Next." (2.54, 4.08), "Top 3 Altcoins to BUY RIGHT NOW" (2.61, 3.20)
- learn Spanish: "how to start learning mandarin chinese by Yourself…" (2.47, 3.36)

Lost (shown → hidden, wrongly): tech-news "Agh, Google Made It Worse!" (2.93, −0.14) and "It's happening, Rockstar" (3.00, 0.90);
NBA "5 Game-Changing Shooting Drills…" (2.93, 1.33). After the harness re-tunes thresholds, persona errors introduced
include "Design Uber w/ a Ex-Meta Staff Engineer" and "Session Vs JWT" (system design, wrongly hidden).
Tech news is the pattern to remember: commentary transcripts do not sound like the phrase "tech news".

## Recommendation for the product

1. Score the watch page as today. If none of the user's topics (allow or block) has |w − τ| < 1, stop: no request.
2. Otherwise fetch the transcript once (cache per video), clean it, keep the first 1,800 characters; if it has fewer than
   50 distinct words, stop.
3. Three chunks of ≤ 600 characters, three embeddings, average and re-normalise → one vector; score it against each
   close-call topic exactly like a title → t. Replace that topic's score by w + 0.5·(t − 2.0).
4. Resolve allow/block as usual. Debug label: "system design: page 2.78, transcript 4.67 → 4.12 (via distributed systems)".

If requests are the concern, fetch only for topics with τ ≤ w < τ+1 (about half the requests, +3.0 [1.9, 4.3] instead of +3.5).
Build it **after** the watch-tier improvements from the other tracks and re-measure: it is the most expensive signal and
part of what it fixes today may get fixed for free.

Constants (all in the baseline's score units; every one sits on a plateau):

| constant | default | why | range that behaves the same |
| --- | --- | --- | --- |
| characters read | 1,800 | plateau 1,200 – 3,000; margin for a sponsor read or cold open in the first 600 | 1,200 – 3,000 |
| chunk size | 600 | ≈ 130 word pieces, inside the 256-piece limit | 300 – 1,200 |
| min distinct words | 50 | real speech ≥ 75, junk ≤ 48 in this corpus | 80 chars … 100 words |
| β (transcript weight) | 0.5 | page metadata counts double; joint CV picks 0.15 – 0.6 | 0.33 – 1 |
| m (neutral score) | 2.0 | 75% of on-topic close calls above, 75% of off-topic below | 2.0 – 2.8 |
| band | 1.0 | with β = 0.5 a transcript can move a score by about ±1 at most | ≥ 1 (0.5 loses ~1 pt) |

## Open risks

- **Scale dependence.** m, band and the 2.8 gate centre are in the baseline's z-units. If the combined scorer changes the
  scale, re-derive them: m = the transcript score that splits on-topic and off-topic close calls 75/25, band ≈ the largest
  shift β·|t − m| you want to allow. In baseline units m ≈ default threshold − 0.8.
- **The gain overlaps with better calibration** (point 6). Expect +1 to +2.5, and re-measure after combining.
- **Harness gate.** The harness tunes its threshold after scoring, so `best.mjs` centres the band on a constant (2.8);
  the tuned threshold ended at 3.06. The product-faithful measurement is the strictness sweep in point 4.
- **Model truncation.** The task brief says 256 word pieces; the harness model actually truncates at 512
  (`probe-truncation.mjs`: the embedding stops changing after about 2,800 characters). 600-character chunks are unaffected
  by either limit; the "one text" rows above 1,200 characters would behave like the 1,200 row in a 256-piece product.
- **Non-English transcripts on non-language topics** are untested and likely vetoed wrongly. If the caption track's
  language code is available in the player response, skip non-English tracks; needs data to confirm.
- **Topics defined by format, not vocabulary** (tech-news −4.8 F1, mukbang: eating sounds and food talk read as cooking).
  The transcript says what is talked about, not what kind of video it is.
- **Availability and cost in the extension.** I measured only the value of the text. One request of roughly 10 KB per minute
  of video for the whole track (the first two minutes are all that is used); whether the caption endpoint is reachable
  from the extension without extra tokens was not tested. 190/215 videos had captions, 179 (83%) usable.
- **Small sample.** 13 rescued / 18 broken pairs on the lower half is too few to say that half is useless or useful.
  Constants were chosen on the dev split (on plateaus, checked on both topic folds and both persona halves), not on a third set.
- **Imports.** `best.mjs` imports only `../../lib` and this directory, but `common.mjs` imports `src/engine/lexicon.ts` and
  `reference-corpus.ts` directly, exactly as `eval/lib/baseline.mjs` does, because lib does not re-export the anchors needed
  to score a centroid vector.

## Files

| file | purpose |
| --- | --- |
| `best.mjs` | the recommended scorer (`makeScorer`, `makeScorerWith`, `TRANSCRIPT`); prints the report tables |
| `common.mjs` | transcript clean-up, chunking, usable-transcript filter, baseline topic models, vector scoring |
| `table.mjs` | precomputed (video, phrase) → {w, t} tables, joint CV, paired bootstrap |
| `lab.mjs` | first pass: representations and fusion rules through the harness (`representation`, `title`, `fusion`) |
| `band.mjs`, `explore-distributions.mjs` | score distributions and close-call AUC per representation |
| `fusionlab.mjs`, `boot.mjs` | controls, weight sweep with joint CV, gate widths, bootstrap of amount / pooling / title |
| `extras.mjs` | veto-only rules, usable-transcript filters, S-norm base, per-topic-oracle check |
| `decide.mjs`, `neutral.mjs` | half-band AUC, strictness sweep, fixed neutral point |
| `final-rep.mjs`, `final-checks.mjs`, `analyze.mjs` | final representation table, halves and bootstrap, flips, per topic, populations |
| `probe-truncation.mjs`, `check-tiers.mjs` | where the model truncates; best.mjs equals the baseline on tiers without a transcript |

One negative result not in the tables: applying the rule around each topic's own oracle threshold without re-tuning lowers
oracle F1 (90.4 → 86.4 – 87.5, `extras.mjs D`). Those thresholds are fitted to w on the same ~13 positives, so this mostly
shows that the transcript cannot improve on a per-topic threshold that already overfits; with re-tuning oracleF1 is 90.8.
