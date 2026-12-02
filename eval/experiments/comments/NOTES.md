# Comments track: do top comments help decide what a video is about?

## Verdict

**Mostly no. One narrow use survives: a rescue-only tie-breaker at strict settings.**

- Comments are not just reactions. On their own they rank videos almost as well as a title does (mAP 83.0% against 87.0% for title + channel). 39% of comments under an on-topic video score ≥ 2.0 for the topic, against 2% under other videos.
- That signal is largely the same signal the watch page already has (correlation with the watch score 0.5–0.7 per topic), and it is weakest exactly where the watch score is weakest: tech-news AP 43% from comments against 66% from the watch page, mukbang 45% against 68%.
- **Averaging comments into the score does not help.** No weight beats the baseline consistently, and the heavier weights lose.
- **Letting comments veto a match is harmful.** At a threshold of 3.0 a veto removes 8 false alarms and creates 15 misses. People commenting under a mukbang or a tech-drama video do not name the topic; silence is not evidence of absence.
- **Letting comments rescue a near miss helps a little.** At a threshold of 3.0 it fixes 15 misses and creates 5 false alarms (10 against 3 distinct videos); at 3.5 it is 30 against 10. At 2.5 it is 5 against 2, and at 2.0 or below it does nothing by construction. The default strictness in the product today is 1.5, where the rule never fires.
- Like-weighting and length filtering make no measurable difference. Centroids are worse than the mean of the three most topical comments; the mean of all comments is the worst aggregate.

If the team wants the last points of recall at strict settings, ship `best.mjs`. If the comment request is awkward to build or maintain, skip comments entirely; little is lost. I would spend the request budget on other evidence first.

## The rule in `best.mjs`

```
S_watch = today's watch score (unchanged)
C       = mean of the 3 highest comment scores among the first 12 top comments
          (each comment scored against the topic exactly like a title; needs ≥ 3 comments)
S       = max(S_watch, min(C, S_watch + 1.5))   if S_watch ≥ 2.0 and C ≥ 3.5
        = S_watch                               otherwise
```

Thresholding `S` at the user's strictness τ gives the same decisions as the lazy product rule: only when `2.0 ≤ S_watch < τ`, fetch the comments, and count the topic as matched iff `C ≥ max(τ, 3.5)`. The scorer is threshold-free, so it runs in the standard harness unchanged, and the product only pays on close calls.

| constant | default | why |
| --- | --- | --- |
| comments read | first 12 | Budget: 12 comments + the 2 watch texts is about a dozen embeddings. 5 → no effect, 8 → under half the gain, 20 → more rescues but a worse fix:break ratio (21:13 against 15:5 at τ = 3). |
| top-k | 3 | One enthusiastic comment is not evidence; the max needs a much higher floor and rescues less. The mean of all comments drowns in reactions. |
| comment floor | 3.5 | Cleared by 59% of on-topic video × topic pairs and 0.4% of unrelated ones (99th percentile of unrelated pairs: 3.1). **The sensitive constant**: at 3.0 breaks outnumber fixes (19:25 at τ = 3), at 4.0 almost nothing is rescued (2:2). |
| watch minimum | 2.0 | The page must already look related. With a watch score of 1.5–2.0 only one video in ten belongs to the topic (fewer further down), and rescues there went 1 right, 3 wrong. A minimum of 1.5 adds that small harm back at τ = 2.0; 2.5 loses a third of the fixes at τ = 3 (10:3 instead of 15:5). |
| lift cap | 1.5 | Slider maximum (3.5) minus the watch minimum. Changes no topic decision; it stops comment evidence outranking a strong watch score for another topic when whitelist and blacklist are compared. |

The rule applies to both lists. Tested separately: "Show me" topics only fixes 35 persona decisions and breaks 8; "Never show me" topics only fixes 18 and breaks 7 (measured with cap 1.0, before the watch minimum was added).

Debug label: `score.explain(video, phrase)` returns the watch score, the comment evidence and the best comment, for a label such as *matched cooking via comment "<the best-matching comment>"*

## Results

Development split, 215 videos, 12 topics × 3 phrasings. `node eval/experiments/comments/best.mjs`

| variant | tier | mAP | macroF1 | cvMacroF1 | oracleF1 | persona acc | wrongly shown | wrongly hidden |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| baseline | watch | 91.6 | 78.8 | 74.9 | 90.4 | 96.7 | 6.2 | 14.0 |
| **rescue tie-breaker (best.mjs)** | watch+comments | **92.2** | **80.5** | **78.1** | 90.9 | **97.5** | 6.1 | 12.4 |
| comments only, top-3 mean of 20 | watch+comments | 83.0 | 70.3 | 68.0 | 83.2 | 95.5 | 9.0 | 22.2 |
| comments only, max | watch+comments | 80.0 | 68.2 | 67.8 | 79.6 | 95.5 | 8.7 | 27.0 |
| comments only, centroid | watch+comments | 80.6 | 67.2 | 65.5 | 79.2 | 94.6 | 8.9 | 29.2 |
| comments only, mean of all | watch+comments | 78.2 | 61.5 | 51.7 | 77.2 | 94.3 | 10.9 | 36.9 |
| comments only, like-weighted top-3 | watch+comments | 83.0 | 70.3 | 68.3 | 83.3 | 95.6 | 9.0 | 24.6 |
| comments only, top-3 of comments ≥ 8 words | watch+comments | 82.3 | 69.3 | 67.2 | 82.6 | 95.4 | 9.2 | 26.2 |
| comments only, first 1,000 characters as one text | watch+comments | 79.4 | 67.3 | 65.6 | 79.3 | 94.8 | 8.8 | 32.0 |
| always: 0.8·watch + 0.2·top-3 | watch+comments | 92.4 | 79.2 | 76.5 | 91.3 | 96.9 | 6.5 | 13.5 |
| always: 0.65·watch + 0.35·top-3 | watch+comments | 92.3 | 78.5 | 72.1 | 91.1 | 96.9 | 6.9 | 14.3 |
| always: 0.5·watch + 0.5·top-3 | watch+comments | 91.9 | 78.7 | 72.7 | 90.7 | 97.0 | 7.2 | 15.9 |
| always: 0.5·watch + 0.5·centroid | watch+comments | 90.8 | 76.5 | 71.8 | 89.5 | 95.8 | 7.6 | 15.1 |
| always: 0.5·watch + 0.5·mean of all | watch+comments | 91.1 | 75.9 | 69.5 | 90.0 | 95.7 | 8.2 | 13.3 |
| always: max(watch, top-3), no floor, no band | watch+comments | 91.8 | 80.2 | 79.7 | 90.1 | 97.0 | 7.2 | 17.4 |
| rescue of 20 comments, floor 3.5, any watch score (no band) | watch+comments | 92.4 | 80.2 | 75.7 | 90.8 | 97.0 | 7.2 | 17.4 |

Both persona halves move the same way on accuracy (A 96.6 → 97.6, B 96.9 → 97.5). Wrongly hidden does not: half A 4.3 → 6.9, half B 23.7 → 17.8, because the fused score's best threshold is higher (2.80 → 2.97 in the harness, 2.95 → 3.4 on the slider grid), which trades misses on easy topics for fewer false alarms. Wrongly shown: A 7.0 → 7.1, B 5.3 → 5.1.

`cvMacroF1` is too unstable to rank these variants: the two topic halves pick thresholds of 2.1 and 3.35 for the baseline, and near-identical rescue variants land anywhere between 73.7 and 78.5. I rely on macroF1, mAP, the persona halves and the fixed-threshold counts below.

Paired bootstrap over videos (300 resamples), best.mjs minus baseline: macroF1 at each side's best threshold +1.9 points (90% interval +0.6 to +3.5, positive in every resample); cvMacroF1 +1.6 points (−0.9 to +4.3, positive in 90% of resamples). This is optimistic, because the constants were chosen on the same videos.

### Fix versus break at a fixed threshold (`07-examples.mjs`, `12-absolute-band.mjs`, `14-veto.mjs`)

The user's strictness stays where it is; only comments change decisions. Counts are over video × topic × phrasing, with distinct video × topic pairs in brackets.

| threshold τ | baseline macroF1 | rescue (best.mjs): fixed / broken | macroF1 | veto (hide if τ ≤ watch ≤ τ+1 and top-3 of 20 < 2.0): fixed / broken | macroF1 | close calls that fetch |
| --- | --- | --- | --- | --- | --- | --- |
| 1.5 | 69.6 | 0 / 0 | 69.6 | not run | | 0% |
| 2.0 | 74.5 | 0 / 0 | 74.5 | 51 / 14 | 75.2 | 0% |
| 2.5 | 78.2 | 5 / 2 (4 / 1) | 78.8 | 18 / 17 | 76.7 | 2.0% of decisions |
| 3.0 | 78.6 | 15 / 5 (10 / 3) | 80.5 | 8 / 15 | 76.7 | 3.5% |
| 3.5 | 76.1 | 30 / 10 (20 / 6) | 80.1 | 3 / 5 | 75.4 | 4.8% |

The veto's apparent gain at τ = 2.0 is what simply raising the threshold to 2.5–3.0 gives without comments (78.2–78.6).

Under the harness protocol, where each side gets its own cross-validated threshold, the rescue fixes 60 topic decisions (13 misses, 47 false alarms) and breaks 16 (13 new misses, 3 new false alarms). Most of those 47 come from the higher threshold the fused score allows, not from comments directly. At persona level: 131 errors fixed, 49 new.

Fetch rate at persona level: 7.0% of persona × video pairs at the tuned thresholds. This corpus was collected around the topics, so a real feed would be lower per video, but a user's own watch pages are on-topic more often than a feed.

### Tie-breaker versus always

- Bounding the rescue to close calls is at least as good as applying it everywhere. With 20 comments and floor 3.5: lift capped at 1.5 gives persona accuracy 97.1, wrongly shown 6.4, wrongly hidden 11.0; uncapped gives 97.0, 7.2, 17.4. The banded rule costs a request on a few percent of pages instead of all of them.
- Inside the close-call band (|watch − τ| ≤ 0.5, thresholds from the other half of the topics) the top-3 comment score separates positives from negatives better than the watch score does: AUC 0.81 against 0.67. The mean of all comments reaches 0.70, the centroid 0.73, the max 0.78. That is why a tie-breaker has anything to offer, and why top-3 is the aggregate to use.
- The same diagnostic gives AUC 0.78 just above the threshold, which suggested a veto. It does not survive a real rule: the low-comment-score positives are mukbang (7 of the 15 new misses at τ = 3) and tech-news (4).

### Real cases at τ = 3.0

Fixed (hidden by the watch score, rescued by comments):

- "Why This Simple Italian Pasta Tastes So Good" (Denis Prokopyev), cooking. Watch 2.19, comments 4.44, via a comment quoting a cooking proverb.
- "Spaghetti Cacio e Pepe - Chef in Rome shares easy Pasta Recipe" (Aden Films), cooking / recipes. Watch 2.94, comments 3.58.
- "React Tutorial Full Course - Beginner to Pro" (SuperSimpleDev), coding. Watch 2.45, comments 3.94.
- "Python Tutorial for Beginners - Learn the basics in 20 Min" (Tech With Tim), software development. Watch 2.64, comments 3.69.
- "Beginner System Design Interview: Design Bitly w/ a Ex-Meta Staff Engineer" (Hello Interview), scalable backend systems. Watch 2.52, comments 3.68.
- "Garrick Ohlson Ballade n.1 in G Minor Op.23 Chopin And His Europe" (Zanellato), piano recitals. Watch 2.50, comments 3.61.
- "ASMR MUKBANG BLACK BEAN FIRE NOODLES & CHICKEN NUGGETS (No Talking) EATING SOUND" (Zach Choi), food challenges. Watch 2.34, comments 3.56.
- "When A 17 Year Old Luka Doncic Had To Guard MVP Westbrook" (JxmyHighroller), NBA. Watch 2.90, comments 4.23.
- "Roth IRA Explained Simply for Beginners" (ClearValue Tax), index fund investing. Watch 2.06, comments 3.51.

Broken (correctly hidden by the watch score, wrongly rescued). Every one is a sibling topic:

- "Learn Spanish in 35 minutes: The 100+ everyday Spanish sentences you need to know" (Butterfly Spanish) shown for *Chinese language learning* and *mandarin chinese lessons*. Watch 2.97, comments 3.69, via a joking comment about learning Spanish.
- "how to start learning mandarin chinese by Yourself for Free as a complete beginner" (baobaopearly) shown for *Spanish language learning* and *learn Spanish*. Watch 2.47, comments 4.44, via a comment that mentions switching Duolingo from Spanish.
- "Most People Aren't Ready for What Crypto Does Next." (Altcoin Daily) shown for *investing*. Watch 2.65, comments 3.82. A user who lists investing and blocks crypto still has it hidden by the blacklist.
- At τ = 3.5 additionally: "EASY SPANISH LISTENING PRACTICE, Spanish Book Reading" (Spanish After Hours) for *learn Mandarin*; "Learn Chinese in 5 Hours (for Beginners) - HSK Level 1" (Conversational Chinese) for *Spanish language learning*; "Guitar Lesson 1 - Absolute Beginner? Start Here!" (Andy Guitar) for *programming tutorials*, via a comment asking for an easier lesson.

Not helped at all: tech-news (0 fixes; F1 38.1 → 35.0 after the threshold moves) and most of mukbang. Viewers of "Life Lessons From Big Tech Workers Who Got Laid Off" talk about retirement savings, not tech news.

## What I tried, in order

1. `01-comments-only.mjs`: comments alone, eight aggregates, with length filters and with fewer comments. Top-3 mean is best; likes and length do not matter; fewer comments is worse (first 5: mAP 74; first 10: 80; all 20: 83).
2. `02-distributions.mjs`: per-topic AP and score distributions. Comment scores share the watch scale but have a heavier tail on unrelated videos (90th percentile 1.64 against 0.70).
3. `03-fusion-always.mjs`: weighted averages and max, ten aggregates × five fusions through the harness. No average wins consistently; only max-style fusion does.
4. `04-band-diagnostic.mjs`: AUC inside the close-call band.
5. `05-tiebreak.mjs`, `taukit.mjs`: threshold-aware evaluation of average / rescue / veto, banded and always. Rescue is the only mode that is never worse; average and veto are flat or negative.
6. `06-fixed-threshold.mjs`: fix/break at fixed thresholds. Showed that a margin relative to τ fails at relaxed thresholds and that an absolute floor near 3.5 is what matters.
7. `08-sibling-contrast.mjs`: tried to remove the sibling errors by requiring the comments to match the user's topic better than its 8 nearest knowledge-base neighbours. **Negative**: it removes fixes and breaks in equal proportion (τ = 3: 22 / 16 → 9 / 5 strict, 16 / 11 lenient), because the neighbours mix siblings (learn Italian) with sub-topics (Italian food under cooking, web development under software development).
8. `09-candidate.mjs`, `10-budget-and-base-rate.mjs`, `11-final-checks.mjs`, `12-absolute-band.mjs`: sensitivity to the constants, how many comments, which list, and the absolute watch minimum that makes the rule inert at relaxed settings.
9. `14-veto.mjs`: plain veto with four aggregates and five cut-offs. Negative at every useful threshold.
10. `13-final.mjs`: the recommended rule measured every way quoted here.

## Open risks

- **The floor is fragile.** The benefit sits in a narrow window of comment evidence (3.5 to 4.0 holds 13 of the 15 fixes at τ = 3). The floor is a z-score on today's anchors; if the base scorer changes scale, or a topic has unusual anchors, 3.5 is wrong. Re-derive it as the 99th percentile of top-3 comment evidence on unrelated videos, which needs no labels.
- **Measured on today's baseline only.** A stronger base scorer will shrink the pool of near misses, and the comment gain with it. A base scorer that already separates sibling topics would also remove most of the wrong rescues, so the ratio could go either way. Re-measure after the base changes.
- **Selection.** Five constants were settled on 215 videos (about 13 positives per topic), and the bootstrap interval ignores that. Neighbouring settings all point the same way on macroF1 and mAP, but expect less on the held-out topics.
- **Useless at the current default.** The shipped strictness is 1.5 and the rule only acts above 2.0. Its value depends on the product moving to a stricter default, which the baseline's own best threshold (about 2.8–3.0) suggests it should.
- **Sibling topics.** A user who lists one language, one instrument or one kind of investing will occasionally be shown its sibling. Not fixable inside this track.
- **Comments unavailable.** 4 of 215 videos have none, 8 have fewer than the 3 the rule needs, and 19 have fewer than 12; comments can be disabled, and fresh uploads have few. The rule then falls back to the watch score, so behaviour differs by video age.
- **Language.** Comments in another language than the topic phrase (Spanish comments under Spanish lessons) score low with this English-centric model; the rule simply does not fire.
- **Not tested**: replies, comment timestamps, the pinned creator comment as a separate signal, and what YouTube returns when the comment request is made without scrolling.
