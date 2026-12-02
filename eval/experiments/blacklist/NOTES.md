# Track "blacklist": combining "Show me" and "Never show me" topics

## Recommendation

**Best match wins; the block list wins ties.** With `a` = best "Show me" score and `b` = best "Never show me" score
(same scorer, same scale):

| mode | rule | default |
| --- | --- | --- |
| whitelist (one or more "Show me" topics) | show iff `a >= tau` and `a - b > margin` | `margin = 0.25` (about 0.1 x the default threshold) |
| blocklist-only (no "Show me" topic) | hide iff `b >= tauBlockOnly` | `tauBlockOnly = tau` |

- In whitelist mode the block list has **no threshold of its own**. A never-show topic hides a video exactly when it
  explains the video at least as well as the best show-me topic.
- Slider (`s` = strictness offset, 0 = default, positive = stricter): whitelist `tau = tau0 + s`, margin fixed;
  blocklist-only `tauBlockOnly = tau0 - s` (mirrored), so "stricter" always means "hides more".
- Debug label: `hidden: "crypto trading" 4.31 beats "investing" 3.45`.

This is the shipping rule with one condition removed (`b >= tau`) and the margin halved (0.5 to 0.25). On the harness's
cross-validated persona metric it is **indistinguishable from the shipping rule** (2 decisions differ out of about
10,000 per tier). The value of this track is mostly negative results: what not to build.

## What I tried

Everything is on the development split, tiers `card` and `watch`, baseline scorer, with a second scorer
(`scorer.mjs`: baseline + knowledge-base terms and example titles as anchors; cvMacroF1 76.4 card / 80.6 watch) and
raw cosine used only to check that conclusions are not artefacts of one scorer.

Rule families (`rules.mjs`), all with offsets relative to `tau`:

1. no block list (lower bound)
2. absolute veto: hide if `b >= tau`
3. absolute veto with a separate block threshold `tau + db`
4. comparative (shipping): `b >= tau + db` and `b >= a - margin`
5. pure difference: `b >= a - margin`
6. ratio: `b >= rho * a`
7. two-zone: difference, or `b >= tau + dSure` ("unmistakably blocked")
8. soft penalty: `a - lambda * max(0, b - tauBlock) >= tau`

### 1. What each veto actually does (the most informative measurement)

The block list only matters for videos that pass the allow threshold. Pooled over the 15 carve-out persona variants,
at the scorer's own threshold: **useful vetoes** (video should be hidden) and **false vetoes** (video should be shown).
`vetoes.mjs`, `scale.mjs`.

| rule | baseline card (205 show / 49 hide pass) | baseline watch (239 / 93) | KB scorer card (197 / 42) | KB scorer watch (223 / 45) |
| --- | --- | --- | --- | --- |
| absolute veto `b >= tau` | 29 useful, 14 false | 52, 24 | 16, **25** | 22, 16 |
| veto, block threshold `tau + 1` | 16, 6 | 40, 8 | 12, 0 | 14, 0 |
| shipping (`b >= tau`, margin 0.5) | 29, 4 | 50, 8 | 16, 8 | 20, 6 |
| difference, margin 0 | 24, 2 | 46, 6 | 16, 8 | 18, 4 |
| **difference, margin 0.25** | **29, 2** | **52, 6** | 16, 8 | 18, 6 |
| difference, margin 0.5 | 29, 6 | 54, 10 | 16, 12 | 20, 8 |
| difference, margin 1 | 30, 10 | 58, 12 | 16, 20 | 22, 18 |
| ratio `b >= 0.9 a` | 29, 2 | 52, 6 | 16, 8 | 20, 8 |

- The absolute veto catches the same videos as the difference rule but makes roughly 3 to 7 times more false vetoes. With the
  KB scorer on cards it does more harm than good (16 useful, 25 false).
- A **separate block threshold adds nothing** once the comparison is in place: for every margin, `db <= -0.5` gives
  exactly the pure-difference numbers and `db >= 0.5` only loses useful vetoes on the baseline. A higher block
  threshold on its own (`tau + 1`) is a safe but weak veto: it loses a quarter to a half of the useful vetoes.
- The ratio rule equals the difference rule at its best setting and needs a meaningful zero, so it is not worth it.
- Two-zone: a "sure block" zone at `tau0 + 1.5` or above added 0 useful and 0 false vetoes in every scorer and tier; at
  `tau0 + 1` it added 0 useful and 4 false ("Investing 101", "5 Easy Dinners You Can Make Without a Recipe"). No
  measurable benefit, so it is left out.
- Soft penalty: never better than difference in cross-validation, two parameters instead of one.
- Margin as a fraction of the scorer's threshold (three scorers, `scale.mjs`): the plateau is 0 to 0.15 x tau for the
  baseline, KB scorer and raw cosine alike (raw cosine: difference at 0.1 x tau 36 useful / 4 false, absolute veto
  40 / 29). Hence `margin = 0.25`, to be rescaled as 0.1 x tau0 if the final scorer changes scale.
- The best margin does not move with the slider (`vetoes.mjs baseline -0.8`): at `tau - 0.8` net useful minus false is
  76 / 81 / 82 / 72 (card) for margins 0 / 0.25 / 0.5 / 0.75. At `tau + 0.8` nothing blocked passes the allow threshold
  any more, so the block list is idle. The margin is therefore a constant, not a slider function.

### 2. Persona metrics, harness cross-validation (tune on one persona half, test on the other)

Only `tau` tuned, rule constants fixed (`tauonly.mjs`). Columns: accuracy / wrongly shown / wrongly hidden.

| rule | card, all personas | card, carve-outs | watch, all personas | watch, carve-outs |
| --- | --- | --- | --- | --- |
| no block list | 95.5 / 13.1 / 24.0 | 95.8 / 0.8 / 40.3 | 95.8 / 13.4 / 17.4 | 96.0 / 1.8 / 29.5 |
| absolute veto | 96.4 / 6.1 / 23.8 | 95.8 / 0.5 / 42.9 | 96.6 / 6.2 / 15.4 | 96.4 / 1.1 / 29.4 |
| shipping (`b >= tau`, margin 0.5) | 96.5 / 6.1 / 23.0 | 96.1 / 0.5 / 40.1 | 96.7 / 6.2 / 14.0 | 96.7 / 1.2 / 25.0 |
| **difference, margin 0.25** | 96.5 / 6.1 / 22.7 | 96.1 / 0.5 / 39.4 | 96.7 / 6.2 / 14.0 | 96.7 / 1.2 / 25.0 |

`best.mjs` through `report()` (reference: 96.5 / 6.1 / 22.7 card, 96.7 / 6.2 / 14.0 watch):

| variant | card | watch |
| --- | --- | --- |
| recommended, tau cross-validated | 96.5 / 6.1 / 22.7 | 96.7 / 6.2 / 14.0 |
| recommended, tau fixed at the scorer's topic-level threshold | 96.7 / 5.9 / 19.2 | 96.9 / 5.8 / 11.7 |
| absolute veto, same fixed tau | 96.6 / 5.9 / 20.5 | 96.7 / 5.8 / 13.7 |
| shipping constants, same fixed tau | 96.7 / 5.9 / 19.4 | 96.9 / 5.8 / 11.9 |
| no block list, same fixed tau | 95.5 / 13.7 / 18.8 | 95.4 / 14.6 / 10.8 |

Scorer metrics are the baseline's and do not change (card mAP 87.0, cvMacroF1 73.8; watch 91.6, 74.9).

Reading: at persona level every comparative rule is within noise of the others. The absolute veto is consistently worse
on "wrongly hidden" for carve-outs (+3 to +7 points at fixed tau, in both tiers and both scorers) for no gain in
"wrongly shown". When the full grid is tuned freely (`final.mjs`, `compare.mjs`) the two persona halves pick very
different rule parameters (margin 0.25 on one half, 0.75 to 1 on the other), which is the sign of an under-determined
fit: one more reason to fix the constant rather than tune it.

Paired check (`paired.mjs`): 2 scorers x 2 tiers x 3 slider positions x 15 carve-out variants = 180 comparisons, not
independent. Recommended rule makes fewer / more errors than: absolute veto 70 / 9, no block list 93 / 18, shipping
17 / 7, margin 0 18 / 4, margin 0.5 26 / 18, margin 1 52 / 23, ratio 0.9 4 / 4.

### 3. Blocklist-only threshold (`blockonly.mjs`)

Hide iff `b >= tau + dOnly`. Two blocklist-only personas (x3 phrasings) and, for more evidence, each of the 12 dev
topics as a one-topic blocklist. Baseline scorer, card (watch behaves the same):

| dOnly | 2 personas: missed blocks / over-hidden | 12 single-topic lists: missed / over-hidden / accuracy |
| --- | --- | --- |
| +0.5 | 50.6 / 0.5 | 33.1 / 0.3 / 97.5 |
| **0** | 39.9 / 1.1 | 25.4 / 0.8 / 97.5 |
| -0.5 | 34.1 / 2.7 | 20.9 / 2.0 / 96.7 |
| -1 | 27.9 / 5.0 | 16.1 / 3.6 / 95.5 |

- Accuracy-tuned cross-validation picks `dOnly` between -0.25 and +0.5 in every scorer and tier; balanced-error tuning
  picks -0.25 to -2. So the answer depends on the cost ratio, not on the data.
- In video counts: lowering the threshold by 0.5 hides about 4 extra innocent videos for every extra blocked video
  caught on this corpus, and a real feed has fewer blocked-topic videos than this corpus, so the exchange is worse there.
  Default: the same threshold as the allow list (`dOnly = 0`), and let the mirrored slider move it.
- The misses are scorer misses, not threshold misses: "Scaling Slop", "Why Xbox is Dying", "Eating Happy Meals in my
  car... until i'm Happy" score below `tau - 1` for their block topic.

## Real failure cases (baseline scorer)

False vetoes the absolute veto makes and the recommended rule avoids (card, tau 2.67):

- "Investing 101" [Ben Felix]: investing 5.09, crypto trading 3.91
- "Index Fund Investing 101: The Complete Course" [John's Money Adventures]: investing 6.91, crypto trading 3.58
- "5 Easy Dinners You Can Make Without a Recipe" [Allrecipes]: recipes 5.20, food challenges 3.86
- "The Biggest Myths in Personal Finance" [Ben Felix]: investing 4.06, crypto trading 3.36

False vetoes the recommended rule still makes:

- "Meals So Easy A College Student Could Make It" [Joshua Weissman]: recipes 4.01, food challenges 4.03 (card and watch)
- "I Cook Dinner But My Budget Doubles Every Day" [Joshua Weissman]: recipes 3.24, food challenges 4.08 (watch)
- "Let's Talk About the Tech Sell-Off" [The Plain Bagel]: investing 2.91, crypto trading 3.56 (watch)
- KB scorer: "Learn React With This One Project" [Web Dev Simplified]: coding 3.77, tech industry drama 3.85

Correct vetoes: "Best 10 Altcoins To Invest In For 2027" (investing 3.45, crypto trading 4.31), "Grant Cardone:
MASSIVE WARNING To Bitcoin & Real Estate Investors" (personal finance 2.82, cryptocurrency 3.14), "ASMR MUKBANG | Fried
Chicken, Triple Cheeseburger..." (cooking 3.01, mukbang 5.93).

Blocked videos still shown (no rule on these two numbers can catch most of them):

- "Scaling Slop" [The PrimeTime]: scalable backend systems 4.86, tech commentary 0.85
- "No AI Slop Manifesto" [The PrimeTime]: coding 3.05, tech industry drama 2.26 (card); 4.76 vs 2.26 (watch)
- "The wild world of tech in 2027..." [Fireship], watch: coding 3.78, tech industry drama 3.25 (an absolute veto or a
  margin of 0.75 would catch it, at the price of the false vetoes above)
- "beginners vs. pros doing the FIRE noodles challenge" [teabang]: cooking 2.77, mukbang 1.12
- "Eating Happy Meals in my car... until i'm Happy" [Matt Stonie], watch: cooking 2.81, mukbang -1.77

After the recommended rule, 20 (card) and 41 (watch) should-hide decisions still pass; 19 of 20 and 33 of 41 have a
block score more than 1 below the threshold. **The bottleneck is how well the block topic is scored (tech news,
mukbang), not the combination rule.**

## Side findings for the other tracks

- KB anchors (terms + example titles, as extra `term` anchors in the baseline formula) lifted cvMacroF1 from 73.8 to
  76.4 (card) and 74.9 to 80.6 (watch), mukbang AP 58.5 to 84.3. It also inflates scores of sibling topics, which is
  exactly where the absolute veto broke. Not this track's deliverable; `scorer.mjs` is only a robustness check.
- Near-ties are where the errors are (`extra.mjs`): decisions with `|a - b - margin| < 0.5` are 6 to 8 percent of the
  videos passing the allow threshold and are wrong 30 to 63 percent of the time on watch and with the KB scorer, against
  9 to 13 percent elsewhere. On baseline cards there is no such enrichment (11 vs 9 percent). `isCloseCall()` in
  `best.mjs` marks them as candidates for paid evidence; whether that evidence helps is another track's question.

## Open risks

- No development video is labelled "yes" for both an allow and a block topic of the same persona (only a handful are
  borderline for the allow topic and yes for the block topic). The case "genuinely both, allow score much higher"
  ("Index funds vs Bitcoin") is untested: the recommended rule shows it, an absolute veto would hide it.
- Only three topic pairs (programming / tech news, investing / crypto, cooking / mukbang), and the tech-news half
  produces almost no vetoes with any rule, so the evidence is mostly from two pairs. Differences between margins 0,
  0.25 and 0.5 are noise.
- The rule compares scores of two different topics, so it needs cross-topic calibration. A topic with many anchors
  (KB match) scores systematically higher than one without ("tech industry drama" mapped to a KB entry beat "coding"
  on a React tutorial). Any scorer change that alters per-topic offsets should be re-checked with `vetoes.mjs`.
- The margin is in score units. If the final scorer is not z-like, rescale to about 0.1 x its default threshold.
- The mirrored slider in blocklist-only mode is a product-semantics choice supported by a smooth trade-off curve, not
  by a user study.
- A user switching from blocklist-only to adding one "Show me" topic changes mode completely (from "show all but" to
  "show only"). That is inherent to the two-list design and should be explained in the UI.

## Files

- `best.mjs`: `makeScorer` (baseline), `resolve`, `decide` (with reasons), `thresholds` (slider), `isCloseCall`,
  `grid`, `params`; prints the `report()` tables.
- `rules.mjs`: all rule families and grids. `common.mjs`: shared evaluation plumbing.
- `vetoes.mjs`, `scale.mjs`, `paired.mjs`, `tauonly.mjs`, `final.mjs`, `compare.mjs`, `blockonly.mjs`, `extra.mjs`,
  `pairs.mjs`: the experiments above (each takes `baseline` or `kb` where relevant).
- `scorer.mjs`: baseline + KB anchors, robustness check only.
