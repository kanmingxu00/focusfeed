# Scoring bake-off: reports and verifications

Ten independent research tracks on the development split, each followed by an independent skeptical verification.
Baseline (shipping scorer): card mAP 87.0 / macroF1 76.9 / cvMacroF1 73.8 / persona accuracy 96.5 / wrongly shown 6.1 / wrongly hidden 22.7;
watch 91.6 / 78.8 / 74.9 / 96.7 / 6.2 / 14.0.

---

## Track: fields — Which watch-page fields matter and how to turn them into text

Code and notes: `eval/experiments/fields/` (best.mjs, NOTES.md, verify/)

### Researcher's report (confidence: medium)

**Recommendation.** On the watch page embed four texts: "title — channel" (reused from the feed card), "Category: title — channel", "title — channel. all tags, hashtags", and "title — channel. first 600 characters of the raw description". Take the max, with the three watch-only texts handicapped by 0.5. Do not embed chapters, do not clean the description, do not split tags. Versus today's two-text recipe: macroF1 78.8 to 82.2 (paired bootstrap +3.6, 90% interval +2.1 to +5.0), cvMacroF1 74.9 to 80.3, wrongly hidden 14.0 to 12.6; mAP 91.6 to 92.2 is within noise. Tags are worth most, then description, hashtags, category; chapters add nothing. Card tier is unchanged.

**Mechanism.**

clean(x) = collapse whitespace, trim. card = title + " — " + channel (title alone if no channel).

Texts, each omitted when its field is empty:
1. T0 = card.
2. T1 = category + ": " + card.
3. T2 = card + ". " + tagList, where tagList = all tags (cap 40) followed by hashtags, joined with ", ". Each hashtag has "#" removed, "_" replaced by a space, and a space inserted at lower/digit-to-upper boundaries ("#PythonForBeginners" becomes "Python For Beginners").
4. T3 = card + ". " + clean(description).slice(0, 600). Nothing is removed: URLs, promo lines and timestamps stay.

Per-text score s(T, topic) is the shipping calibration unchanged: for each anchor a, z = (cos(T,a) − mean_a)/std_a − 0.5·max(0, nearestBackground − cos(T,a))/std_a; topic score = max(name, 0.6·bestTerm + 0.4·name).

Combine: score = max( s(T0), max(s(T1), s(T2), s(T3)) − 0.5 ). Debug label "via" = whichever text won: title, category, tags or description.

Constants: description 600 chars (about 157 word pieces median; fits a 256-piece window for 98% of videos; 300 and 1000 score the same). Tags: all (YouTube caps the list near 500 chars). Handicap 0.5 z-units: a max over three more texts drifts up, about +0.7 at p95–p99 on unrelated topics; 0.5 moves the watch page's best threshold (2.63) onto the feed card's (2.67) and guarantees watch score ≥ card score. Use 0 if tiers get separate thresholds. On feed cards only T0 exists.

**Parameters.** descriptionChars = 600 (raw, whitespace-collapsed, nothing stripped); maxTags = 40 (effectively all); hashtags appended to the tag list = true; category text = true; watchHandicap = 0.5 z-units (0 if card and watch tiers get separate thresholds); prefix for every watch-only text = "title — channel"; aggregator = max. Persona resolution: harness default resolve and grid, unchanged. All exposed in best.mjs as DEFAULTS and makeScorerWith(options).

**Results.**

| variant | tier | mAP | macroF1 | cvMacroF1 | persona acc | wrongly shown | wrongly hidden |
|---|---|---|---|---|---|---|---|
| feed card: title — channel (identical for baseline and best.mjs) | card | 87 | 76.9 | 73.8 | 96.5 | 6.1 | 22.7 |
| baseline (shipping today): card + 'title. 12 tags. description[0..300]' | watch | 91.6 | 78.8 | 74.9 | 96.7 | 6.2 | 14 |
| best.mjs: card / category / tags+hashtags / description[0..600], max with watch handicap 0.5 | watch | 92.2 | 82.2 | 80.3 | 97.1 | 5.3 | 12.6 |
| same four texts, plain max (handicap 0; best if tiers have separate thresholds) | watch | 92.2 | 83.5 | 81.9 | 97.4 | 5.2 | 13.6 |
| three texts without category, plain max: card / tags+hashtags / description[0..600] | watch | 92.1 | 82.2 | 80.7 | 97.2 | 5.6 | 13.7 |
| card + tags text only (handicap 0.5) | watch | 91.1 | 80.5 | 76.9 | 96.9 | 5.7 | 16.4 |
| card + description text only (handicap 0.5) | watch | 89.5 | 79.5 | 78.7 | 96.7 | 6.3 | 20.2 |
| card + category text only (handicap 0.5) | watch | 88.5 | 77.7 | 74.9 | 96.2 | 6.3 | 20.8 |
| single composite only: 'card. tags. description[0..300]' (no separate card text) | watch | 90 | 78.2 | 77.3 | 96.2 | 7 | 12.6 |
| title only (no channel) | card | 83 | 72.4 | 71.3 | 95.5 | 7.8 | 21.4 |

**Ablations.**

- Remove the tags text from the recommended recipe → mAP -1.8 [-3.3, -0.3], macroF1 -2.6 [-4.2, -1.2] (paired bootstrap, 90% interval); wrongly hidden 12.6 to 17.4. Tags are the most valuable watch field (add-one to card: mAP +4.1, macroF1 +3.6).
- Remove the description text → mAP -0.8 [-1.9, -0.1], macroF1 -1.2 [-2.5, -0.1]; wrongly hidden 12.6 to 15.9. Add-one to card: mAP +2.5, macroF1 +2.6.
- Remove the category text → mAP -0.3 [-0.7, 0.1], macroF1 -0.7 [-1.4, -0.1] on the narrow dev topics (borderline). On broad pseudo-topics built from unions of dev labels (music, sports, education, technology) mean AP drops 78.9 to 76.2 (music 74.5 to 65.7, sports 95.6 to 89.4).
- Category as its own text, or appended to the tag list → Alone as a second text: mAP 87.0 to 79.5, cvMacroF1 73.8 to 51.0 (harmful: 14 coarse classes). In the tag list: no effect on dev topics, and worse than no category on broad topics (74.9 vs 76.2 mean AP). Only the prefix on the short card text works.
- Tags: first 12 instead of all; hashtags dropped → 12 tags: mAP -0.6 [-1.1, -0.1], macroF1 -0.9. Monotonic in tag count (3: 89.1, 6: 90.0, 12: 90.4, 20: 90.6, all: 90.8 mAP for card + tags text). Without hashtags: mAP -0.7, macroF1 -1.0.
- Tags scored individually instead of as one string → Each tag alone: mAP 79.1 (worse than the card's 87.0) for 9 embeddings; each as 'title. tag': 89.3; groups of four with title: 89.7; one string with title: 90.4. One string wins and costs one embedding.
- Description length 300 or 1000 instead of 600 → 300: mAP -0.2, macroF1 -1.0 [-2.3, 0.1]; 1000: -0.1 / -0.2. All within noise. As card + description text: 100 chars 88.2, 300 89.8, 800 90.2, 1200 89.6 mAP. Chunking (max over 2-3 chunks) is no better than one text.
- Clean the description (strip URLs; keep only prose lines without links, timestamps or promo words) → Negative result. URLs stripped: mAP -0.5, macroF1 -0.6. Prose only: mAP -0.9 [-1.6, -0.2], macroF1 -1.3; at the threshold a prose-only text rescues 21 positives but adds 28 false matches versus 30 and 15 for raw. Link lines and channel boilerplate name the topic.
- Add chapters (appended to tags, or as a fifth text); each chapter separately → Appended: mAP 0.0, macroF1 -0.1. Fifth text: -0.2 / -0.1. Each chapter alone (first 8): mAP 77.3. Chapters add +1.6 mAP over the card alone but only 2 unique rescues once tags and description exist; descriptions usually already list them.
- Merge tags and description into one text; or use one composite with no separate card text → Merged (3 embeddings): mAP -0.5, macroF1 -1.2 [-2.5, 0.1]. Composite only: mAP 88.8 to 90.0 versus 92.2. Field order inside a merged text does not matter (91.6 vs 91.7 mAP).
- More texts: description[600..1200] as an extra text, plus chapters (6 embeddings) → mAP -0.6 [-1.2, 0.0], macroF1 -1.2 [-2.2, -0.3] relative to three texts. Each extra text under a max is another chance for a false match.
- Prefix of the watch-only texts: title only, or none → Title only: mAP -0.4, macroF1 -0.2 (noise). No prefix: macroF1 -1.2 [-2.7, 0.1]. Fields added to the card with no title at all are much worse (chapters alone -1.4 mAP versus +1.6 with title).
- Aggregator: mean, or blends of card and best other text, instead of max → Mean: mAP -1.6, macroF1 -3.1 [-5.3, -1.0]. Lift/blend/max-mean mixes at weights 0.5 and 0.75: all equal or worse than max. Per-text-type score distributions on negatives are already aligned (mean -1.6 to -1.7, p99 2.5 to 2.9), so no per-field offsets are needed.
- Watch handicap 0, 0.25, 0.75 instead of 0.5 → Best watch threshold: 3.13, 2.94, 2.79 versus 2.63 at 0.5 (card: 2.67). macroF1 at the card's threshold: 80.1, 82.2, 81.9 versus 82.3. At each variant's own threshold handicap 0 is best (83.5 vs 82.2, P=0.93). Label-free drift of the max on 300 random knowledge-base topics: +0.65 to +0.75 at p95-p99.5.

**Failure cases.**

- False match: 'Efficient training of Spoken Spanish listening' (Kendra's Language School) scores 3.94 for 'Chinese language learning' through the title text alone; sibling language topics are the largest group of false matches and no field fixes them.
- False match: 'I Got My Fortune Told in Japan (Easy Spanish Vlog)' (Dreaming Spanish) matches 'Chinese language learning' via the description (card 0.96, description 3.27 after handicap): channel boilerplate about language learning plus 'Japan' in the title.
- False match: 'Best 10 Altcoins To Invest In For 2027' (Altcoin Daily) matches 'personal finance' via tags (card 2.68 to 3.33); 'XRP WILL CHANGE HISTORY ON DEC 11TH!!!!' (Crypto Sensei) via description (card -0.24 to 3.06).
- False match through the title, unaffected by fields: 'I Cook Dinner But My Budget Doubles Every Day' (Joshua Weissman) for 'personal finance' (3.35); 'Guitar Lesson 1 - Absolute Beginner? Start Here!' (Andy Guitar) for 'programming tutorials' (3.30).
- Missed: 'They wouldn't let me attempt their Spicy Challenge..' (Matt Stonie, -1.20) and 'Only 5m48s To Finish Montreal's Biggest Pizza Slice?!' (Katina Eats Kilos, -2.74) for 'mukbang'; no field on the page says mukbang.
- Missed: 'The Real Reason NVIDIA's Board Folded' (1.02) and 'Why Xbox is Dying' (1.40), both ColdFusion, for 'tech news'; the category text is the best of the four but far below the 2.63 threshold.
- Missed: 'Rust in 100 Seconds' (Fireship) for 'programming tutorials': card -3.11, tags lift it to 2.20, still under 2.63.
- Missed: 'I Tested Viral Clickbait Recipes' (Joshua Weissman) for 'cooking': 1.26 via description.

**Risks.**

- Selection effect: dev positives were collected through topical searches and creators, so tags (present on 81%) and channel boilerplate are unusually on-topic; expect a smaller gain on a random feed, where many videos have no tags.
- The 0.5 handicap is one constant tuned on dev (flat between 0.25 and 0.5; label-free cross-check suggests about 0.7). It is in z-score units of today's calibration and must be rescaled if another track changes the calibration.
- Category: within noise on narrow topics; the broad-topic evidence uses pseudo-labels with noisy negatives and is partly circular when the phrase equals a category name. Creator-chosen categories are sometimes wrong.
- Measurement noise: the quantized model returns slightly different vectors for the same text in a different batch (cosine 0.9985); 33 such texts moved the baseline's cvMacroF1 from 74.9 to 76.2 with mAP unchanged. I relied on paired bootstrap intervals and a 40-split cvMacroF1 (80.7 for best.mjs versus 76.3 baseline).
- The mAP gain over the baseline (+0.7, interval -0.2 to +1.7) is not significant; the improvement is in decisions at a threshold (macroF1, wrongly hidden), not in ranking.
- Creator-written text cuts both ways: of the 26 false matches the watch-only texts add, the description passes 15 and the tags 12.
- The shipped tokenizer config truncates at 512 word pieces, not 256 as first assumed. The recipe stays under 256 anyway (4 of 215 description texts exceed it), but longer-description variants were evaluated with a 512 window.
- Untested: the game/music metadata box (empty for all 215 dev videos), non-English pages, Shorts. My prose-only description filter is line-based and crude, so 'cleaning does not help' is firm for URL stripping and weaker for smarter filters.

**Cost in the product.** No extra network requests: every field is already in the watch page. Three new embeddings per watch page plus the feed card's (reusable from cache), so 4 at most (3.84 on average): category text about 22 word pieces, tags text 81 median / 210 max, description text 174 median / 328 max. Nothing to precompute or ship. Feed cards are unchanged (1 embedding).

### Independent verification — verdict: **ship** (reproduced: true; overfitting risk: low)

**Violations / caveats.**

- none

**Robustness.** Holds up. Every phrasing index improves (cvMacroF1 82.5/69.7/75.4 to 86.0/77.2/77.7; macroF1 +2.6/+2.6/+3.5), and both persona halves gain +0.4 accuracy. Over 200 random topic splits the recipe beats the baseline every time (mean +4.8); bootstrap over topics gives macroF1 +3.3 [1.5, 4.9]. Jittering embeddings to cosine 0.998 leaves +4.5 (min +3.7). Perturbed constants all keep the gain: handicap 0.25 to 0.75 gives +3.3 to +5.1, description 300/450/900 chars +3.7 to +5.1, 12/20/30 tags +4.1 to +4.6. The handicap is needed for a shared threshold: at the card threshold, handicap 0 scores 80.1 against 82.3; nested choice on half the topics picks 0.25 to 0.625 and holds +2.9 on the rest. F1 is flat for thresholds 2.5 to 3.1. Caveats: persona gain is small, mAP gain is noise, programming AP drops 92.0 to 83.8, and the baseline's 74.9 is an unlucky split (honest gain about +3.5 to +4.8). No knowledge-base dependence.

**Simpler alternative.** Drop the category text (3 embeddings): card | "card. tags, hashtags" | "card. description[0..600]", max with handicap 0.5. Within noise of the recommendation on dev (macroF1 82.2, cvMacroF1 81.0, repeated-split CV 80.4 versus 80.6, persona accuracy 97.2, wrongly hidden 13.0), but it loses the category gain on broad pseudo-topics (mean AP 77.3 versus 79.8 over eight unions of dev labels). Going further to two embeddings (card + "card. tags, hashtags. description[0..600]", handicap 0.25) is measurably worse: macroF1 80.9, repeated-split CV 78.8, wrongly hidden 14.9; paired topic bootstrap versus the four-text recipe -1.5 [-3.1, -0.1]. It still beats today's recipe by about 1.7, so it is the fallback if only two embeddings are affordable. Adding a handicap to today's two texts alone does nothing (+0.2).

**What the verifier would ship.** Ship as specified: four texts (card; "Category: card"; "card. all tags, hashtag words"; "card. description[0..600]" raw), score = max(card, best watch-only text minus 0.5), with descriptionChars 600, maxTags 40, hashtags on. Keep the 0.5 handicap, since one threshold serves both feed and watch page; it sits mid-plateau (0.25 to 0.625). The category text is unproven on the narrow dev topics (+0.4 [-0.4, 1.3]) but I confirmed it lifts broad pseudo-topics (music AP 65.7 to 74.5, sports 89.4 to 95.6) for about 22 word pieces, so keep it behind a flag. Integration notes: the handicap is in z-units of today's calibration and must be re-derived if the calibration track changes scale; word pieces per watch page roughly double (median 301 versus 152); the model truncates at 512 pieces, not 256. Expect about +3 to +5 macroF1, not the headline +5.4, and little change in ranking.

---

## Track: fusion — How to combine evidence from several pieces of text

Code and notes: `eval/experiments/fusion/` (best.mjs, NOTES.md, verify/)

### Researcher's report (confidence: medium)

**Recommendation.** Replace max(title, composite text) with "title-anchored votes": embed title, description chunks, tags, chapters and hashtags separately; each source may only raise the title's score, and the score is the title plus one third of each of the three largest gaps. On the plain watch page this is NOT more accurate than today (mAP 91.3 vs 91.6, noise), but a single stuffed field flips 3.4% of off-topic videos instead of 24-40%, and one threshold holds across cards, watch pages and close calls. It is the rule that keeps improving when comments, channel uploads and transcript are added (mAP 93.6, +2.1 [0.6, 3.6] over baseline); max-style rules get worse.

**Mechanism.**

Topic model unchanged: z(piece) = scoreAgainst(E(piece), model).
1. t = z("title — channel").
2. One score per SOURCE (never per chunk):
 - description: first 900 chars as 3 chunks of 300; s = max.
 - tags: first 12 joined ", ".
 - chapters: titles joined ". ".
 - hashtags: first 8 joined ", ".
 - close calls only: comments (each embedded, up to 20; s = mean of top 3), channel's recent upload titles (up to 14; mean of top 3), transcript (first 3,000 chars as 5 chunks of 600; mean of top 2).
3. Null-match each source to the title's scale: s' = -2.10 + (s - mu) * 1.78 / sd, with (mu, sd): description (-1.02, 1.62), tags (-1.84, 1.86), chapters (-1.84, 1.83), hashtags (-1.33, 1.88), comments (0.14, 1.08), channel (-0.26, 1.35), transcript (-1.32, 1.46). These are label-free means/sds of each aggregate over unrelated topic x video pairs; title is (-2.10, 1.78).
4. gap = max(0, s' - t) per source that exists. Missing sources are skipped (no vote, no penalty).
5. Sort gaps descending; score = t + (g1 + g2 + g3) / 3 (absent gaps count 0). No cap, no per-field weights.
6. Apply the usual global threshold; card score is just t.
Debug label: "3.73 = title 0.92 + tags +1.42 + transcript +1.31 + channel uploads +0.07", plus the winning piece's anchor.
Do not add the composite text as a voter (it double-counts tags/description), do not let sources lower the score, and do not use the YouTube category.

**Parameters.** K = 3 vote slots with equal weights 1/3 (default; K=4 if close-call extras are always available). One-sided (gap = max(0, s' - t)). No cap. Title null (-2.10, 1.78). Source aggregates and nulls (mu, sd): description max of 3x300-char chunks (-1.02, 1.62); tags first 12 joined (-1.84, 1.86); chapters joined (-1.84, 1.83); hashtags first 8 joined (-1.33, 1.88); comments mean of top 3 of up to 20 (0.14, 1.08); channel upload titles mean of top 3 of up to 14 (-0.26, 1.35); transcript mean of top 2 of 5x600-char chunks (-1.32, 1.46). Best single threshold across card, watch and watch+all on dev: 2.93 (per-tier optima 2.67-3.04). Suggested close-call trigger: watch score within 0.5 of the threshold, or hidden while one source alone reaches it. Files: eval/experiments/fusion/best.mjs (exports makeScorer, FUSION, piecesOf, explain), fuse.mjs (rule and constants), NOTES.md.

**Results.**

| variant | tier | mAP | macroF1 | cvMacroF1 | persona acc | wrongly shown | wrongly hidden |
|---|---|---|---|---|---|---|---|
| title only (= card) | watch | 87 | 76.9 | 73.8 | 96.5 | 6.1 | 22.7 |
| baseline: max(title, composite text) (official run; same scores recomputed gave cvMacroF1 76.2) | watch | 91.6 | 78.8 | 74.9 | 96.7 | 6.2 | 14 |
| max over title + fields | watch | 88.8 | 76.5 | 72.6 | 96.6 | 6.8 | 14.6 |
| mean over title + fields | watch | 88.8 | 76.6 | 74.8 | 96.7 | 6.3 | 16.5 |
| top-3 mean over title + fields | watch | 90 | 78.8 | 77.8 | 97.1 | 6.6 | 16.7 |
| second best of title + fields | watch | 88.8 | 77.5 | 77.4 | 96.9 | 6.3 | 17.3 |
| noisy-OR (mu=3, T=1) | watch | 89.5 | 77.5 | 77.1 | 96.8 | 6.5 | 15.1 |
| title + bonus from best field, cap 1.5 | watch | 88.5 | 76.6 | 73.4 | 96.6 | 6.6 | 19.2 |
| fitted per-field weights, one-sided (in-sample, optimistic; held-out mAP 91.1/90.7) | watch | 91.3 | 79.4 | 76.9 | 96.3 | 6.4 | 14.2 |
| votes K=3, two-sided (fields may lower the score) | watch | 87.6 | 76.7 | 75.7 | 96.8 | 6.6 | 15.5 |
| votes K=3, raw scores (no null-matching) | watch | 91.2 | 79.9 | 78.7 | 97.2 | 5.7 | 13.4 |
| votes K=2, null-matched | watch | 91.1 | 79.3 | 77.7 | 97 | 6.6 | 13.8 |
| votes K=4, null-matched | watch | 90.5 | 79.4 | 77.9 | 97 | 6.4 | 18.3 |
| RECOMMENDED: title-anchored votes K=3, null-matched (best.mjs) | watch | 91.3 | 80.1 | 77.6 | 97.1 | 6.3 | 16 |
| RECOMMENDED (best.mjs) | card | 87 | 76.9 | 73.8 | 96.5 | 6.1 | 22.7 |
| RECOMMENDED (best.mjs) | watch+comments | 92.8 | 80.6 | 75.2 | 97 | 6.7 | 13.5 |
| RECOMMENDED (best.mjs) | watch+channel | 92.4 | 81 | 77.7 | 97.1 | 6 | 15.7 |
| RECOMMENDED (best.mjs) | watch+transcript | 92.2 | 80.5 | 80.8 | 97.2 | 6.2 | 13.9 |
| RECOMMENDED (best.mjs) | watch+all | 93.6 | 81.6 | 79.2 | 97.2 | 6.2 | 11.5 |
| baseline (cannot use the extras) | watch+all | 91.6 | 78.8 | 74.9 | 96.7 | 6.2 | 14 |
| max over title + fields | watch+all | 86.7 | 75.1 | 66.7 | 96.3 | 7.3 | 20.1 |
| mean over title + fields | watch+all | 91.5 | 78.5 | 76.1 | 97 | 6.9 | 16.8 |
| top-3 mean over title + fields | watch+all | 92.7 | 80.3 | 78.8 | 97 | 6.8 | 14 |
| second best of title + fields | watch+all | 92.3 | 80.7 | 77.3 | 97.4 | 6.7 | 12.1 |
| noisy-OR (mu=3, T=1) | watch+all | 92.6 | 79.3 | 77.4 | 97.4 | 6.1 | 13.3 |
| fitted per-field weights, one-sided (in-sample, optimistic; held-out mAP 93.7/92.1) | watch+all | 94.1 | 81.5 | 75.5 | 97.2 | 6.1 | 13.2 |
| votes K=3, raw scores (no null-matching) | watch+all | 93.1 | 80.6 | 77.9 | 97.3 | 6.8 | 13.7 |
| votes K=4, null-matched | watch+all | 93.5 | 81.6 | 80.9 | 97.2 | 6.1 | 12.9 |

**Ablations.**

- Measurement note: harness cvMacroF1 uses one topic split and jumps on float noise (baseline 74.9 vs 76.2 for identical scores). I also report cvAll = mean over all 462 topic halvings: baseline 75.9, recommended 77.6 (watch) and 79.4 (watch+all). → Treat single-split cvMacroF1 differences under about 2 points as noise; paired bootstrap vs baseline: watch mAP -0.2 [-1.8, 1.0], macroF1 +1.4 [-0.6, 3.5]; watch+all mAP +2.1 [0.6, 3.6], macroF1 +2.9 [0.6, 5.2].
- Single-field replacement attack (one field of an off-topic video swapped for a real on-topic video's field; % of hidden pairs that become shown) → Baseline composite: 24.3% (tags), 40.4% (description). Max over fields 70.5%. Noisy-OR 52.4%. Recommended 3.4% on watch, 6.1% on watch+all (worst field: comments).
- Two-sided (sources may lower the score) → Watch mAP 87.6 (-3.7), watch+all 92.3 (-1.3). Cross-validated fits put the downward weight at about 0 with inconsistent sign in every fold. Negative result: a low description score is not evidence against.
- K = number of vote slots (1/K each) → K=1 (max): 89.9 mAP, 66.7% flips. K=2: 91.1, 10.9%. K=3: 91.3, 3.4%. K=4: 90.5, 1.8% (watch); at watch+all K=4 equals K=3 on accuracy (93.5) with 2.7% flips. Weights .5/.3/.2: same accuracy, 9.7% flips.
- Hard cap on the total bonus (3 or 2) → Costs 1.2-2.3 mAP on both tiers for a small robustness gain (flips 2.8% / 2.2%). Real positives with misleading titles need large lifts ("Rust in 100 Seconds": title -3.1). Not recommended.
- Description chunks vote separately instead of one vote per source → Accuracy unchanged (91.2) but one on-topic description fills all three slots: flips 52.7% (watch), 41.7% (watch+all).
- No null-matching (raw aggregates) → Ranking nearly unchanged (watch 91.2, watch+all 93.1 vs 93.6) but per-tier best thresholds spread 2.67-3.60 instead of 2.67-3.04 (max: 2.67-4.87). Shift without rescale loses the extras' gain (watch+all 91.9). Perturbing every constant by 0.3 mean or 15% sd moves mAP by at most 0.7.
- Weights fitted by logistic regression across topic halves (two halvings, nested threshold) → Held-out mAP 91.1/90.7 (watch), 93.7/92.1 (watch+all): no better than unfitted equal thirds, and weights are unstable between folds (description 0.08 vs 0.43, comments -0.06 vs 0.39). Not worth shipping per-field weights.
- Add the composite text or the YouTube category as an extra voter → Composite: +0.6 mAP, -0.9 cvAll (noise), and it double-counts tags/description (a composite+tags weighted variant flipped 29.6% under tag spam). Category: +0.5 mAP, noise; alone it scores 36% mAP.
- Leave one source out → Watch: -tags 89.6, -description 90.1, -chapters 90.9, -hashtags 91.0 (from 91.3). Watch+all: -comments 92.8, -channel 93.1, -transcript 93.3, -tags 93.2, -description 93.9 (from 93.6; description is redundant once a transcript exists).
- Aggregator inside a source (first / max / mean / top-k); comments limited to the first 8 → All within 0.3 mAP on both tiers; first-8 comments 92.9 vs 93.6 (noise) and saves 12 embeddings.
- Title-prefixed pieces ("title. tags") instead of bare pieces → 91.4 / 79.5 / 77.1 vs 91.2 / 79.9 / 77.4: no difference. Bare kept because sources stay independent.
- Missing-field test: half the videos lose everything except the description, threshold unchanged → Recommended macroF1 78.8 vs 80.1 (watch) and 79.2 vs 81.6 (watch+all); max over fields falls to 68.6 at watch+all.
- Close-call cascade: fetch extras only when the watch score is within 0.5 of the threshold → Touches 2.8% of (video, topic) pairs; macroF1 at a fixed threshold 80.5 (never fetch 79.4, always 80.2). Trigger "hidden but one source alone reaches the threshold": 1.7% of pairs, 81.0. Within noise, but a narrow band captures the decision-level gain.

**Failure cases.**

- Lone-source positives lost on the watch page: "This Comeback Should Have Been Impossible" and "There May Never Be Another GOAT" (JxmyHighroller) for basketball: 1.39 = title 0.03 + tags +1.36 (baseline showed both); recovered once extras are fetched.
- "you won't forget how postgres works after this" (Hussein Nasser) for system design: 2.00 = title 0.25 + chapters +1.05 + description +0.70, below threshold 2.68; baseline showed it.
- "Rust in 100 Seconds" (Fireship) for programming tutorials: title scores -3.11; hidden on watch (2.05), shown at watch+all (3.47 = title -3.11 + comments +2.55 + tags +2.46 + transcript +1.58). "Rust for Dummies in 12 Minutes" misses at watch+all by 0.09.
- Sibling topics cannot be fixed by fusion and get worse with more evidence: "Basic Chinese Words Flashcards 1179 - HSK 1 to 4 Vocabulary" shown for Spanish language learning at watch+all (4.35 = title 0.66 + comments +1.35 + tags +1.22 + transcript +1.12).
- Title-driven false positives are untouched by a one-sided rule: "Learn Chinese for Beginners | Beginner Chinese Lesson 1" for Spanish language learning (title alone 3.08); "Guitar Lesson 1 - Absolute Beginner? Start Here!" for programming tutorials (title 3.30).
- Eating vs cooking at watch+all: Matt Stonie's "They wouldn't let me attempt their Spicy Challenge.." shown for cooking (3.14 = title 0.07 + transcript +1.29 + chapters +1.07 + channel uploads +0.71).
- No source helps: "Scaling Slop" and "No AI Slop Manifesto" (The PrimeTime) for tech news; "KOREAN FIRE NOODLE CHALLENGE! w/ our DAD" for mukbang (score = title only).
- "Why Xbox is Dying" and "The Real Reason NVIDIA's Board Folded" (ColdFusion) for tech news stay hidden even at watch+all (1.38 and 1.34 vs threshold 3.04).

**Risks.**

- On the plain watch page the accuracy difference to the shipping rule is noise (mAP -0.3, macroF1 +1.3, wrongly hidden 16.0 vs 14.0, persona accuracy 97.1 vs 96.7); the case for switching there rests on robustness and threshold stability, not accuracy.
- Corroboration lifts confusable sibling topics as much as true matches (Chinese vs Spanish lessons, eating challenges vs cooking). Competing-label or exclusion logic must be applied to each piece's score before fusion; fusion cannot do it.
- The spam attack is synthetic and single-field. Two or three stuffed fields will pass by design.
- Null constants were measured on the dev videos (label-free, unrelated topics) and depend on piece counts (20 comments, 14 uploads, 5 transcript chunks, 3 description chunks). Different chunking needs a rerun of fieldstats.mjs; an online running mean/sd per source gave 93.3 vs 93.6 mAP.
- About 13 positives per topic; the harness's single-split cvMacroF1 moved 1.3 points on float noise alone, so small differences between top rules (K=3 vs K=4, raw vs null-matched) are not established.
- Lone-source positives depend on the close-call fetch being triggered; if the trigger band is too narrow they stay hidden.
- best.mjs scores pieces by passing each one to makeBaselineScorer as a title-only card so it imports only eval/lib; the exploratory scripts import src/engine lexicon and reference corpus directly, as eval/lib/baseline.mjs does.

**Cost in the product.** 7 embeddings per watch page (title, 3 description chunks, tags, chapters, hashtags) instead of 2 today; feed cards unchanged (1). Close calls add up to 20 comments + 14 channel upload titles (cacheable per channel) + 5 transcript chunks = up to 39 more, or 27 with comments limited to the first 8. Fusion itself is a sort of at most 7 numbers. Ships 14 constants (mean and sd per source) plus K=3; no per-topic or per-field weights. Constants can be regenerated offline with eval/experiments/fusion/fieldstats.mjs if chunking changes.

### Independent verification — verdict: **ship-simplified** (reproduced: true; overfitting risk: medium)

**Violations / caveats.**

- Null constants are statistics of the evaluation videos in a variant not named "online": the 14 source constants and the title null (-2.10, 1.78) are means/sds over the 215 dev videos x 60 knowledge-base topics (fieldstats.mjs). They are label-free and I reproduced them to two decimals. The effect is immaterial: constants cross-fitted on the other half of the videos give watch 91.3 mAP / 80.0 macroF1 and watch+all 93.6 / 81.6; a second disjoint 58-topic cohort gives 91.4 and 93.6 mAP.
- The null cohort (every 25th knowledge-base entry, minus exact phrasing matches) is not cleaned of the evaluated topics: it contains near-neighbours such as "eating challenges", "credit cards", "APIs" and "side hustles", and two entries that coincide with held-out topic names. Removing every entry with cosine >= 0.3 to a dev phrasing (42 of 118 left) leaves mAP unchanged (91.6 / 93.6) but moves the title null to (-2.35, 1.67) and the best watch+all threshold from 3.04 to 3.61, so the constants do not pin the threshold as claimed.
- Embedding budget: the watch page uses 7 embeddings (within budget), but the close-call path adds up to 39 more (46 per video) against a budget of about a dozen per watch page. Cut to 18 extras (8 comments, 7 uploads, 3 transcript chunks) watch+all mAP is 92.4; cut to 12 it is 92.0, against baseline 91.6. The headline +2.0 mAP needs the over-budget version.
- Choices selected and reported on the same dev data: K=3, the aggregators, one-sidedness, the joint threshold 2.93 and the cascade band. The cascade claim (macroF1 80.5 vs 79.4 without fetching) holds only at 2.93; at the card/watch optimum 2.67 the same cascade lowers macroF1 from 80.1 to 78.4.
- Report claim not supported: "one threshold holds across cards, watch pages and close calls". Per-tier best thresholds are 2.67 (card), 2.68 (watch), 2.92-2.96 (one extra) and 3.04 (watch+all); at the card-fitted 2.67, watch+all macroF1 is 78.2 versus baseline 79.0 (paired bootstrap -0.8 [-2.8, 1.1]), and the false-positive rate on off-topic pairs rises from 0.81% (card) to 2.25% (watch+all).
- Checked and clean: no use of labels, sourceKind or split inside any scorer (labels appear only in measurement and in building the attack); best.mjs reads videos only through fieldsFor; the watch tier does not leak comments, channel uploads or transcript; exploratory scripts import src/engine lexicon and reference corpus directly, exactly as eval/lib/baseline.mjs does.

**Robustness.** Independent re-implementation matches best.mjs to 5e-6; table numbers, bootstrap intervals and single-field attack rates (3.3% vs baseline 23.7/39.5%) all reproduce. Watch tier: no accuracy gain (mAP -0.3; phrasing 0 worse on every metric; persona half B flat; wrongly hidden 16.0 vs 14.0). Watch+all mAP gain holds for all three phrasings and both persona halves. Changing K, vote weight, null means or sds by 25% keeps watch+all mAP at 92.1-93.7; 50% sd errors cost 1-3 points. Not robust: (1) one-sided votes inflate scores as sources are added: unrelated-pair false positives at the card threshold rise 0.9% -> 1.1% -> 1.7%, the best threshold drifts 2.67 -> 3.04, and at 2.67 watch+all macroF1 is 78.2, below baseline 79.0; (2) two stuffed fields flip 32-36%; (3) with 12-18 extra embeddings instead of 39 the gain shrinks to +0.4-0.8 mAP.

**Simpler alternative.** Three alternatives measured, in order of preference.

A. Variant I would ship (same pieces, one fewer source, one new constant). t = z("title — channel"). Sources: description = max over 3 chunks of 300 chars, null (-1.02, 1.62); tags+hashtags = max(z(first 12 tags joined), z(first 8 hashtags joined)), null (-1.84, 1.86); chapters joined, null (-1.84, 1.83); close calls only: comments mean of top 3, null (0.14, 1.08); channel upload titles mean of top 3, null (-0.26, 1.35); transcript mean of top 2 of 5x600-char chunks, null (-1.32, 1.46). s' = -2.10 + (s - mu) * 1.78 / sd. gap = max(0, s' - t - 0.5). score = t + (g1 + g2 + g3) / 3. Result: watch mAP 90.6, macroF1 80.0, cvMacroF1 79.3, persona accuracy 97.2 (shown 5.6, hidden 16.8); watch+all 93.1 / 81.8 / 79.1, persona 97.3 (6.0, 12.1). Per-tier best thresholds 2.66-2.91 instead of 2.67-3.04. Dead zones 0.5, 0.75 and 1.0 all stabilise the threshold; 0.25 does not. Costs about 0.5-0.7 mAP against the as-is rule (noise).

B. Smallest change (6 constants, watch page untouched at 2 embeddings): keep today's watch score b = max(title, composite); only when extras are fetched, score = b + (1/3) * sum of max(0, s' - b) over comments, channel uploads and transcript with the same aggregates and nulls. Watch equals the baseline exactly; watch+all mAP 93.4, macroF1 81.1, cvMacroF1 79.5, persona 97.0 (6.5, 12.1), indistinguishable from the recommended rule (delta mAP 0.2 [-0.7, 1.0], macroF1 0.4 [-1.4, 2.1]). It keeps the composite's stuffing weakness (24-40% single-field flips) and drifts the same way (best threshold 3.28), so it would need the dead zone too (not tested on this variant).

C. No constants at all (raw K=3): watch unchanged (91.2 / 79.9), watch+all 93.1 / 80.6, but threshold drift is worse (macroF1 74.2 at the card threshold). The constants are worth keeping for the multi-piece sources; for tags, chapters and hashtags they are close to identity.

Scripts and cached evidence: eval/experiments/fusion/verify/ (build.mjs, vlib.mjs, check.mjs, stress1.mjs, stress2.mjs, attack.mjs, simple.mjs, final.mjs, cases.mjs, last.mjs; ev.json, the evidence cache they read, is not in the repository: `node eval/experiments/fusion/verify/build.mjs` regenerates it from the corpus).

**What the verifier would ship.** Ship the K=3 title-anchored vote rule with two changes, not as is. (1) Dead zone: gap = max(0, s' - t - 0.5). At the card-fitted threshold 2.67 this lifts watch+all macroF1 from 78.2 to 81.4 (+3.1 [1.8, 4.3] over as-is, +2.3 [0.6, 4.0] over baseline), leaves watch at 80.1, and makes the close-call fetch help (80.6) instead of hurt (78.4). (2) Tags and hashtags become one source (max of the two): same accuracy, tags+hashtags stuffing flips 2.5% instead of 35.7%. Keep K=3 and the reported constants. Do not sell it as a watch-page accuracy gain: there it buys single-field stuffing robustness for 6 embeddings instead of 2. I picked the dead zone from four values on dev: confirm it on the held-out topics, and cut the extras to the embedding budget before enabling them.

---

## Track: topics — How to represent a typed topic using the knowledge base

Code and notes: `eval/experiments/topics/` (best.mjs, NOTES.md, verify/)

### Researcher's report (confidence: medium)

**Recommendation.** Replace the 42-entry lexicon lookup with a knowledge-base lookup: exact name/alias match, else the nearest entry by one precomputed signature vector (cut-off 0.58), else the name alone. Use the entry's first 12 terms as term anchors, each embedded in context as "<phrase>: <term>", and keep the baseline blend with term weight 0.7. Do not use aliases or example titles as anchors, centroid prototypes, or several entries. On dev this ties the hand-tuned lexicon on ranking and persona accuracy (differences inside noise), gains 3 to 5 cvMacroF1, beats name-only by about 2 mAP, and loses under 1 mAP when topics are missing from the knowledge base. The curated lexicon entries can stay as overrides.

**Mechanism.**

Offline, per entry: L = normalised mean embedding of name+aliases; C = normalised mean embedding of name+aliases+terms+examples; signature S = 0.5·L + 0.5·C (not renormalised). Keys: norm(label) = lowercase, collapsed whitespace, curly apostrophe to straight, & to "and"; fold(label) = norm plus dropping one trailing "s" from every word longer than 3 characters that does not end in "ss".

Resolve phrase p (embedding e), at most one entry: (1) entry with a label whose norm equals norm(p), else whose fold equals fold(p): exact. (2) else the entry maximising e·S, accepted if ≥ 0.58: nearest. (3) else none.

Anchors: name anchor = p. Term anchors = the entry's first 12 terms t (skip a term equal to p), embedded as the text "p: t". At most 13 embeddings per topic, once.

Calibration is the baseline's, per anchor a: μ_a and σ_a = mean and standard deviation (floor 0.03) of cosines to the 123 reference titles; reference titles with z ≥ 2 for any anchor are removed from that topic's background.

Scoring a video text v (texts as baseline: "title — channel"; on watch also "title. tags. description[0..300]"): nearest = max cosine of v to the background; z_a = (v·a − μ_a)/σ_a − 0.5·max(0, nearest − v·a)/σ_a; name = z of the name anchor; term = max z over term anchors; topic = max(name, 0.7·term + 0.3·name), or name when there are no terms. Video score = max over its texts.

Debug label: the anchor with the highest z, e.g. "matched system design via load balancing (entry: system design, exact)".

**Parameters.** cutoff 0.58 for a non-exact match (right-entry recall saturates here on KB self-retrieval: 84.6% of an 85.3% ceiling; conservative alternative 0.66 halves neighbour inheritance for unknown topics, 63% to 30%, at -2 mAP on known paraphrases in the KB benchmark). terms 12 (mAP grows monotonically 0 to 12; half the gain with 4). termWeight 0.7 (baseline 0.6; dev flat 0.5 to 0.8, KB benchmark rises with it, 0.9+ costs). signature mix 0.5 label centroid / 0.5 whole-entry centroid. contrastWeight 0.5 and std floor 0.03 unchanged. Plural fold on (no measured effect once the nearest step exists; makes trivially equal labels independent of the cut-off). The score scale shifts up: best global threshold on dev is 3.12 card / 3.26 watch versus 2.67 / 2.80 for the baseline. Code: eval/experiments/topics/best.mjs (TOPIC_PARAMS).

**Results.**

| variant | tier | mAP | macroF1 | cvMacroF1 | persona acc | wrongly shown | wrongly hidden |
|---|---|---|---|---|---|---|---|
| baseline (42-entry lexicon) | card | 87 | 76.9 | 73.8 | 96.5 | 6.1 | 22.7 |
| baseline (42-entry lexicon) | watch | 91.6 | 78.8 | 74.9 | 96.7 | 6.2 | 14 |
| name only (no lexicon, no KB) | card | 85.2 | 74.2 | 73.4 | 95.7 | 7 | 23.9 |
| name only (no lexicon, no KB) | watch | 89.8 | 77.4 | 75.5 | 96.5 | 6 | 18.8 |
| RECOMMENDED (best.mjs): exact else nearest signature >=0.58, 12 contextualised terms, w 0.7 | card | 87.6 | 77.4 | 77.2 | 96.1 | 5.9 | 22.1 |
| RECOMMENDED (best.mjs): exact else nearest signature >=0.58, 12 contextualised terms, w 0.7 | watch | 91.6 | 80 | 79.5 | 96.4 | 5.9 | 16.1 |
| recommended, half of the topics unknown (matched entry removed, re-resolved; both halves averaged) | card | 87.1 | 77.3 | 76.3 | 96 | 6.1 | 23.8 |
| recommended, half of the topics unknown (matched entry removed, re-resolved; both halves averaged) | watch | 91.2 | 80.1 | 79.7 | 96.2 | 6.4 | 14.8 |
| recommended, every topic unknown | card | 86.7 | 77.3 | 77.5 | 95.8 | 6.3 | 23.6 |
| recommended, every topic unknown | watch | 90.8 | 80.7 | 79.9 | 96.2 | 5.7 | 15.2 |
| every topic unknown, cut-off 0.66 | card | 85.8 | 72.4 | 71.6 | 95.5 | 7.9 | 27.4 |
| every topic unknown, cut-off 0.66 | watch | 89.9 | 76.8 | 76.7 | 96.2 | 6.9 | 16.5 |
| exact match only (no nearest entry), contextualised terms, w 0.7 | card | 87.7 | 76.6 | 75.3 | 96.5 | 5.4 | 22.6 |
| exact match only (no nearest entry), contextualised terms, w 0.7 | watch | 91.8 | 78.8 | 77.5 | 97 | 5.4 | 16 |
| KB dropped into the baseline rule (same matching, plain terms, w 0.6) | card | 86.1 | 75.8 | 74.8 | 95.9 | 6.3 | 25.9 |
| KB dropped into the baseline rule (same matching, plain terms, w 0.6) | watch | 90.2 | 79.8 | 79.7 | 96 | 6.6 | 18.6 |
| alternative not adopted: whole-entry centroid >=0.54, top-3 entries within 0.05 (topics known) | card | 88.7 | 79.2 | 79 | 96.3 | 5.6 | 24.5 |
| alternative not adopted: whole-entry centroid >=0.54, top-3 entries within 0.05 (topics known) | watch | 92.9 | 81.3 | 81.1 | 96.5 | 5.2 | 17.1 |
| alternative not adopted: whole-entry centroid top-3 (every topic unknown) | card | 85.4 | 73.3 | 71.7 | 96.1 | 6.3 | 23.8 |
| alternative not adopted: whole-entry centroid top-3 (every topic unknown) | watch | 89.3 | 76.2 | 72.5 | 96.2 | 7.1 | 16.1 |
| lexicon first, else KB (contextualised, w 0.7, cut-off 0.66) - lexicon terms paraphrase the dev labelling definitions | card | 88.4 | 78.4 | 77.3 | 96.1 | 6.4 | 19 |
| lexicon first, else KB (contextualised, w 0.7, cut-off 0.66) - lexicon terms paraphrase the dev labelling definitions | watch | 93.1 | 81 | 80.2 | 96.5 | 6.4 | 12.9 |
| diagnostic ceiling, not shippable: hand-assigned entry per topic (contextualised terms, w 0.6) | card | 90.5 | 81.3 | 80.8 | 96.7 | 4.8 | 18.9 |
| diagnostic ceiling, not shippable: hand-assigned entry per topic (contextualised terms, w 0.6) | watch | 94.5 | 83.2 | 83.1 | 96.2 | 5.5 | 13.1 |
| baseline, phrasing 0 only (macroF1 = F1 at the all-phrasing global threshold) | card | 89.5 | 82.1 | 82.8 |  |  |  |
| baseline, phrasing 1 only | card | 86.3 | 75.3 | 70.9 |  |  |  |
| baseline, phrasing 2 only | card | 85.1 | 73.3 | 68.6 |  |  |  |
| recommended, phrasing 0 only (macroF1 = F1 at the all-phrasing global threshold) | card | 90.1 | 84.1 | 84.1 |  |  |  |
| recommended, phrasing 1 only | card | 87.3 | 75.2 | 75.2 |  |  |  |
| recommended, phrasing 2 only | card | 85.3 | 73 | 69.6 |  |  |  |
| baseline, phrasing 0 only | watch | 93.9 | 83.8 | 82.5 |  |  |  |
| baseline, phrasing 1 only | watch | 92.8 | 76.7 | 69.7 |  |  |  |
| baseline, phrasing 2 only | watch | 88.2 | 75.8 | 75.4 |  |  |  |
| recommended, phrasing 0 only | watch | 94.7 | 85.7 | 84.4 |  |  |  |
| recommended, phrasing 1 only | watch | 91.7 | 79.8 | 79.5 |  |  |  |
| recommended, phrasing 2 only | watch | 88.5 | 74.6 | 71.8 |  |  |  |

**Ablations.**

- Plain terms instead of "<phrase>: <term>" (same w 0.7) → Dev: mAP 87.6 to 85.2 card, 91.6 to 89.3 watch; cvMacroF1 -2.3 / -1.5; persona acc -0.5 / -0.6; wrongly hidden +2.7 / +2.1. Consistent for every matcher and in known, half-unknown and all-unknown regimes (+1 to +2.4 mAP for context). Opposite on the synthetic KB benchmark (plain 64.3 vs 54.0 mAP), where titles literally contain the terms. Context does not help the lexicon's descriptive terms (86.7 vs 87.0).
- No nearest-entry step (exact name/alias only) → Dev, topics known: no change in mAP (87.7 / 91.8), cvMacroF1 -1.9 / -2.0, persona acc +0.4 / +0.6 (noise band). Dev, every topic unknown: falls to name-only, i.e. -1.5 / -1.0 mAP and -4.1 / -4.4 cvMacroF1 versus the recommendation. KB benchmark (306 topics): known-under-another-wording 22.6 vs 48.0 mAP; unknown 22.6 vs 19.5.
- Cut-off 0.66 instead of 0.58 → Dev known: -0.1 mAP. Dev all unknown: -0.9 mAP, -5.9 / -3.2 cvMacroF1. KB benchmark: known 45.9 vs 48.0, unknown 21.6 vs 19.5; neighbour inheritance for unknown topics 30% vs 63%. Dev is flat from 0.50 to 0.75 when topics are known.
- Matching signal: best single label (alias max), label centroid, whole-entry centroid, instead of the mean of label centroid and entry centroid → Dev: all within 0.3 mAP. KB self-retrieval of 3,052 hidden aliases, top-1 accuracy: 80 / 82 / 75 / 81%. Best single label is fooled by shared generic words ("programming tutorials" to Blender tutorials 0.80); whole-entry centroid finds indirect wordings ("index fund investing" to investing). No signal separates right entry from best neighbour of a missing entry (AUC 0.73).
- Top-3 entries within 0.05 instead of top-1 → With label-based signals: no gain known, slightly worse unknown. With whole-entry centroid at 0.54: +1.1 / +1.3 mAP on dev when known (three phrasings carry it), -1.3 / -1.5 mAP and -6 / -7 cvMacroF1 when every topic is unknown, -1.8 / -1.4 mAP on the KB benchmark.
- Confidence-weighted term weight (ramps with match similarity) instead of a hard cut-off → Same known-versus-unknown frontier as hard cut-offs on the KB benchmark; no gain, one more parameter.
- Number of terms: 0, 1, 4, 6, 8, 12 → Card mAP 85.2, 86.3, 86.6, 86.8, 87.0, 87.6; watch 89.8, 90.8, 91.5, 91.9, 91.6, 91.6. Persona accuracy flat within +/-0.4 with no trend. KB benchmark exact regime: 39.7 with 4, 48.5 with 8, 54.0 with 12.
- Term weight w in max(name, w*term + (1-w)*name): 0.5 to 1.0 → Dev flat for 0.5 to 0.8 (87.3 to 87.7 card), -0.5 mAP at 0.9, -1.0 / -1.3 at 1.0. KB benchmark exact regime rises 44.7, 49.7, 54.0, 58.2, 61.1 for 0.5 to 0.9 while unknown topics lose about 0.3 per step.
- Aliases as extra name anchors → Worse: -0.5 / -0.7 mAP, -2.8 / -2.2 cvMacroF1, persona acc -0.1 / -0.2 (best-of-several names inflates near misses). Aliases as extra terms: no effect. Entry name as an anchor or canonical-name prototypes: no effect.
- Example titles as anchors → Added to terms: +0.5 / +0.1 mAP, -1.1 / -1.4 cvMacroF1 (no reliable effect, 8 more embeddings). Instead of terms: -1.4 / -1.3 mAP on dev, 24.1 vs 54.0 on the KB benchmark.
- Aggregation of term anchors: mean of top-2, one centroid prototype, best-of-N re-standardised against the reference titles → Top-2 mean: no effect on dev, -9 mAP on KB benchmark. Centroid prototype: -3.6 cvMacroF1 on dev cards, -24 mAP on KB benchmark. Re-standardised max: -1.1 / -1.4 macroF1. The baseline's max plus corroboration blend stays.
- Term selection: nearest to the phrase, or by an offline distinctiveness margin against other entries' example titles → Both worse than simply taking more terms (dev -0.6 mAP with the 8 most distinctive; KB benchmark 42.1 vs 54.0). The distant terms do the work.
- Term-level retrieval from the 10 nearest entries instead of adopting one entry; broadening a matched entry with neighbours' phrase-near terms → Retrieval: KB benchmark known 26.5 vs 48.0, unknown 20.2 vs 19.5; dev within noise. Broadening: +0.2 / +0.4 mAP on dev, -2 to -5 on the KB benchmark. Neither adopted.
- Plural fold in the exact match removed → No change on dev or the KB benchmark once the nearest step exists; without the nearest step it is what makes "eating shows" reach mukbang (+1 mAP overall).

**Failure cases.**

- "learn Mandarin" shows "15 hours of Spanish Listening Practice — From morning to night!" and "Efficient training of Spoken Spanish listening" via the term "Chinese listening practice"; "Learn Spanish in 10 Minutes - ALL the Basics You Need" via "Pleco" (terms with a generic tail fire on sibling topics)
- "classical piano" (nearest: piano, 0.78) shows "The EVOLUTION of the Electric Guitar Solo (in 15 Players)" via "piano finger independence" and "15 hours of Spanish Listening Practice" via "Lang Lang" (word-piece overlap with "language"); persona accuracy for this phrasing 95.3 versus 99.5 with the name alone
- "tech commentary" resolves to the wrong entry, commentary channels (0.73): "The Real Reason NVIDIA's Board Folded — ColdFusion" and 15 other tech-news videos hidden; AP 45.5 versus 49.7 with the name alone
- "tech industry drama" resolves to programming drama (0.69): "Why Xbox is Dying — ColdFusion" hidden (best anchor "framework wars")
- "programming tutorials" resolves to learn to code (0.77): shows "Guitar Lesson 1 - Absolute Beginner? Start Here!" via "tutorial hell", hides "Rust in 100 Seconds — Fireship"
- "crypto trading" shows "Index Fund Investing 101: The Complete Course (Beginner to Retirement)" via "MetaMask wallet"; "bitcoin" shows "The Basics of Database Sharding and Partitioning in System Design" via "stacking sats"
- "food challenges" shows "5 Easy Dinners You Can Make Without a Recipe" via "one chip challenge"; "NBA" shows "don't let AI rob you — Hussein Nasser" via "Stephen Curry" (a person's name matching a person's name)
- "personal finance": the entry is narrower than the user's meaning; "Roth IRA Explained Simply for Beginners" hidden while "Top 3 Altcoins to BUY RIGHT NOW (During the Crash)" is shown via "high-yield savings account"; AP 84.5 versus 94.5 with the lexicon's hand-written sub-themes
- "How Netflix Scales to Millions of Users (Deep Dive)" hidden for all three system-design phrasings (score -0.1 to 1.3, threshold 3.12) although the entry holds the example title "How Netflix serves 200 million users"
- When the entry is absent, 32 of 36 dev phrases inherit a neighbour: "learn Mandarin" to learn Cantonese (0.69), "system design" to UI UX design (0.63), "tech news" to tech reviews (0.71)

**Risks.**

- The gain over the shipping lexicon on dev is a tie on mAP and persona accuracy; the claimed benefit is coverage (1,530 topics instead of 42) and +3 to +5 cvMacroF1. The lexicon is flattered on dev because its terms paraphrase the labelling definitions of several dev topics.
- The cut-off is a product trade, not a detector: at 0.58 about 63% of topics that are not in the knowledge base inherit a neighbour's terms and the debug label will show it. Dev cannot measure the cost (almost no neighbour-topic videos); the KB benchmark puts it at -3 mAP. Showing the matched entry as an editable field would remove most of it.
- The two benchmarks disagree on the term form: contextualised terms win on real videos, plain terms on synthetic titles that contain the terms. I followed the real videos; domains whose real titles contain the terms verbatim (gear, openings, product names) may prefer plain terms.
- Twelve topics, 14 non-exact phrasings: dev differences under about 1.5 points are noise. Robust across tiers, regimes and persona halves: terms help, context helps, aliases-as-names and prototypes hurt. Not robust: choice of matching signal, top-1 versus top-3, exact cut-off.
- About 3 mAP of headroom remains in matching (hand-assigned entries reach 90.5 / 94.5), nearly all from three indirect phrasings; no automatic matcher recovered it without being fitted to them.
- Knowledge-base entries are finer-grained than what users type (personal finance, programming, cooking); no safe automatic way to add sub-topics was found.
- Topics with terms score higher than bare-name topics (global threshold moves from 2.7 to 3.1); whoever owns score normalisation should check personas that mix both. Sibling false positives via generic term tails are best fixed by the competing-labels or normalisation tracks, not by term selection (tried, failed).
- The KB benchmark is synthetic and self-built (titles written with the terms; sub-topic titles counted as negatives); it was used only to compare matching rules and to bound the harm of inheritance.
- The harness files (topics.json, personas.mjs) name the held-out topics; nothing in the design used them.

**Cost in the product.** Shipped once: kb.json (1.1 MB, or only names/aliases/terms) plus one 384-d signature per entry (1,530 vectors, about 590 KB at 8 bits per dimension) and a label-key map for exact matches. Per topic, once when the user adds it: 1 phrase embedding, 1,530 dot products, at most 12 term embeddings (13 anchor texts, well under the 40 budget), calibration of 13 anchors against the 123 reference titles. Per card or watch page: no extra embeddings (same video texts as the baseline) and 13 dot products per topic instead of about 7. No network requests, no new per-video cost. Debug label comes for free from the arg-max anchor.

### Independent verification — verdict: **ship-simplified** (reproduced: true; overfitting risk: medium)

**Violations / caveats.**

- No hard rule violation found: scorers never read labels, sourceKind or split (grep plus an independent re-implementation written from the report's prose that gives bit-identical scores on all 7,740 video-phrase pairs per tier); videos are read only through fieldsFor; nothing is calibrated on the evaluation videos; reference-corpus.json is a verbatim copy of src/engine/reference-corpus.ts (123/123 titles); budget respected (13 anchor texts per topic, no extra per-video embeddings, one 384-d vector per KB entry).
- Minor, disclosed: the "<phrase>: <term>" term form and the term weight 0.7 were chosen on the same dev data they are reported on, and their own KB benchmark prefers plain terms. I confirmed the form effect is not a weight artefact (plain terms at w 0.3/0.45/0.6 reach at most 86.6/90.9 mAP against 87.7/91.6) and has the same sign in every tier, phrasing and regime; weight 0.7 versus the baseline's 0.6 makes no measurable difference, so the new constant is unnecessary.
- Reporting, not a rule breach: the headline '+3 to +5 cvMacroF1 over the baseline' depends on the harness's single even/odd topic split. Averaged over all 462 balanced topic splits it is +0.8 (card, wins 66% of splits) and +1.8 (watch, 80%).
- Reporting, not a rule breach: the unknown-topic protocol removes only the one entry a phrase resolved to, leaving near-duplicate siblings (NBA/basketball, Bitcoin/cryptocurrency, learn to code/programming). The claim 'loses under 1 mAP when topics are missing' holds only under that protocol; removing every entry any phrasing of the topic reaches gives 84.9/88.7 mAP, at or below name-only (85.2/89.8).

**Robustness.** Reproduced to the decimal. Constants are flat: cut-off 0.30-0.58 identical (0.72/0.87: same mAP, -2 to -3 cv); terms 6-16, weight 0.35-0.85, signature mix 0-1, contrast 0.25-0.75 all within 1 mAP. Contextualised terms beat plain at every weight (+1.1 to +2.4 mAP). But the gain over baseline is thin: cv +0.8/+1.8 over all 462 topic splits (not +3.4/+4.6); the mAP tie is mukbang alone (+22 AP; without it -1.4/-1.7 mAP versus baseline, +0.6/+0.2 versus name-only); persona accuracy is below baseline in all three phrasings and in half A (95.7 vs 96.5 card). Truly absent topics (all entries the topic's phrasings reach removed, plus two nearest): 84.7/88.7 mAP, cv 70.7/74.1, below name-only (85.2/89.8, 73.4/75.5). Mixing term topics with bare-name topics under one threshold: cv 69.4/72.0. One phrase resolving ("eating shows") moves cv by 2-3.6 points.

**Simpler alternative.** Additive, no new constants. (1) Keep the shipping lexicon lookup unchanged and first. (2) If the lexicon has no match, look the phrase up in the knowledge base by exact name or alias only (lowercase, collapsed whitespace, & to "and", plural fold). (3) If found, term anchors = all of that entry's terms (10-16) embedded as "<phrase>: <term>"; score with the baseline rule and its existing weight 0.6: max(name, 0.6*bestTerm + 0.4*name). Otherwise name alone. Dropped: nearest-signature step, the 1,530 shipped vectors (590 KB), cut-off 0.58, signature mix 0.5, terms cap 12, weight 0.7.

Dev: card 88.7 mAP / 79.0 macroF1 / 78.2 cv / 96.6 persona acc / 5.4 shown / 20.8 hidden; watch 93.2 / 81.0 / 79.9 / 97.1 / 4.9 / 14.4. Against baseline over all 462 topic splits: cv +2.6 (wins 93%) card, +3.0 (95%) watch. Half the topics truly absent: 87.8/92.4 mAP, 75.5/76.8 cv, 96.5/97.0 acc. Every topic absent: identical to baseline by construction. Adding the nearest step (>=0.58) on top changes known-topic numbers by +0.2/0.0 mAP, +0.7/+0.1 cv, -0.4/-0.1 acc, and costs 0.7/0.5 mAP when topics are absent: not worth its parts. Caveats: the gain is mukbang (leave it out: +0.1 mAP); the plural fold's whole effect is one phrase (without it 87.8/92.6 mAP, 74.6/77.8 cv); the lexicon's terms for personal finance and programming repeat the dev labelling definitions, so "lexicon first" is safe relative to today, not evidence the lexicon is better. Without the lexicon, KB exact-only at w 0.6 gives 87.7/91.7 mAP, 74.4/78.8 cv, 96.5/96.9 acc.

Scripts: eval/experiments/topics/verify/ (vlib.mjs re-implementation; v1-repro, v2-stress, v3-scale, v4-checks, v5-ship, v6-concentration).

**What the verifier would ship.** Ship a simplified, additive version. Keep the lexicon lookup first; when it has no match, look the phrase up in the knowledge base by exact name or alias (lowercase, whitespace, & to and, plural fold) and use all of that entry's terms as "<phrase>: <term>" anchors with the existing blend weight 0.6. No nearest-entry step, signature vectors, cut-off, mix or new weight. Dev: card 88.7 mAP / 78.2 cv / 96.6 persona accuracy, watch 93.2 / 79.9 / 97.1; identical to today when the entry is absent. Offer the nearest entry (signature at least 0.58) only as an editable "did you mean" suggestion: applied silently it adds no mAP, costs up to 0.6 persona accuracy, inherits a neighbour for about 60% of absent topics and produces labels like "tech commentary via penguinz0". Sell this as coverage, not accuracy: the dev gain is one topic. The terms-versus-bare-name score scale gap needs the calibration track; simple re-centring did not fix it.

---

## Track: calibration — Making scores comparable across topics with one threshold

Code and notes: `eval/experiments/calibration/` (best.mjs, NOTES.md, verify/)

### Researcher's report (confidence: medium)

**Recommendation.** Replace the z-score + contrast penalty with CSLS local scaling: cosine minus half the anchor's "ceiling" (mean of its 10 nearest background titles) minus half the video text's "crowd" (mean of its 10 nearest KB topic names). No extra embeddings. Dev: watch cvMacroF1 74.9→83.0 (solid), card 73.8→77.6 (small, borderline). Topic-side z-scores, larger backgrounds, percentiles and KB margin/softmax/rank rules do not help; keep none of them. Second step, behind a flag: let the ceiling also see titles the user has been shown (online: card 80.8, watch 85.1, oracle gap 9.5→5.4), after checking the cold/warm transition on real feeds.

**Mechanism.**

Ship two precomputed vector sets (int8 is lossless here): N = the 1,530 KB topic names; B = one example title per KB topic (examples[0]). Constants: K=10, W=0.5, HINT=0.6, UNIT=0.1, OFFSET=4.

Per anchor a (the topic phrase is the "name" anchor, lexicon terms are "term" anchors), once: ceiling(a) = mean of the K largest cos(a,b), b in B.

Per video text t (baseline texts: "title — channel"; on watch also "title. tags. description[0..300]"), once: crowd(t) = mean of the K largest cos(t,n), n in N.

Per text and topic: local(a) = cos(t,a) − W·ceiling(a). name = max local over name anchors; term = max local over term anchors. topic(t) = max(name, HINT·term + (1−HINT)·name) − W·crowd(t); just name − W·crowd(t) when there are no terms.

score = OFFSET + max over the video's texts of topic(t) / UNIT. UNIT and OFFSET only rescale (unrelated video ≈ 0; tuned threshold ≈ 3.4 on both tiers) so the existing slider and resolver margins keep their meaning. Show iff score ≥ threshold; resolver unchanged. Debug label: "3.6 system design via load balancing and caching" when the term branch wins, else without "via".

Online option (same formula): per anchor keep cos(a, video) for the last ~256 distinct videos scored (max over that video's texts); ceiling(a) = mean of the K largest values over B together with that buffer. An empty buffer gives the static scorer. The tuned threshold then drops to about 2.7–3.0, so the default strictness must be re-centred by roughly −0.5 to −0.7.

**Parameters.** K = 10 (neighbourhood size on both sides; CSLS's standard value; 5–40 is a plateau: card paired gain +1.1 to +2.2, watch +4.6 to +5.4). W = 0.5 on each side (CSLS; 0.25–0.75 equivalent, 1.0 breaks it). HINT_WEIGHT = 0.6 (baseline's, unchanged). UNIT = 0.1 and OFFSET = 4 (display rescaling only, no effect on metrics; tuned threshold lands at 3.38 card / 3.50 watch). Background titles: 1,530 (one per KB topic); all 12.4k or the existing 123 reference titles with K=3 perform the same. Video cohort: 1,530 KB names; 500 names with K=3 loses about 0.2 card / 1.7 watch. Online only: feed window about 256 videos, K = 10 (K 5–20 equivalent). No neighbour-exclusion threshold and no contrast weight remain.

**Results.**

| variant | tier | mAP | macroF1 | cvMacroF1 | persona acc | wrongly shown | wrongly hidden |
|---|---|---|---|---|---|---|---|
| baseline: z vs 123 reference titles + contrast 0.5 (harness report) | card | 87 | 76.9 | 73.8 | 96.5 | 6.1 | 22.7 |
| baseline: z vs 123 reference titles + contrast 0.5 (harness report) | watch | 91.6 | 78.8 | 74.9 | 96.7 | 6.2 | 14 |
| RECOMMENDED static CSLS, best.mjs makeScorer (harness report; oracle 87.6, gap 8.8, split-averaged cv 76.1) | card | 88.1 | 78.8 | 77.6 | 96.9 | 5.1 | 20.5 |
| RECOMMENDED static CSLS, best.mjs makeScorer (harness report; oracle 90.9, gap 7.9, split-averaged cv 81.2) | watch | 92 | 83 | 83 | 97.2 | 5.4 | 12 |
| ONLINE ceiling (static titles + feed titles), best.mjs makeOnlineScorer (harness report; oracle 87.8, gap 5.4, split-averaged cv 81.1) | card | 88.2 | 82.4 | 80.8 | 97 | 5.1 | 14.5 |
| ONLINE ceiling (static titles + feed titles), best.mjs makeOnlineScorer (harness report; oracle 90.6, gap 5.2, split-averaged cv 84.9) | watch | 91.9 | 85.4 | 85.1 | 97.5 | 4 | 13.2 |
| raw cosine, baseline anchors (oracle 85.0, gap 8.8, split cv 74.1; persona on scaled sweep grid) | card | 86 | 76.2 | 73.3 | 96 | 6 | 24.6 |
| raw cosine, baseline anchors (oracle 89.1, gap 9.5, split cv 77.3; sweep grid) | watch | 91 | 79.6 | 76.8 | 96.7 | 5.8 | 21.4 |
| z vs 123 reference titles, no contrast (oracle 85.0, gap 9.2, split cv 74.5; sweep grid) | card | 86 | 75.8 | 74.8 | 96.2 | 7.1 | 24.6 |
| z vs 123 reference titles, no contrast (oracle 89.6, gap 11.7, split cv 75.1; sweep grid) | watch | 91.1 | 77.9 | 75.9 | 96.5 | 6.7 | 14.4 |
| z vs 12.4k KB example titles (oracle 85.0, gap 11.1, split cv 71.0; sweep grid) | card | 86.2 | 73.9 | 68.5 | 95.9 | 6.7 | 24.8 |
| z vs 12.4k KB example titles (oracle 89.6, gap 11.2, split cv 75.7; sweep grid) | watch | 91.1 | 78.4 | 75.1 | 96.6 | 6.3 | 16.8 |
| percentile among 12.4k KB titles, -log10 tail share (oracle 85.2, gap 9.4, split cv 72.5; sweep grid) | card | 86.2 | 75.8 | 70.7 | 96.1 | 6.3 | 27.5 |
| percentile among 12.4k KB titles, -log10 tail share (oracle 89.9, gap 10.8, split cv 77.2; sweep grid) | watch | 91.4 | 79.2 | 78.3 | 96.4 | 7 | 14.4 |
| S-norm: (z topic + z video vs KB names)/2 (oracle 86.7, gap 9.1, split cv 75.3; sweep grid) | card | 86.9 | 77.7 | 74.6 | 96.7 | 6 | 21 |
| S-norm: (z topic + z video vs KB names)/2 (oracle 90.8, gap 10.6, split cv 77.5; sweep grid) | watch | 91.8 | 80.3 | 78 | 97.2 | 5.7 | 14.2 |
| AS-norm top-200 both sides (oracle 87.4, gap 10.2, split cv 74.6; sweep grid) | card | 87.2 | 77.2 | 72.1 | 96.6 | 5.6 | 22.5 |
| AS-norm top-200 both sides (oracle 90.9, gap 8.9, split cv 79.6; sweep grid) | watch | 92.3 | 82 | 82.1 | 97 | 5.7 | 17.1 |
| video-side z only, cohort = KB names (oracle 86.5, gap 10.9, split cv 73.0; sweep grid) | card | 86.7 | 75.6 | 72.1 | 96.5 | 5.5 | 23.5 |
| video-side z only, cohort = KB names (oracle 90.4, gap 12.1, split cv 75.2; sweep grid) | watch | 91.6 | 78.3 | 74.7 | 96.7 | 5.9 | 20.1 |
| competing labels: z margin vs best KB rival, neighbours (cos>=0.5) excluded (oracle 79.8, gap 8.4, split cv 69.7; sweep grid) | card | 79.6 | 71.4 | 69.1 | 96.2 | 6.4 | 26.6 |
| competing labels: z margin vs best KB rival, neighbours (cos>=0.5) excluded (oracle 83.8, gap 8.1, split cv 74.2; sweep grid) | watch | 84 | 75.7 | 73.4 | 96.7 | 6.1 | 22.8 |
| competing labels: raw softmax over KB rivals T=0.05, neighbours excluded (oracle 86.0, gap 10.2, split cv 73.6; sweep grid) | card | 86.1 | 75.8 | 71.7 | 96.8 | 5.5 | 24 |
| competing labels: raw softmax over KB rivals T=0.05, neighbours excluded (oracle 89.7, gap 9.2, split cv 78.4; sweep grid) | watch | 90.6 | 80.6 | 75.8 | 97.1 | 5.4 | 19.7 |
| competing labels: rank among KB rivals in z-space, neighbours excluded (oracle 86.5, gap 9.9, split cv 73.9; sweep grid) | card | 86.9 | 76.6 | 72.4 | 96.8 | 6.1 | 18.8 |
| competing labels: rank among KB rivals in z-space, neighbours excluded (oracle 89.8, gap 9.8, split cv 77.4; sweep grid) | watch | 91.6 | 80 | 77 | 97.3 | 5.9 | 13 |
| online z-score vs the evaluation videos (oracle 85.3, gap 5.1, split cv 78.5; sweep grid; fragile, see ablations) | card | 86.1 | 80.3 | 75.8 | 97 | 4.9 | 18 |
| online z-score vs the evaluation videos (oracle 89.7, gap 6.3, split cv 82.9; sweep grid; fragile, see ablations) | watch | 91 | 83.4 | 82.2 | 97.6 | 4.3 | 10 |

**Ablations.**

- Remove the baseline's contrast penalty (z-score only) → mAP -1.0 card / -0.5 watch; split-averaged cvMacroF1 unchanged (74.5 vs 74.4 card, 75.1 vs 75.5 watch). The penalty helps ranking slightly, not calibration.
- Remove the z-score too (raw cosine with the same anchors) → Split-averaged cv 74.1 card (-0.2 vs baseline), 77.3 watch (+1.8). Topic-side z-scoring is not calibrating anything: background mean (0.04-0.12) and sd (0.06-0.12) are nearly identical for every topic.
- Larger or different topic-side background (12.4k KB titles, 1.5k KB titles, robust median/IQR, tail quantiles, percentile) → All within noise or worse: card split cv 71.0-72.6 (baseline 74.4), watch 74.4-77.5 (baseline 75.5). Oracle gap stays 9-13.
- CSLS with the video-side crowd term only / the topic-side ceiling term only → Paired gain vs baseline: crowd only +0.7 card / +3.8 watch; ceiling only +0.0 / +3.2; both +1.7 / +5.6. The crowd term also adds +2 mAP on cards.
- CSLS weight W = 0.25 / 0.75 / 1.0 (default 0.5) → +1.6 / +1.9 / -0.8 card and +4.0 / +5.0 / +1.0 watch vs baseline. Plateau from 0.25 to 0.75; full subtraction over-corrects.
- CSLS K = 5 / 20 / 40 (default 10) → +2.2 / +1.5 / +1.1 card and +5.4 / +5.0 / +4.6 watch vs baseline. K = 1 loses 3-4 mAP.
- Ceiling background: all 12.4k KB titles / the 123 shipped reference titles with K=3 / KB names instead of titles / titles + names + aliases → +2.0 / +2.5 / +1.5 / +3.4 card and +5.0 / +5.6 / +3.6 / +6.7 watch vs baseline (default 1.5k titles: +1.7 / +5.6). All within noise of each other; aliases variant not adopted (2.7 MB more for about +1).
- Smaller video cohort: 500 KB names (K=3) / 200 (K=2) / 100 (K=1); int8-quantised cohorts → +1.5 / +2.0 / +0.8 card and +4.0 / +3.1 / +0.9 watch vs baseline; 500 is enough, 100 is not. int8: +1.9 / +5.7, no loss.
- Exclude the user's topic's KB neighbours (affinity >= rho) from the crowd cohort, rho 0.7 / 0.6 / 0.5 → +2.8 / +3.3 / +2.1 card and +6.9 / +6.6 / +5.1 watch vs baseline, i.e. about +1 over no exclusion at rho 0.6-0.7 and nothing at 0.5. Under the noise bar and non-monotonic; not adopted.
- Competing labels as a hard margin against the best KB rival (z-space), exclusion rho none / 0.7 / 0.6 / 0.5 / 0.4 → Card mAP 74.1 / 75.6 / 77.2 / 79.6 / 79.9 against 87.0 for the baseline; split cv 64.5-69.7. Exclusion is necessary but not sufficient; the KB is too dense for a best-rival rule. Mean of top-5 rivals: 73.6 card, 78.2 watch.
- CSLS on top of the z-score (divide by the anchor's background sd) or plus the contrast penalty → +1.5 / +4.1 and +1.8 / +4.7 vs baseline: slightly worse than plain CSLS (+1.7 / +5.6). Neither old component is worth keeping.
- Online ceiling: feed contains 0 / 1 / 3 / 6 on-topic videos for the scored topic, or is 27% on-topic (simulated feeds) → Card split cv 77.3 / 77.6 / 79.1 / 80.1 and 81.4 (static 76.1, real feed 81.1); watch 81.5 / 83.0 / 84.1 / 85.0 and 84.8. Monotone, never below static; leaving the scored video out changes nothing.
- Online ceiling with some topics present in the feed and others absent (5 mixed configurations) → Card split cv 75.2-78.4 (static 76.1), watch 79.5-82.7 (static 81.2); persona accuracy fell to 95.2 in one configuration (baseline 96.3). Adding +0.10 to static-title cosines narrows it (76.0-78.6, persona 96.6-96.8) at a cost of 1.3 when all topics are warm; that constant is not in best.mjs.
- Online z-score instead of online ceiling; robust (median/IQR) online z; simulated on-topic share 0% / 2% / 20% / 40% / 60% → Online z: +4.1 card / +7.3 watch vs baseline, but the robust version is -0.7 / -0.2: the whole gain is on-topic videos inflating the sd. By on-topic share (card): -0.2 / +3.5 / +3.7 / +1.6 / -0.8, with persona accuracy 94.7 at 60%. Not recommended.
- Honest oracle: per-topic threshold chosen on half of the videos, tested on the other half, versus the global threshold → Honest gap: baseline 1.1 card / 4.8 watch (in-sample oracle gap 9.5 / 11.6); static CSLS 2.5 / 1.9; online ceiling -1.2 / -0.2. Most of the reported oracle gap is the oracle overfitting about 13 positives per topic.
- Leave-one-topic-out F1 (threshold tuned on the other 11 topics) → Baseline 76.6 card / 75.8 watch; static CSLS 77.4 / 82.4 (card: better on 5 topics, worse on 4; watch: better on 8, worse on 3); online ceiling 81.1 / 84.8.

**Failure cases.**

- Still hidden by every scorer for "system design": "you won't forget how postgres works after this — Hussein Nasser" and "How Netflix Scales to Millions of Users (Deep Dive) — yasharhabibimedia" (ranking problem, not threshold).
- Still hidden by every scorer for "mukbang": "Eating Happy Meals in my car... until i'm Happy — Matt Stonie", "KOREAN FIRE NOODLE CHALLENGE! w/ our DAD — SIS vs BRO".
- Still hidden by every scorer for "tech news": "Why Xbox is Dying — ColdFusion", "Scaling Slop — The PrimeTime"; for "programming tutorials": "Rust in 100 Seconds — Fireship".
- Still shown by every scorer for "programming tutorials": "Guitar Lesson 1 - Absolute Beginner? Start Here! [Free 10 Day Starter Course] — Andy Guitar".
- Introduced by static CSLS: "mukbang" now shows "Python for Beginners - Learn Coding with Python in 1 Hour — Programming with Mosh" (3.89 vs threshold 3.38). "mukbang" has the lowest ceiling of all phrases (0.27) because the model barely knows the word, and a low ceiling lifts every score for that topic.
- Introduced by static CSLS: "tech news" now shows "Tom Lee: 'Big Week for BTC & ETH! Something REALLY MASSIVE Is Coming' — Crypto Nutshell"; "cooking" now hides "Easy Sourdough Starter Guide: Just Flour & Water! — Natashas Kitchen"; "piano performances" now shows "I Can't Believe How Good He is at Guitar [Tommy Emmanuel] — Paul Davids".
- Only partly fixed by static CSLS: "Spanish language learning" still shows 3 of the 7 sibling videos the baseline shows, e.g. "HSK 3 - Complete 300 Vocabulary Words & Sentence Examples Course — Mandarin Corner" and "Learn Python in Less than 10 Minutes for Beginners — Indently" (the online ceiling fixes all 7).
- Introduced by the online ceiling: "personal finance" shows "Most People Aren't Ready for What Crypto Does Next. — Altcoin Daily"; "cooking" shows "Eating Happy Meals in my car... — Matt Stonie" and "ASMR MUKBANG BLACK BEAN FIRE NOODLES & CHICKEN NUGGETS — Zach Choi".
- Leave-one-topic-out on cards, static CSLS is worse than the baseline for system-design (82.6 to 71.2) and programming (56.7 to 48.3): abstract topics still want a lower threshold than the static ceiling grants.

**Risks.**

- The card-tier gain of the static scorer is small: +1.7 split-averaged cvMacroF1 (72% of splits), +0.8 leave-one-topic-out, better on 5 topics and worse on 4. It is consistent in sign across tiers, persona halves and nearby settings, but would not clear the 1.5-point bar on cards alone.
- A low ceiling means either an abstract topic (lowering the bar is right) or a phrase the model does not understand (lowering the bar lets noise in, as with "mukbang"). The static scorer cannot tell these apart.
- The static ceiling comes from synthetic KB titles that rarely contain the topic's own words; real titles do ("learn Spanish": 0.31 static vs 0.61 in the feed). A shipped sample of real YouTube titles would probably help; not testable offline here.
- Online ceiling: when some topics are present in the feed and others are not, one threshold fits worse (persona accuracy 95.2 in one of five simulated mixes, below the baseline's 96.3), and the tuned threshold moves by about -0.5 to -0.7 between cold and warm. Needs validation on real feeds and a decision on re-centring before it is on by default.
- The development corpus is dense in sibling topics by construction (170 of 215 videos are positive for some development topic). The crowd term helps most there; on feeds with few siblings the gain is likely nearer the card figure.
- Everything is tuned and compared on 12 topics; the harness cvMacroF1 moves by about ±5 points with the choice of topic split, which is why comparisons here use the average over all 924 splits.
- The topic representation was held fixed. With richer anchors (KB terms, example titles) the max over anchors fires more often and W and K should be re-checked.
- Persona numbers for sweep variants use a grid scaled to each scorer's units, so they are not exactly comparable with the harness default grid (baseline: 96.3 on the scaled grid vs 96.5 from report()).
- Scripts named online-sim and MIXED use labels to build simulated feeds (never inside a candidate scorer); best.mjs does not.

**Cost in the product.** Zero extra embeddings and zero extra requests. Per video text: 1,530 dot products of 384-d vectors (about 0.6M multiply-adds, well under 1 ms), cached with the text. Per topic anchor, once: 1,530 dot products. Shipped assets: 2 x 1,530 x 384 int8 = about 1.2 MB (half that if the KB name vectors already ship; the ceiling can instead reuse the existing 123 reference titles with K=3 at no asset cost). Online option: a ring buffer of 256 floats per anchor (about 1 KB), filled from cosines that scoring already computes. Removes the per-card scan over the reference corpus that the contrast penalty needs.

### Independent verification — verdict: **ship-simplified** (reproduced: true; overfitting risk: medium)

**Violations / caveats.**

- No rule violation found in best.mjs: no labels/sourceKind/split in scoring, videos read only through fieldsFor (via baselineTexts), zero extra embeddings, static variant uses only kb/kb.json and the shipped lexicon. My independent re-implementation from the written description matches best.mjs score-for-score (max difference 0 over 7,740 scores, both tiers).
- Online variant calibrates on the evaluation videos but is explicitly named ONLINE (allowed). Caveat, not a violation: with K=10 and 12-18 positives per topic in the 215-video 'feed', the online ceiling is essentially the mean score of each topic's own positives, so its gain is tied to how this corpus was built.
- Scripts round2/round3/round4 use labels to build simulated feeds; this is disclosed, analysis-only, and not in any candidate scorer.
- Not a violation but undisclosed dependence: every one of the 12 development topics has an exact name/alias entry in kb/kb.json (cosine 1.00 for 11 topics, 0.92 for piano). The hard negatives in the dev corpus are mostly positives of other dev topics, so the crowd term always finds the negative's true topic in the cohort.
- Selection effect: static CSLS was picked from about 30 normalisation variants on the same 12 topics. Constants K=10, W=0.5 are textbook defaults and are NOT at the sweep optimum (W=0.625 and K=5-7 score higher), so the constants themselves are not fitted; the card-tier gain is, however, the same size as the spread between variants.
- Report wording 'W 0.25-0.75 equivalent' is too generous on cards: I measure +0.6 (W=0.25) to +3.5 (W=0.625) paired split-averaged cvMacroF1; sign is stable, size is not.

**Robustness.** Watch gain is real: +5.6 split-averaged cvMacroF1 (wins 94% of 924 topic splits), video-bootstrap 90% interval [+2.0, +7.9], positive for every phrasing (+3.0/+9.3/+1.3), both persona halves, and every K, W, hint perturbation of 25-50% (+3.5 to +5.9). Card gain is noise-level: +1.8, bootstrap interval [-1.0, +4.7]; phrasing 2 gains +0.1 with persona accuracy 96.1 to 95.2; perturbations +0.6 to +3.5; 42 decisions fixed, 33 broken. KB dependence: removing only the scored topic's own KB entries changes nothing (+1.6 to +2.8 card, +4.1 to +6.4 watch). Removing all dev topics' entries (the true topics of the sibling negatives) erases the card gain (+0.2 exact, 0.0 at cosine 0.7) and cuts watch to +4.1/+3.4/+1.9; persona accuracy returns to baseline (96.5/96.8), watch wrongly-hidden 12.0 to 17.8. Removing 25% of the KB turns it negative (-3.4/-1.4).

**Simpler alternative.** S2: keep the CSLS formula and constants (W=0.5 both sides, HINT=0.6, crowd = mean of the text's 10 nearest of the 1,530 KB topic names) but take each anchor's ceiling from the 123 reference titles the extension already ships: ceiling(a) = mean of the 3 largest cos(a, referenceTitle). No new title asset (saves 1,530 x 384 int8 = 0.6 MB); only the KB name vectors are needed (int8 verified lossless). Paired split-averaged cvMacroF1 vs baseline: +2.1 card / +5.7 watch (best.mjs +1.8 / +5.6); harness cvMacroF1 75.8 / 82.1; persona 96.4 / 97.3. Reference K=1,2,5 give +3.3/+3.4/+1.5 card and +5.1/+6.9/+5.0 watch, all positive. Things that do NOT get within noise: crowd only without any ceiling (+0.1 card / +4.3 watch, watch wrongly-hidden 18.9), ceiling only (+0.0 / +2.9), and keeping the baseline z-score + contrast and just subtracting crowd/std (+0.4 / +2.7). Re-adding the contrast penalty to S2 gives +2.0 / +4.8 (no benefit). Display UNIT 0.05 or 0.2 leaves persona accuracy at 96.9 / 97.1-97.2, so UNIT=0.1 is not a hidden fit. Scripts: eval/experiments/calibration/verify/ (vlib.mjs, 01-reproduce, 02-stress, 03-kb-removal, 04-kb-own-topic-removed, 05-decisions, 06-simpler, 07-unrelated, 08-harness-report).

**What the verifier would ship.** Ship the static CSLS scorer only, and describe it honestly: a watch-page improvement (about +4 to +6 cvMacroF1, wrongly-hidden 14 to 12) that is neutral on feed cards. Exact values: score = 4 + (max(name, 0.6*term + 0.4*name) - 0.5*crowd(text)) / 0.1 with per-anchor local = cos - 0.5*ceiling; crowd = mean of top 10 cosines to the 1,530 KB topic names (int8); ceiling = mean of top 3 cosines to the 123 existing reference titles (or best.mjs's top 10 of 1,530 KB example titles if 0.6 MB is acceptable; equivalent within noise). Default threshold 3.4-3.5. Do not build the online ceiling yet: its dev gain depends on every topic having at least 10 positives in the feed, and mixed warm/cold topics dropped persona accuracy below baseline. Before relying on it, confirm on the held-out topics, whose sibling videos may not be KB-covered; gain shrinks toward zero when they are not.

---

## Track: channel — Using the creator on feed cards

Code and notes: `eval/experiments/channel/` (best.mjs, NOTES.md, verify/)

### Researcher's report (confidence: medium)

**Recommendation.** Use the creator as a one-sided "channel lift" on feed cards: score the titles of the channel's 15 latest uploads with the same title scorer, take the mean of the best 3 as the channel profile c, and set s = max(b, (b + c)/2). It may raise a card's score, never lower or replace it. Card results: mAP 87.0 to 90.6, cvMacroF1 73.8 to 80.1, persona accuracy 96.5 to 97.1, wrongly hidden 22.7 to 16.1, closing about three quarters of the card-to-watch gap. Raise the default threshold by about 0.4. Fetch the feed only for close calls. Skip descriptions and channelSelf; on the watch page use the profile only if already cached.

**Mechanism.**

Let score(text, topic) be the existing title scorer (z-units) and b the card's score for a topic (unchanged).

1. Channel profile, per channel, cached for days: take up to 15 most recent uploads from the RSS feed, excluding the video being judged. Whitespace-clean each TITLE only (no description, no channel name appended) and embed it; cache the vectors so topic edits need no re-embedding.
2. Per topic: u_i = score(title_i, topic). c = mean of the 3 largest u_i (fewer than 3 uploads: mean of all; none: no profile).
3. Lift: s = max(b, b + 0.5·(c − b)) = max(b, (b + c)/2). No profile: s = b.
4. Apply identically to every "Show me" and "Never show me" topic, then run the existing whitelist/blacklist resolution on s.
5. Threshold: one global tau as before; move the default up by about 0.4 (dev optimum 2.67 to 3.06).
6. Fetch policy: request the feed only if the channel is not cached and, for some listed topic, tau − 2.5 ≤ b < tau. Outside that band the lift cannot change the decision in practice (a flip needs c ≥ 2·tau − b).
7. Debug label when s ≥ tau > b: "matched <topic> via channel <name>: '<best-scoring upload title>'".

Equivalent reading: a hidden card is shown only when the channel's surplus over the threshold covers the title's deficit (c − tau ≥ tau − b).

Not used: upload descriptions, channelSelf, mean or median over all uploads, any penalty for off-topic channels.

**Parameters.** uploads = 15 (all the RSS feed returns; gain grows steadily with n, 5 uploads give about half). topK = 3 (flat for k = 1 to 5; 3 chosen because the max of 15 noisy scores is the most upward-biased and three uploads make the debug label a pattern). weight = 0.5 (flat between 0.3 and 0.7; 1.0 = channel as proof is worse). Fetch band delta = 2.5 z-units below the threshold (preserves every flip on dev). Default threshold shift = +0.4 z. useSelf = false. Defaults live in CHANNEL in eval/experiments/channel/best.mjs.

**Results.**

| variant | tier | mAP | macroF1 | cvMacroF1 | persona acc | wrongly shown | wrongly hidden |
|---|---|---|---|---|---|---|---|
| baseline (shipping) | card | 87 | 76.9 | 73.8 | 96.5 | 6.1 | 22.7 |
| baseline (shipping) | watch | 91.6 | 78.8 | 74.9 | 96.7 | 6.2 | 14 |
| RECOMMENDED channel lift: max(b, (b + top3 of 15 upload titles)/2) | card+channel | 90.6 | 81 | 80.1 | 97.1 | 5.7 | 16.1 |
| RECOMMENDED channel lift: max(b, (b + top3 of 15 upload titles)/2) | watch+channel | 92.8 | 80.8 | 78.8 | 96.9 | 6.3 | 13.2 |
| lift with top1 (best single upload) | card+channel | 90.9 | 80.6 | 79.1 | 97.1 | 6 | 14.9 |
| lift with mean of all uploads | card+channel | 88.3 | 76.9 | 75.2 | 96.4 | 6.4 | 23 |
| lift with true centroid of upload title vectors | card+channel | 90.4 | 80.4 | 76.5 |  |  |  |
| lift with one-embedding profile (15 titles concatenated) | card+channel | 90.1 | 79.7 | 75 | 97.1 | 5.7 | 18.3 |
| lift, uploads scored as title + description | card+channel | 90.3 | 80.7 | 78.3 | 97 | 6.1 | 15.4 |
| lift with only 5 uploads | card+channel | 89.3 | 79.2 | 78 | 96.9 | 5.8 | 19 |
| lift weight 0.3 | card+channel | 89.5 | 79.8 | 78.8 | 96.8 | 6 | 15.2 |
| lift weight 0.7 | card+channel | 91 | 80.7 | 78.9 | 97.2 | 6.1 | 12.8 |
| channel as proof: max(b, top3) | card+channel | 88.9 | 79.1 | 77.5 | 96.7 | 7.1 | 11.3 |
| linear blend: b + 0.5 x mean(uploads) | card+channel | 89.2 | 77.4 | 73.2 | 96.8 | 6.6 | 15.4 |
| linear blend: b + 0.5 x top3 | card+channel | 90 | 78.5 | 73.1 | 97.1 | 6.1 | 14.5 |
| penalty only: b + 0.5 x min(0, top3 - 1) | card+channel | 87.5 | 76.2 | 73.8 |  |  |  |
| channelSelf only: max(b, score(title + own feed description)) | card+channel | 88.2 | 77 | 74.9 | 96.6 | 6 | 20.6 |
| lift + channelSelf description as second text | card+channel | 90.6 | 80.8 | 77.7 | 96.9 | 6.2 | 17.8 |
| title only, channel name removed from the card text | card | 83 | 72.4 | 71.3 |  |  |  |
| channel profile alone (top3, no title) | card+channel | 81.5 | 74 | 74 |  |  |  |
| raw cosine base scorer (no calibration) | card | 83.8 | 74.1 | 73.2 |  |  |  |
| raw cosine base scorer + the same lift (transfer check) | card+channel | 89.4 | 79.7 | 79.4 |  |  |  |
| lift with top1 | watch+channel | 92.1 | 80.9 | 78.8 | 96.9 | 6.5 | 12.6 |
| channel as proof: max(b, top3) | watch+channel | 89.5 | 79.4 | 79.5 | 97.1 | 6.7 | 13.3 |

**Ablations.**

- Profile aggregation: top-k mean with k = 1, 2, 3, 4, 5 instead of 3 → Indistinguishable on cards (all-splits cvMacroF1 78.3 to 79.5, mAP 90.3 to 90.9). k = 8 starts to fade (77.5).
- Profile = mean or median over ALL uploads (in lift form) → No gain over baseline (macroF1 76.9, cvAll 74.8 to 75.5). Mixed channels and unrecognisable titles dilute the average.
- Profile = true vector centroid, or one embedding of 15 concatenated titles → Close behind top3 (macroF1 80.4 and 79.7 vs 81.0; mAP 90.4 and 90.1). Concatenation is not cheaper in tokens and loses the per-upload explanation.
- Uploads scored as title + description[0..300] instead of title → No gain: card macroF1 80.7 vs 81.0, watch 80.4 vs 80.8. RSS descriptions are mostly sponsor and newsletter boilerplate.
- Number of uploads n = 1, 3, 5, 8, 10, 15 → mAP 87.7, 88.1, 89.3, 90.1, 90.2, 90.6; macroF1 77.7, 78.2, 79.2, 79.8, 80.2, 81.0. Steady growth; 5 uploads give about half the benefit.
- Lift weight 0.2 to 1.0 → Flat from 0.3 to 0.7 (cvAll 78.6 to 79.3, mAP 89.5 to 91.0). 0.2 is weaker (76.8). 1.0 = channel as proof drops mAP to 88.9 and raises wrongly shown to 7.1.
- Linear two-sided blend b + w x profile → Better ranking (mAP +2 to +3) but no cross-topic calibration gain (cvMacroF1 73.1 to 73.2, cvAll 74.2 to 75.6). Adds channel noise to every negative.
- Penalty only (channel can only lower a score) → Hurts: cvAll 73.6 vs 74.8 baseline. On-topic videos from general channels get demoted.
- Guards: lift only if b >= 0; cap the lift at +3 → No measurable change in macroF1 (81.0). Not included.
- channelSelf: score title + own feed description as a second text → Feed description equals the first 300 chars of the watch description (101/101). Alone, on the 101 videos that have it: mAP 79.9 to 84.0 vs 85.8 on the watch page (about 70% of the watch gain). On top of the lift: nothing (macroF1 81.0 to 80.8, persona 97.1 to 96.9).
- Prior vs proof on off-topic uploads of on-topic channels (tau 3.06, first phrasing) → Of videos whose channel profile passes the threshold, 131 are on-topic and 40 off-topic. The lift shows 124 of 131 and only 7 of 40; channel-as-proof would show all 40.
- How often decisions change (card, persona level, cross-validated parameters) → 113 of 10,194 persona decisions change (1.1%). Hidden to shown: 66 correct, 19 wrong. Shown to hidden: 21 correct, 7 wrong. Topic level at own thresholds: 72 of 7,635 (0.9%): 27 rescued, 9 wrongly pulled in, 27 false shows removed, 9 lost.
- Same threshold as baseline (2.67) instead of the re-tuned one (3.06) → Lift only adds shows: 40 correct, 42 wrong; macroF1 76.9 to 79.5 instead of 81.0. Lifted scores beat title-only at every threshold from 2.4 to 3.6.
- Fetch gating: use the channel only when tau - delta <= b < tau → delta = 2.5 keeps all 64 flips (47 correct, 17 wrong) and macroF1 81.0 while needing the feed for 8.7% of (card, topic) pairs; delta = 2 keeps 42/47 correct flips (macroF1 80.3). Per persona, 9% (delta 2) to 22% (delta 3) of cards trigger a lookup before caching.
- Different base scorer: raw cosine instead of the calibrated baseline → The same lift transfers: mAP 83.8 to 89.4, macroF1 74.1 to 79.7, cvMacroF1 73.2 to 79.4.
- Watch page: watch vs watch+channel → Small: mAP +1.2, macroF1 +2.0, cvMacroF1 +3.9, persona accuracy +0.2 (half A +0.4, half B 0.0), wrongly hidden 14.0 to 13.2. 85 persona decisions change: hidden to shown 21 correct / 22 wrong, shown to hidden 32 correct / 10 wrong. Not worth a request.
- Gap closed between card and watch tiers → mAP 78%, wrongly hidden 76%. On macroF1 (81.0 vs 78.8), cvMacroF1 (80.1 vs 74.9) and persona accuracy (97.1 vs 96.7) card+channel is above the baseline watch tier.
- Paired bootstrap over videos (300 resamples), lift minus baseline → Card: mAP +3.6 (90% interval 2.0 to 5.3), macroF1 +4.6 (2.5 to 6.8), ahead in 100% of resamples. Watch: mAP +1.2 (0.3 to 2.3), macroF1 +2.3 (1.0 to 4.1). Persona accuracy up on both halves on cards (A 96.5 to 97.4, B 96.5 to 96.8).
- Split by how videos were collected (measurement only) → Query-collected: mAP 89.7 to 92.2, macroF1 77.9 to 82.8. Creator-collected: mAP 82.9 to 88.1, macroF1 73.3 to 78.8. The gain is not confined to the hand-picked channels.
- Channel name in the card text (already shipping) removed → mAP 87.0 to 83.0, cvMacroF1 73.8 to 71.3. The name alone already carries part of the creator signal; the bare name scored by itself is useless (mAP 49.9).

**Failure cases.**

- Wrongly pulled in: [learn Spanish] "Watch \"Happy Chinese\" with Language Player! Visit Languageplayer.io..." by Chinese Zero to Hero (title 2.66, channel 4.65, lifted to 3.66). The title scorer half-confuses the two languages and the channel profile inherits and tips it.
- Wrongly pulled in: [cooking] "ASMR MUKBANG BLACK BEAN FIRE NOODLES & CHICKEN NUGGETS (No Talking)" by Zach Choi (2.46, channel 4.34, lifted to 3.40) via an upload titled "would you eat this? #asmr #cooking (#recipe in des...".
- Wrongly pulled in: [piano performances] "Guitar Instrumental of Popular Songs 2026" by Kyla Dilova (3.00, channel 3.35, lifted to 3.18).
- Still missed: [guitar] "How to Use a Talk Box" by JustinGuitar (title -0.93, channel 5.88, lifted only to 2.48).
- Still missed: [cooking] "I Tested Viral Clickbait Recipes" by Joshua Weissman (-0.12, channel 4.07, lifted to 1.97).
- Still missed: [basketball] "This Comeback Should Have Been Impossible" and "There May Never Be Another GOAT" by JxmyHighroller (title about 0, channel 4.15, lifted to 2.1).
- Blind profile: [mukbang] "Eating Happy Meals in my car... until i'm Happy" and "The Erling Haaland Diet Challenge" by Matt Stonie. The channel profile is only 0.77 because the title scorer recognises none of his uploads as mukbang.
- Blind profile: [tech news] "The Real Reason NVIDIA's Board Folded" and "Why Xbox is Dying" by ColdFusion (channel profile 1.60).
- Still missed: [programming] "Rust in 100 Seconds" by Fireship (title -3.11, channel 0.56) and "Rust for Dummies in 12 Minutes" by Let's Get Rusty (-2.07, channel 3.03).
- Lost to the higher threshold: [tech news] "AI Tech Layoffs Explained by ex-Meta Principal Engineer" by Kun Chen (2.96) and "Agh, Google Made It Worse!" by TechLinked (2.93). tech-news F1 falls 43.2 to 32.6 on cards although its AP rises 68.0 to 70.1.
- Correctly held back (the prior-not-proof case working): [system design] "don't let AI rob you" by Hussein Nasser (title -2.18, channel 5.62, lifted to 1.72, stays hidden).

**Risks.**

- Corpus composition favours channels: 72 of 215 videos were collected per creator from hand-picked topical channels and 34 channels contribute 2 to 5 videos. A real home feed has more generalist channels, where the lift is simply inactive, so the real-world gain is probably smaller than measured.
- The profile inherits the title scorer's blind spots (no help for mukbang or tech news) and amplifies its confusions (a whole Chinese-lessons channel pulled in under learn Spanish). It should be re-measured on whichever base scorer wins the bake-off; it did transfer to raw cosine.
- Selection on dev: roughly 150 variants tried on 12 topics. The recommended one sits in a flat region (k 1 to 5, weight 0.3 to 0.7), but the bootstrap resamples videos, not topics.
- Threshold coupling: the best global threshold rises about 0.4. Cards whose channel was never fetched are then judged slightly more strictly on title alone (title-only macroF1 76.9 at 2.67, 75.2 at 3.06). At the old threshold the lift adds as many wrong shows as correct ones.
- Top-k of 15 is biased upwards: 87% of all (video, topic) scores rise by about 0.9, almost all far below any threshold. Debug labels should mention the channel only when the lift crossed the threshold.
- Persona-level evidence is modest: accuracy +0.6 on cards, and differences between lift variants (96.8 to 97.2) are within noise. On the watch page the persona gain is noise (+0.2).
- Staleness: the profile is the channel's latest uploads at fetch time, not at the video's upload time, and non-English upload titles get erratic scores (a Persian CSS tutorial ranks in the top 3 for system design on one channel).
- Blocklists: the lift also applies to Never-show-me topics, so ambiguous uploads from a creator known for a blocked topic get hidden (21 correct, 7 wrong on dev). Intended, but a behaviour change.
- channelSelf is present for only 47% of dev videos and likely fewer in a home feed, so nothing should depend on it.

**Cost in the product.** One 33 KB RSS request per channel, cacheable for days, and 15 short title embeddings per channel once (cache the 15 vectors, about 23 KB as float32, so editing topics needs only dot products). Zero extra embeddings per card. With the fetch band (tau - 2.5 <= b < tau for any listed topic) about 9% to 22% of cards trigger a channel lookup before caching, depending on the user's topics; everything else is decided on the title alone. No extra request on the watch page: reuse the cached profile if present.

### Independent verification — verdict: **ship** (reproduced: true; overfitting risk: low)

**Violations / caveats.**

- No hard rule violation found. best.mjs reads videos only through fieldsFor, uses no labels, sourceKind or split in scoring, computes no statistics from the evaluation videos and does not touch kb.json. Labels and sourceKind appear only in measurement code (evalkit.mjs, analysis.mjs, explore2/6).
- Dev-fitted constants (disclosed, soft): the default threshold shift of +0.4 is the dev optimum, and the fetch band delta = 2.5 was chosen because it preserves every flip on dev (delta = 2 loses 5 of 47 correct flips). Leave-one-topic-out thresholds for the lift are stable at 2.96 to 3.06, so the shift is not fragile, but both numbers must be re-derived on the final base scorer.
- Flattering headline (soft): cvMacroF1 80.1 on the single even/odd split is at the top of its neighbourhood (77.0 to 80.9 across weight 0.25 to 0.75 and topK 1 to 5). Fairer sizes of the card gain: all-splits cv +4.5 (74.8 to 79.3), leave-one-topic-out +3.5 (76.9 to 80.4). Selection was done on their own cvAll metric over roughly 150 variants.
- Budget (soft): the first lookup of a channel costs 15 title embeddings, above 'a handful per card' for that one card. It amortises through the per-channel cache; I measure about 15% of cards and 18% of distinct channels per persona falling in the fetch band at tau 3.06, delta 2.5 (range 2% to 36% by persona).
- Unhandled detail: 15 of 146 channel feeds repeat a title, so 'top 3' can be one upload counted three times (the Zach Choi cooking false positive is exactly this). De-duplicating titles costs nothing and is neutral to slightly positive (macroF1 81.0 to 81.3).
- explore4.mjs imports src/engine/lexicon.ts and reference-corpus.ts directly (exploration only, disclosed in NOTES.md; best.mjs does not).

**Robustness.** Exact reproduction (my re-implementation matches theirs to 0.0). The card gain survives every perturbation: weight 0.25 to 0.75, topK 1 to 5, 8 to 15 uploads all give macroF1 79.2 to 81.0 versus 76.9, cvAll 77.4 to 79.5 versus 74.8. Per phrasing: mAP +2.8/+4.3/+3.9, macroF1 +4.1/+3.3/+5.8 (even/odd cv dips 1.6 on phrasing 1; leave-one-topic-out there is +5.8). Both persona halves improve (A +0.9, B +0.3). Topic bootstrap: macroF1 +4.3 [1.6, 7.0], ahead in 99.7%. Holds on query-collected videos, single-video channels, with evaluation siblings removed from profiles, and on raw cosine. Placebo (another channel's uploads) falls to 72.9, so the signal is real and a wrong profile is costly. AP rises or ties on all 12 topics; tech-news F1 drops 10.6 through the higher threshold. Watch tier is noise: interval includes zero, worse below tau 2.8.

**Simpler alternative.** Top 1 instead of top 3, s = max(b, (b + best upload title score)/2), is within noise on dev (card+channel mAP 90.9, macroF1 80.6, cvMacroF1 79.1, cvAll 78.8, persona 97.1 / 6.0 / 14.9) and removes one constant. I do not recommend it: under placebo profiles (each channel given another channel's uploads, 10 shuffles) macroF1 falls to 70.4 for top 1 versus 72.9 for top 3 and 73.9 for top 5, and the share of off-topic pairs shown at tau 3.06 is 0.9% versus 0.6% (baseline 0.3%). The recommended form already has only two constants (topK 3, weight 0.5) in a flat region, so there is nothing worth simplifying; the only change I would make is de-duplicating upload titles. Verifier scripts: eval/experiments/channel/verify/{kit,stress,persona,extras,transfer}.mjs under the project root.

**What the verifier would ship.** Ship on feed cards as specified: s = max(b, (b + c)/2), c = mean of the 3 best title scores among the channel's up to 15 latest uploads (video itself excluded), applied to allow and block topics alike (lifting only one side loses the persona gain: 96.6 or 96.7 versus 97.1). Add one guard: de-duplicate upload titles first. Raise the default threshold by 0.4; at the old threshold topic-level flips are 40 right, 42 wrong. Fetch only when tau - 2.5 <= b < tau (reproduces the ungated result exactly at 3.06). Keep top 3, not top 1: equal on dev, but worse when the profile is misleading. Do not fetch for the watch page. Re-derive the threshold shift and re-check the weight on the final base scorer: on raw cosine, weight 0.25 keeps only half the gain. Expect roughly +3.5 to +4.5 cvMacroF1, not +6.3.

---

## Track: comments — Whether top comments help

Code and notes: `eval/experiments/comments/` (best.mjs, NOTES.md, verify/)

### Researcher's report (confidence: medium)

**Recommendation.** Do not use comments as a general signal: averaging them into the score does not help and letting them veto a match is harmful. One narrow use survives: a rescue-only tie-breaker for near misses at strict settings (+1.7 macroF1, +0.6 mAP, persona accuracy 96.7 to 97.5; at a fixed threshold of 3.0 it fixes 15 misses and creates 5 false alarms). It does nothing at threshold 2.0 or below, including today's default of 1.5. The gain depends on one fragile constant and every wrong rescue is a sibling topic. Ship it only if the comment request is cheap to build; otherwise skip comments and spend the request budget on other evidence first.

**Mechanism.**

Everything is on today's score scale (eval/lib/baseline.mjs; slider 0 to 3.5).

1. Compute S_watch as today (max over "title — channel" and "title. tags. description[0..300]").
2. For each listed topic, fetch comments only if 2.0 <= S_watch < tau (tau = strictness threshold in force for that list). Otherwise the decision is S_watch.
3. Take the first 12 top comments in YouTube's order, whitespace-normalised, empty ones dropped. If fewer than 3 remain, stop: use S_watch.
4. Score each comment against the topic exactly like a channel-less title: embed the comment text alone and apply the same anchors, z-score calibration and contrast penalty as the watch score (baseline scoreAgainst, max(name, 0.6*bestTerm + 0.4*name)).
5. C = arithmetic mean of the 3 highest comment scores.
6. Fused score: if S_watch >= 2.0 and C >= 3.5 then S = max(S_watch, min(C, S_watch + 1.5)); else S = S_watch. Comments never lower a score.
7. Use S in place of S_watch for both the whitelist and the blacklist, with the existing resolve rule unchanged.

Thresholding S at tau is identical to: matched iff S_watch >= tau, or (2.0 <= S_watch < tau and C >= max(tau, 3.5)). So the score is threshold-free and the fetch is purely lazy.

Constants: TAKE 12 (embedding budget), TOP 3, MIN_COMMENTS 3, FLOOR 3.5 (cleared by 59% of on-topic and 0.4% of unrelated video-topic pairs), WATCH_MIN 2.0, CAP 1.5 (slider maximum minus WATCH_MIN; affects only whitelist/blacklist comparison).

Debug label: "matched <topic> via comment '<highest-scoring comment>'" whenever S > S_watch.

**Parameters.** TAKE=12 comments (first in YouTube's top order); TOP=3 (mean of the 3 best comment scores); MIN_COMMENTS=3; FLOOR=3.5 (minimum comment evidence; the sensitive constant: 3.0 gives 19 fixes vs 25 breaks at tau=3, 4.0 gives 2 vs 2); WATCH_MIN=2.0 (minimum watch score for a rescue; 1.5 and 2.5 are slightly worse); CAP=1.5 (maximum lift; changes no topic decision). No like weighting, no length filter. resolve and its grid are unchanged from eval/lib/baseline.mjs. Files: eval/experiments/comments/best.mjs and NOTES.md in the same directory (experiment scripts 01 to 14 alongside).

**Results.**

| variant | tier | mAP | macroF1 | cvMacroF1 | persona acc | wrongly shown | wrongly hidden |
|---|---|---|---|---|---|---|---|
| baseline (shipping today) | watch | 91.6 | 78.8 | 74.9 | 96.7 | 6.2 | 14 |
| best.mjs: rescue-only tie-breaker (top-3 of first 12, watch >= 2.0, comments >= 3.5, lift <= 1.5) | watch+comments | 92.2 | 80.5 | 78.1 | 97.5 | 6.1 | 12.4 |
| best.mjs on a tier without comments (falls back to baseline) | watch | 91.6 | 78.8 | 74.9 | 96.7 | 6.2 | 14 |
| comments only: mean of top-3 of 20 | watch+comments | 83 | 70.3 | 68 | 95.5 | 9 | 22.2 |
| comments only: max | watch+comments | 80 | 68.2 | 67.8 | 95.5 | 8.7 | 27 |
| comments only: centroid | watch+comments | 80.6 | 67.2 | 65.5 | 94.6 | 8.9 | 29.2 |
| comments only: mean of all | watch+comments | 78.2 | 61.5 | 51.7 | 94.3 | 10.9 | 36.9 |
| comments only: like-weighted top-3 | watch+comments | 83 | 70.3 | 68.3 | 95.6 | 9 | 24.6 |
| always: 0.8*watch + 0.2*top-3 | watch+comments | 92.4 | 79.2 | 76.5 | 96.9 | 6.5 | 13.5 |
| always: 0.65*watch + 0.35*top-3 | watch+comments | 92.3 | 78.5 | 72.1 | 96.9 | 6.9 | 14.3 |
| always: 0.5*watch + 0.5*top-3 | watch+comments | 91.9 | 78.7 | 72.7 | 97 | 7.2 | 15.9 |
| always: 0.5*watch + 0.5*centroid | watch+comments | 90.8 | 76.5 | 71.8 | 95.8 | 7.6 | 15.1 |
| always: 0.5*watch + 0.5*mean of all | watch+comments | 91.1 | 75.9 | 69.5 | 95.7 | 8.2 | 13.3 |
| always: max(watch, top-3), no floor, no band | watch+comments | 91.8 | 80.2 | 79.7 | 97 | 7.2 | 17.4 |
| rescue of 20 comments, floor 3.5, any watch score (not banded) | watch+comments | 92.4 | 80.2 | 75.7 | 97 | 7.2 | 17.4 |
| rescue of 20 comments, floor 3.5, lift capped at 1.5 (banded) | watch+comments | 92.8 | 80.7 | 77.6 | 97.1 | 6.4 | 11 |
| rescue with centroid instead of top-3 (floor 4) | watch+comments | 91.4 | 79 | 75.6 | 96.9 | 6.2 | 13.4 |
| rescue with max instead of top-3 (floor 4.5) | watch+comments | 91.5 | 79.6 | 77.2 | 96.8 | 6.1 | 12.6 |

**Ablations.**

- Aggregate: mean of top-3 versus max, centroid, mean of all (comments alone) → Top-3 is best (mAP 83.0); max 80.0, centroid 80.6, mean of all 78.2 with cvMacroF1 collapsing to 51.7. Inside the close-call band (|watch - tau| <= 0.5) AUC is 0.81 for top-3 against 0.67 for the watch score, 0.78 max, 0.73 centroid, 0.70 mean.
- Like weighting (weight 1 + log10(1 + likes)) → No measurable difference: comments-only mAP 83.0 vs 83.0; as a rescue at tau=3, 23 fixes / 19 breaks vs 22 / 16 unweighted.
- Length filter (comments with at least 5, 8 or 12 words) → No measurable difference: comments-only mAP 82.3 to 82.9 vs 83.0; rescue at tau=3 gives 19 / 13 vs 22 / 16.
- Number of comments read (5, 8, 12, 16, 20) → At tau=3, fixes / breaks: 2/0, 6/4, 16/8, 20/10, 22/16 (floor 3.5, lift 1.5). Twelve fits the embedding budget and has the best ratio among the settings that do anything.
- Always (weighted average) instead of tie-breaker → Does not help: weight 0.2 is within noise (macroF1 +0.4, cvMacroF1 +1.6), weights 0.35 and 0.5 lose 2 to 3 points of cvMacroF1 and raise wrongly shown to about 7%.
- Veto: hide a passing video (tau <= watch <= tau+1) when top-3 comment evidence is below 2.0 → Harmful at strict settings: at tau=3.0, 8 false alarms removed for 15 new misses (macroF1 78.6 to 76.7); at 3.5, 3 for 5. The misses are mukbang (7) and tech-news (4), where commenters do not name the topic. The gain at tau=2.0 (51 vs 14) is no better than raising the threshold.
- Rescue at a fixed threshold (best.mjs), by strictness → Fixed / broken decisions: tau 1.5 and 2.0: 0 / 0 (rule inert); 2.5: 5 / 2; 3.0: 15 / 5 (10 vs 3 distinct videos); 3.5: 30 / 10 (20 vs 6). macroF1 at tau=3.0 goes 78.6 to 80.5, at 3.5 from 76.1 to 80.1.
- Comment floor 3.0 or 4.0 instead of 3.5 → Fragile: 3.0 gives 19 fixes / 25 breaks at tau=3 (macroF1 79.5); 4.0 gives 2 / 2 (78.7). Thirteen of the 15 fixes have comment evidence between 3.5 and 4.0.
- Remove the band (rescue at any watch score) or the watch minimum → Unbanded: persona accuracy 97.0, wrongly shown 7.2, wrongly hidden 17.4, against 97.1 / 6.4 / 11.0 banded. Without the 2.0 minimum the rule is slightly harmful at relaxed settings (tau=2.0: 1 fix / 5 breaks).
- Contrast against the topic's 8 nearest knowledge-base neighbours to remove sibling errors → Negative: removes fixes and breaks in equal proportion (tau=3: 22 / 16 becomes 9 / 5 strict or 16 / 11 lenient), because neighbours mix siblings (learn Italian) with sub-topics (Italian food under cooking).
- Apply the rescue to Show-me topics only, or Never-show-me topics only → Both lists benefit: Show-me only fixes 35 persona decisions and breaks 8; Never-show-me only fixes 18 and breaks 7; both together 51 vs 14 (measured with lift cap 1.0).
- One embedding for all comments (first 1,000 characters concatenated) → Worse than per-comment top-3: comments-only mAP 79.4 vs 83.0; averaged in at weight 0.2 it gives mAP 91.8, macroF1 78.6, no gain over baseline.
- Paired bootstrap over videos (300 resamples), best.mjs minus baseline → macroF1 +1.9 points (90% interval +0.6 to +3.5, positive in every resample); cvMacroF1 +1.6 (-0.9 to +4.3, positive in 90%). Optimistic, since the constants were chosen on the same videos.

**Failure cases.**

- Wrong rescue (sibling topic): 'Learn Spanish in 35 minutes: The 100+ everyday Spanish sentences you need to know' (Butterfly Spanish) shown for 'Chinese language learning' and 'mandarin chinese lessons'; watch 2.97, comments 3.69 via a joking comment about learning Spanish.
- Wrong rescue (sibling topic): 'how to start learning mandarin chinese by Yourself for Free as a complete beginner' (baobaopearly) shown for 'Spanish language learning' and 'learn Spanish'; watch 2.47, comments 4.44 via a comment about switching Duolingo from Spanish.
- Wrong rescue (sibling topic): 'Most People Aren't Ready for What Crypto Does Next.' (Altcoin Daily) shown for 'investing'; watch 2.65, comments 3.82.
- Wrong rescue at tau=3.5: 'EASY SPANISH LISTENING PRACTICE, Spanish Book Reading' (Spanish After Hours) shown for 'learn Mandarin' via a comment praising the lesson format.
- Wrong rescue at tau=3.5: 'Guitar Lesson 1 - Absolute Beginner? Start Here!' (Andy Guitar) shown for 'programming tutorials' via a comment asking for an easier lesson.
- Not helped: tech-news gets 0 fixes and its F1 drops 38.1 to 35.0 once the threshold moves up; comments under 'Life Lessons From Big Tech Workers Who Got Laid Off' (Business Insider) discuss retirement savings, not tech news.
- Veto failure: mukbang videos such as 'ASMR MUKBANG BLACK BEAN FIRE NOODLES & CHICKEN NUGGETS (No Talking) EATING SOUND' (Zach Choi) have comments that rarely name the topic, so a veto hides 7 correct mukbang matches at tau=3.
- Correct rescues, for contrast: 'Why This Simple Italian Pasta Tastes So Good' (cooking, watch 2.19, comments 4.44); 'React Tutorial Full Course - Beginner to Pro' (coding, 2.45 to 3.94); 'Garrick Ohlson Ballade n.1 in G Minor Op.23' (piano recitals, 2.50 to 3.61); 'Roth IRA Explained Simply for Beginners' (index fund investing, 2.06 to 3.51).

**Risks.**

- The comment floor (3.5) is fragile and tied to today's score scale; if the base scorer or its anchors change, re-derive it (about the 99.5th percentile of top-3 comment evidence on unrelated videos, which needs no labels).
- Measured only on top of today's baseline. A stronger base scorer leaves fewer near misses to rescue, so the gain will probably shrink; a base that separates sibling topics would also remove most wrong rescues. Re-measure after the base changes.
- The rule is inert at the shipped default strictness (1.5) and at any threshold of 2.0 or below; its value depends on the product running at a stricter threshold (the baseline's own best is about 2.8 to 3.0).
- Five constants were settled on 215 videos with about 13 positives per topic; cvMacroF1 swings between 73.7 and 78.5 across near-identical variants, so the headline +3.2 is not trustworthy. The steadier evidence is macroF1 +1.7, mAP +0.6 and both persona halves gaining accuracy.
- Wrongly hidden did not improve on both persona halves in the harness (A 4.3 to 6.9, B 23.7 to 17.8) because the fused score's best threshold is higher; only persona accuracy moved the same way on both halves.
- Sibling topics (one language, one kind of investing) are the systematic failure and cannot be fixed inside this track.
- Comments may be disabled, sparse on new uploads or in another language; 8 of 215 development videos have fewer than the 3 comments the rule needs. Behaviour then silently falls back to the watch score.
- Not tested: replies, the pinned creator comment as a separate signal, and how reliably the comment request works without the user scrolling.

**Cost in the product.** One comment request plus 12 extra embeddings, only on watch pages where a listed topic's watch score is in [2.0, tau). That is 3.5% of video-topic decisions at tau=3.0, 4.8% at 3.5, 2.0% at 2.5 and none at 2.0 or below; about 7% of persona-video pairs on this topic-heavy corpus. No extra per-topic anchors and nothing to precompute or ship. Per comment: one embedding and the same dot products as a title. New code: the comment fetch, a top-3 mean and a five-line fuse function.

### Independent verification — verdict: **needs-work** (reproduced: true; overfitting risk: high)

**Violations / caveats.**

- No hard rule violation in the scorer: best.mjs reads videos only through fieldsFor, never touches labels, sourceKind or split, and computes no statistics from the evaluation videos at run time (labels appear only in the measuring scripts 02 to 14).
- Constants fitted on the data they are reported on (disclosed by the author): FLOOR 3.5, TAKE 12, TOP 3 and WATCH_MIN 2.0 were all chosen on the same 215 development videos using labels. FLOOR's stated justification (cleared by 59% of on-topic and 0.4% of unrelated pairs) is itself a labelled statistic of the evaluation set. When I choose the constants on one set of topics and test on the others, the gain roughly halves (see robustness).
- Embedding budget slightly exceeded on pages that fetch: 12 comments + 2 watch texts = 14 embeddings against 'about a dozen', and comments are much longer than titles.
- Misleading claim: the report says the floor can be re-derived 'without labels' as the 99.5th percentile of comment evidence on unrelated videos. Knowing which videos are unrelated needs labels. A truly label-free proxy (pairs the watch score itself rates below 1.0) gives 2.79, not 3.5, and the per-topic 99th percentile ranges from 1.2 (crypto trading) to 3.3 (mukbang), so one global floor does not mean the same thing for every topic.
- Minor: the harness persona numbers were measured with the fused score applied to every pair (comments needed on 15.6% of persona-video pairs), not with the lazy rule described for the product (5.7% at threshold 3.0). I re-measured the lazy rule and it gives the same persona accuracy (97.5), so the claim holds, but the reported number was not the lazy one.

**Robustness.** The signal is real but small and fragile. Real: giving each video another video's comments (placebo, 5 shuffles) is negative every time, and the rule beats baseline in 97.6% of all 462 topic-half splits (mean cvMacroF1 +2.4). Fragile: raising FLOOR 7% (3.75) erases the persona gain (96.7) and leaves 4 fixes / 3 breaks at threshold 3.0; lowering it to 3.0 gives 19 / 25. TAKE 6 does nothing, TOP 4 or 5 does nothing. At threshold 3.0, 11 of 15 fixes sit in one evidence bin (3.5 to 3.75). The gain per phrasing is uneven: cvMacroF1 +0.4, 0.0, +2.0; the canonical phrasing gets 2 fixes / 2 breaks. Cooking supplies 6 of 15 fixes; every break is a sibling topic (Spanish vs Mandarin, crypto vs investing). With constants chosen on other topics, the gain is +1.1 to +1.5 macroF1 (positive in 67 to 77% of folds), +0.8 at threshold 3.0, zero at 2.5. Both persona halves gain accuracy (A +1.0, B +0.6).

**Simpler alternative.** Two constants do nothing and can go: CAP and MIN_COMMENTS (every metric and every fix/break count is identical without them). The four-constant rule is: when 2.0 <= S_watch < tau, fetch comments, score the first 12 like channel-less titles, take C = mean of the 3 highest scores, and count the topic as matched iff C >= max(tau, 3.5). Equivalently S = max(S_watch, C) when S_watch >= 2.0 and C >= 3.5. WATCH_MIN cannot also be dropped (16 fixes / 17 breaks at threshold 3.0 without it). Max instead of top-3 is worse (25 / 32). The simplest alternative of all, no comments, is within noise of the honest estimate (+1.1 to +1.5 macroF1 when constants are chosen out of fold, under the 1.5-point noise bar).

**What the verifier would ship.** Do not build comments into this release. The researcher's own verdict (mostly no) is correct and their numbers reproduce exactly, but the one surviving use is not ready: its honest gain is about 1 point of macroF1, it is inert at the shipped strictness of 1.5 and anything up to 2.0, it depends on a floor that stops working when moved 7%, and that floor sits on a score scale the other tracks are about to change. It also systematically shows sibling topics (Spanish lessons to a Mandarin learner). Revisit only after the new base scorer is fixed and the default strictness is near 3: re-fit the floor on that scale, use the four-constant version (TAKE 12, TOP 3, FLOOR 3.5, WATCH_MIN 2.0), and require the gain to hold on the held-out topics. Averaging comments in, or letting them veto, should never ship.

---

## Track: transcript — Whether the start of the transcript helps

Code and notes: `eval/experiments/transcript/` (best.mjs, NOTES.md, verify/)

### Researcher's report (confidence: medium)

**Recommendation.** Use the transcript only as a second opinion on close calls, and average it in; never max it in. When a topic's watch score is within 1 of the threshold, fetch the transcript, score the centroid of its first three 600-character chunks like a title, and shift the score by half its distance from a neutral value of 2.0. On today's baseline this gives +3.5 macroF1 (90% interval 2.1 to 5.1), +6.3 cvMacroF1 and 27% fewer persona errors, with a request on about 10% of watch pages. Most of the gain is removing sibling-topic false positives, so build it after the watch-tier improvements and expect +1 to +2.5 then.

**Mechanism.**

1. Compute today's watch score w per topic, unchanged. τ is the user's threshold (2.8 on the baseline scale).
2. If no allow or block topic has |w − τ| < 1, stop: no request.
3. Fetch the transcript once per video. Clean it: remove zero-width characters, [bracketed] annotations up to 40 characters, (parenthesised) annotations up to 25 letters, and ">>" markers; collapse whitespace; keep the first 1,800 characters. If that has fewer than 50 distinct words (lower-cased, split on non-letter/digit), treat the transcript as missing.
4. Split into chunks of at most 600 characters at the last space before the limit; drop a trailing fragment under 200 characters (leaves 3 chunks). Embed each chunk without the title. c = L2-normalised mean of the chunk vectors.
5. For each topic with |w − τ| < 1: t = the baseline topic score of c, using the same function as for titles (same anchors, z-score against background titles, contrast penalty 0.5, max(name, 0.6·bestTerm + 0.4·name)). Then s = w + 0.5·(t − 2.0).
6. Every other topic, and every video without a usable transcript, keeps s = w (a missing transcript is exactly neutral).
7. Whitelist/blacklist resolution runs unchanged on s.
Debug label: "system design: page 2.78, transcript 4.67 → 4.12 (via distributed systems)".
Budget variant: consult only when τ ≤ w < τ + 1 (half the requests, +3.0 instead of +3.5 macroF1).
In the harness the band is centred on the constant 2.8 because the harness tunes its threshold after scoring.

**Parameters.** chars = 1800 (plateau 1200 to 3000; 600 slightly worse, 6000 no better). chunk = 600 characters (about 130 word pieces). minDistinct = 50 words (real speech had 75 or more, junk captions 48 or fewer). beta = 0.5 (transcript counts half as much as the page; 0.33 to 1 behave alike; joint CV picked 0.15 to 0.6). neutral m = 2.0 (75% of on-topic close calls score above, 75% of off-topic below; 2.0 to 2.8 give the same result at the default threshold). band = 1.0 (0.5 loses about 1 point, wider changes nothing). Gate centre = user threshold (2.8 in best.mjs). All values are in the baseline's z-score units: if the combined scorer changes scale, m is roughly the default threshold minus 0.8 and must be re-derived.

**Results.**

| variant | tier | mAP | macroF1 | cvMacroF1 | persona acc | wrongly shown | wrongly hidden |
|---|---|---|---|---|---|---|---|
| baseline watch, no transcript | watch | 91.6 | 78.8 | 74.9 | 96.7 | 6.2 | 14 |
| RECOMMENDED (best.mjs): s = w + 0.5*(t - 2) when /w - 2.8/ < 1, 3x600 centroid | watch+transcript | 92 | 82.3 | 81.2 | 97.6 | 5.2 | 12.3 |
| same rule, only above the threshold (2.8 <= w < 3.8), half the requests | watch+transcript | 92.2 | 81.9 | 79 | 97.4 | 5.5 | 13.5 |
| same rule, always on (transcript fetched for every watch page) | watch+transcript | 91.9 | 82.5 | 81.2 | 97.7 | 5.3 | 11.4 |
| same rule, only below the threshold (1.8 <= w < 2.8) | watch+transcript | 91.2 | 79.2 | 76.7 | 96.9 | 6.4 | 13.5 |
| plain max(w, t), always on, 3x600 centroid | watch+transcript | 91.2 | 79.9 | 77.4 | 97.2 | 6.6 | 13.4 |
| plain max(w, t), 600-char chunks over 6000 chars, max pooling | watch+transcript | 89.1 | 76 | 72.2 | 96.6 | 7 | 18.1 |
| recommended rule with one text of the first 1200 chars (1 embedding) | watch+transcript | 91.6 | 81.9 | 80.5 | 97.5 | 5.4 | 11.5 |
| recommended rule with one text of the first 600 chars | watch+transcript | 91.9 | 81.1 | 80.7 | 97.2 | 5.8 | 14 |
| recommended rule with 10x600 centroid (all 6000 chars) | watch+transcript | 92.2 | 81.4 | 79.6 | 97.6 | 5.6 | 13.9 |
| recommended rule with title prepended to each chunk | watch+transcript | 91.8 | 81.3 | 79.7 | 97.5 | 5.6 | 12.9 |
| transcript score alone (replaces the watch score) | watch+transcript | 87.8 | 77.6 | 75.7 | 96.7 | 6.5 | 17.1 |
| card score alone (title and channel) | card | 87 | 76.9 | 73.8 | 96.5 | 6.1 | 22.7 |
| title + transcript only: card + 0.5*(t - 2), always on, no description or tags | watch+transcript (card fields + transcript only) | 89.4 | 79.4 | 78 | 97.2 | 5.8 | 16.2 |
| title + transcript only: max(card, t) | watch+transcript (card fields + transcript only) | 90.2 | 80.5 | 79.1 | 97.2 | 5.7 | 14.6 |
| control without transcript: 0.5*max + 0.5*mean of the two existing watch texts | watch | 91.3 | 78.3 | 74.5 | 96.6 | 6.5 | 16.8 |
| proxy for a better-calibrated watch score (S-norm against knowledge-base names), no transcript | watch | 91.8 | 80.3 | 78 | 97.2 | 5.7 | 14.2 |
| S-norm proxy + transcript (weighted mean 1/3 on close calls) | watch+transcript | 92.4 | 82.4 | 80.7 | 97.7 | 5 | 12.1 |

**Ablations.**

- Fusion: max(w, t) instead of averaging (also max with an offset of 0.5 or 1, and boost-only w + 0.5*max(0, t - w)) → No reliable gain: macroF1 76.0 to 80.2 depending on representation versus 78.8; paired bootstrap +1.2, 90% interval [-0.8, 3.4]. More chunks under max is worse (10 chunks: cvMacroF1 72.2).
- Fusion: weighted mean with transcript weight 0.25 to 0.5, any representation → Every representation gains: macroF1 80.1 to 82.1, cvMacroF1 78.0 to 82.0, persona accuracy 97.2 to 97.7. Joint CV of weight and threshold on the other topic half: 78.4 to 79.8 versus 74.9.
- Control: average the two existing watch texts instead of adding a transcript → No gain (macroF1 77.1 to 79.4). The improvement comes from the transcript as an independent view, not from averaging.
- Amount of transcript: 600, 1200, 1800, 3000, 6000 characters → 600 gives most of it (macroF1 81.1); flat from 1200 to 3000 (81.9 to 82.4); 6000 no better (81.4; bootstrap 1800 to 6000: -0.9, [-2.0, 0.3]).
- Pooling: centroid versus mean of chunk scores, top-2 mean, max → Centroid 82.3, mean 81.8, top-2 81.7, max 81.5. Centroid to max: -0.9, better in only 5% of resamples.
- One text versus chunks over the same span → Centroid of 600-char chunks beats one text of the same 1200 or 1800 chars by 0.8 to 0.9 points (better in 95 to 96% of resamples) and is independent of the model's truncation length.
- Title prepended to each chunk → Does not help: -0.7 points (better in 9% of resamples) with chunks; +0.2 as one text. The title is already in w.
- Always on versus close calls only → Identical: band 1 versus always on differs by 0.1 [-0.1, 0.4]. Band 0.5: macroF1 81.4. Band 1 consults the transcript for 4.9% of decisions.
- Which side of the threshold → Above only (tau <= w < tau+1): +3.0 [1.9, 4.3]. Below only: +0.3 [-0.9, 1.4]. Close-call AUC of the page score is 65.8 just above the threshold and the transcript lifts it to 84.7; just below, 64.4 to 70.0.
- Neutral point tied to the threshold (weighted mean) versus fixed at 2.0 → Same at the default threshold (82.1 versus 82.2). At stricter thresholds the weighted mean hurts (tau 3.6: 73.6 versus watch 75.1) while the fixed neutral point never does (79.4).
- Usable-transcript filter: 80 characters, 300 characters, 50 or 100 distinct words, no clean-up → macroF1 81.3 to 82.2: no measurable difference. Kept at 50 distinct words as a safety rule against music and ASMR captions.
- Same idea on a better-calibrated watch score (S-norm proxy) → Base rises to 80.3; transcript adds +2.3 [0.6, 4.1] always on, +1.2 [-0.1, 2.5] as an above-only veto. About half to two thirds of the gain survives.
- Per-topic effect of the recommended rule (F1) → programming 71.0 to 88.8, learn-chinese 80.4 to 93.8, learn-spanish 89.3 to 96.1, crypto 88.5 to 92.9; tech-news worse 38.1 to 33.3; basketball 98.9 to 97.6; others within one point.
- Decision flips at a fixed threshold of 2.8 (7,635 decisions) → 1.0% flip: 46 off-topic videos correctly hidden, 13 on-topic rescued, 18 off-topic wrongly shown, 3 on-topic wrongly hidden. Persona errors 332 to 243 (132 removed, 43 introduced).

**Failure cases.**

- Wrongly shown for cooking on all three phrasings: 'YUMMY Foods Mukbang | Extra Huge Lobster, King Crab, Imitation Crab, Onion Boil' (page 2.79, transcript 3.73) and 'MOST SATISFYING TikTok Mukbangs | Chipotle, Subway, Jersey Mike's, Taco Bell' (2.76, 3.10): describing food sounds like cooking
- Wrongly shown for system design: 'Why Big Tech Is Incompatible with Democracy | Bruno Giussani | TED' (page 1.97, transcript 5.31)
- Wrongly shown for personal finance: 'Most People Aren't Ready for What Crypto Does Next.' (2.54, 4.08) and 'Top 3 Altcoins to BUY RIGHT NOW (During the Crash)' (2.61, 3.20)
- Wrongly shown for learn Spanish: 'how to start learning mandarin chinese by Yourself for Free as a complete beginner' (2.47, 3.36)
- Wrongly hidden for tech news: 'Agh, Google Made It Worse!' (page 2.93, transcript -0.14) and 'It's happening, Rockstar' (3.00, 0.90): commentary does not sound like the phrase 'tech news'
- Wrongly hidden for NBA: '5 Game-Changing Shooting Drills for Perfect Footwork' (2.93, 1.33)
- Wrongly hidden at persona level after threshold re-tuning: 'Design Uber w/ a Ex-Meta Staff Engineer: System Design Interview breakdown' and 'Session Vs JWT: The Differences You May Not Know!'
- Captions with no usable speech, caught by the 50-distinct-word filter: 'Guitar Instrumental of Popular Songs 2026' ('Heat. Hey, Heat.'), 'ASMR Korean Food MUKBANG' (snorts and laughter), 'Yuja Wang: Brahms Piano Concerto No. 2' (movement names only), 'ILLIT It's Me Dance Practice' (lyrics)
- Correct fixes for comparison: 'EASY SPANISH LISTENING PRACTICE' no longer shown for learn Chinese (3.50, -0.03); 'BITCOIN: WATCH BEFORE THE NEXT 48 HOURS!!!' no longer shown for personal finance (3.27, 0.90); 'How Netflix Scales to Millions of Users (Deep Dive)' rescued for system design (2.78, 4.67)

**Risks.**

- The gain overlaps with better watch-tier calibration: most fixed errors are sibling-topic confusions. On an S-norm proxy the gain fell from +3.5 to between +1.2 and +2.3. Re-measure after combining.
- It is not a better ranker: mAP +0.4 and oracleF1 +0.4. The benefit exists only at the single global threshold.
- The neutral value 2.0, the band 1.0 and the gate centre 2.8 are in the baseline's z-score units and must be re-derived if the combined scorer changes scale.
- The harness tunes its threshold after scoring, so best.mjs centres the band on the constant 2.8 (the tuned threshold ended at 3.06). The product-faithful check is the strictness sweep in NOTES.md, where the rule is never worse than watch from 2.0 to 4.0.
- The harness model truncates at 512 word pieces, not 256 as first assumed (the embedding stops changing after about 2,800 characters). 600-character chunks are unaffected; single-text results above 1,200 characters would not transfer to a 256-piece product.
- Non-English transcripts on non-language topics are untested (captionLanguages is empty in the corpus) and would probably be vetoed wrongly by the English-only model.
- Topics defined by format rather than vocabulary get worse or confused: tech-news F1 -4.8; mukbang transcripts read as cooking.
- The below-threshold half of the band shows no measurable gain at the default threshold (13 rescued against 18 broken); it is kept only because it protects strict slider settings. Sample is too small to settle this.
- All constants were chosen on the development split. They sit on plateaus and hold in both topic folds and both persona halves, but were not checked on a third set.
- Transcript availability and request cost inside the extension were not measured, only the value of the text.
- common.mjs imports src/engine/lexicon.ts and reference-corpus.ts directly, as eval/lib/baseline.mjs does, because lib does not re-export the anchors needed to score a centroid vector. best.mjs itself imports only ../../lib and its own directory.

**Cost in the product.** One transcript request only when some allow/block topic has a watch score within 1 of the threshold: about 10% of watch pages per persona in this topic-centred corpus (range 1 to 27%), 4.6% for the above-only variant, and less in a real feed. The request returns the whole track (roughly 10 KB per minute of video) although only the first 1,800 characters are used. Then 3 embeddings, one vector average, and one topic scoring per close-call topic. No extra anchors, no shipped data, nothing on feed cards. 179 of 215 videos (83%) had a usable transcript; the rest keep the watch score. Whether the caption endpoint is reachable from the extension was not tested.

### Independent verification — verdict: **ship-simplified** (reproduced: true; overfitting risk: medium)

**Violations / caveats.**

- No rule violation in the scorer: best.mjs and common.mjs read videos only through fieldsFor, never touch labels, sourceKind or split, compute no statistics from the evaluation videos, use no network and no holdout data. Labels appear only in measurement scripts.
- Minor: every constant (beta 0.5, neutral 2.0, band 1.0, gate centre 2.8, minDistinct 50) was chosen on the same development split it is reported on, and neutral 2.0 was read off labelled on/off-topic quartiles. Disclosed by the researcher. Not material: all sit on plateaus, and choosing beta, neutral and threshold on one topic half and applying them to the other still gives 80.6 against 73.1 for watch.
- Minor: gate centre 2.8 is the development-tuned watch threshold hard-coded into the scorer. Re-running with the gate centred on whichever threshold is actually applied gives the same result (cross-validated macroF1 81.0 either way).
- Minor: analyze.mjs reads v.title, v.transcript and v.labels directly for diagnostic printing (not scoring).
- Minor: common.mjs imports src/engine/lexicon.ts and reference-corpus.ts directly (read-only, as eval/lib/baseline.mjs does).
- Budget respected: 2 watch texts + 3 chunk embeddings per close-call watch page, no extra anchors, no shipped data. One of 533 chunks exceeds 256 word pieces (257); median 143.
- Wording in their NOTES is slightly off: 'a transcript can move a score by about +/-1 at most' is false (the TED talk moves +1.66 for system design). Capping t at 4 costs nothing (82.5 macroF1).

**Robustness.** Every constant is on a plateau: beta 0.25–1, neutral 1–3, band 0.5–infinity, gate centre 2.3–3.3, chars 900–2700, chunk 300–900, minDistinct 0–100 all give macroF1 81.4–82.5 and persona accuracy 97.4–97.7 (watch 78.8 / 96.7). Over all 462 topic-half splits the cross-validated gain averages +5.3 (5–95%: 3.1–8.2). At fixed thresholds 2.0–3.2 with no re-tuning: +2.5 to +4.9. Per phrasing macroF1 +2.8/+2.0/+4.0; persona halves A +1.4, B +0.4; 14 of 16 personas equal or better. Shuffled transcripts collapse to 72–74, so the signal is real. Weak point: concentration. Programming, learn-chinese and learn-spanish carry it; without those three the gain is +0.5 macroF1 and cv falls 1.4. Resampling topics as well as videos: +3.7, 90% interval [0.4, 7.5]. Cooking gets worse (-3.6 F1, mukbang transcripts). On an S-norm base, also with matching KB entries removed, +1.7 to +2.4 survives.

**Simpler alternative.** Drop the four clean-up regexes and use two chunks instead of three; both are within noise of the recommended version (macroF1 82.1, cvMacroF1 82.3, persona accuracy 97.6 against 82.3 / 81.2 / 97.6). Exactly: collapse whitespace, take the first 1,200 characters, skip if under 50 distinct words, split into 600-character chunks at the last space, embed each without the title, L2-normalise the mean, score it like a title to get t. If |w - tau| < 1 then s = w + 0.5*(t - 2.0), else s = w. Even with no filter and no clean-up, three chunks give 82.2 / 81.0 / 97.5, so the filter is a safety line, not a tuned one. The gate is purely a cost saving: always-on gives 82.5 / 81.2 / 97.7 with no band or centre constants. A single 1,000-character text (one embedding) is slightly weaker: 81.6 / 80.1 / 97.3. Above-only gating halves requests but loses the gain at strict thresholds (tau 3.6: -0.1 against +4.3).

**What the verifier would ship.** Ship the simplified variant, after the watch-tier scorer is final. If |w - tau| < 1 for any allow or block topic, fetch the transcript; first 1,200 characters, whitespace collapsed; skip if under 50 distinct words; two 600-character chunks, no title; t = topic score of their normalised mean; s = w + 0.5*(min(t, 4) - 2.0). Centre the gate on the user's threshold and gate both sides. Apply to block topics too: allow-only raises wrongly shown from 5.3 to 6.6. Re-derive the neutral value (default threshold minus 0.8) if the score scale changes, and re-measure: expect about +2 macroF1 and +0.4 to +0.7 persona accuracy, not +3.5, because most of the gain is sibling-topic false positives that better calibration also removes. Before building, confirm the caption request works from the extension; that was never tested. Known costs: cooking versus mukbang gets worse, and non-English transcripts on non-language topics are untested.

---

## Track: blacklist — Combining "Show me" and "Never show me" topics

Code and notes: `eval/experiments/blacklist/` (best.mjs, NOTES.md, verify/)

### Researcher's report (confidence: medium)

**Recommendation.** Use "best match wins, block list wins ties". With a = best Show-me score and b = best Never-show score: in whitelist mode show iff a >= tau and a - b > 0.25; the block list gets no threshold of its own. In blocklist-only mode hide iff b >= tau (same threshold). The slider raises tau in whitelist mode and lowers the block threshold in blocklist-only mode, so stricter always hides more; the margin never moves. This is today's rule minus the b >= tau condition, with the margin halved. It ties the shipping rule on persona metrics (2 decisions differ per tier). Do not build an absolute veto, separate block thresholds, ratio or sure-block zone.

**Mechanism.**

Inputs: per-topic scores from the existing scorer, unchanged, on one scale. a = max over Show-me topics, b = max over Never-show topics (-inf if none).

Constants: MARGIN = 0.25 score units (about 0.1 x default threshold tau0; rescale by that ratio if the scorer's scale changes). Slider gives strictness s (0 default, positive stricter, about -1..+1).

Thresholds: tau = tau0 + s; tauBlockOnly = tau0 - s.

Order of operations:
1. No Show-me topics (blocklist-only): hide iff b >= tauBlockOnly, reason blocked-topic; else show, reason not-blocked.
2. Otherwise, if a < tau: hide. Reason is blocked-topic if b >= tau and b >= a - MARGIN, else no-match.
3. Otherwise, if b >= a - MARGIN: hide, reason blocked-topic. Label: hidden: "<block topic>" b beats "<allow topic>" a.
4. Otherwise show, reason match, with the usual "matched <topic> via <anchor>" label.

MARGIN does not depend on s. There is no separate block threshold in whitelist mode; the implied floor is b >= tau - MARGIN.

Never embed "not X" and never subtract vectors: block topics are scored exactly like allow topics, with the same anchors and calibration, and only the two scalars are compared.

Optional close-call flag for paid evidence: a >= tau and |a - b - MARGIN| < 0.5. Re-apply the same rule with watch-tier scores on the watch page.

Code: eval/experiments/blacklist/best.mjs exports resolve, decide, thresholds, isCloseCall, grid, params.

**Parameters.** MARGIN = 0.25 score units (z-like baseline scale; equals about 0.1 x default threshold; plateau 0 to 0.15 x tau on three scorers; rescale by that ratio if the scorer's scale changes). tauBlockOnly offset = 0 at default slider (accuracy-optimal; lower only if a missed block is judged more than about 4x as costly as an over-hidden video). Slider: tau = tau0 + s in whitelist mode, tauBlockOnly = tau0 - s in blocklist-only mode, margin constant. CLOSE_CALL_BAND = 0.5 score units (optional, for escalation only). No separate block threshold in whitelist mode.

**Results.**

| variant | tier | mAP | macroF1 | cvMacroF1 | persona acc | wrongly shown | wrongly hidden |
|---|---|---|---|---|---|---|---|
| reference: baseline scorer + shipping rule, harness CV (default grid) | card | 87 | 76.9 | 73.8 | 96.5 | 6.1 | 22.7 |
| reference: baseline scorer + shipping rule, harness CV (default grid) | watch | 91.6 | 78.8 | 74.9 | 96.7 | 6.2 | 14 |
| recommended: a >= tau and a - b > 0.25, harness CV (only tau tuned) | card | 87 | 76.9 | 73.8 | 96.5 | 6.1 | 22.7 |
| recommended: a >= tau and a - b > 0.25, harness CV (only tau tuned) | watch | 91.6 | 78.8 | 74.9 | 96.7 | 6.2 | 14 |
| absolute veto (hide if b >= tau), harness CV (only tau tuned) | card | 87 | 76.9 | 73.8 | 96.4 | 6.1 | 23.8 |
| absolute veto (hide if b >= tau), harness CV (only tau tuned) | watch | 91.6 | 78.8 | 74.9 | 96.6 | 6.2 | 15.4 |
| no block list, harness CV (only tau tuned) | card | 87 | 76.9 | 73.8 | 95.5 | 13.1 | 24 |
| no block list, harness CV (only tau tuned) | watch | 91.6 | 78.8 | 74.9 | 95.8 | 13.4 | 17.4 |
| recommended, nothing tuned on personas (tau fixed at scorer's topic-level threshold 2.67) | card | 87 | 76.9 | 73.8 | 96.7 | 5.9 | 19.2 |
| recommended, nothing tuned on personas (tau fixed at scorer's topic-level threshold 2.80) | watch | 91.6 | 78.8 | 74.9 | 96.9 | 5.8 | 11.7 |
| shipping constants (b >= tau, margin 0.5), same fixed tau | card | 87 | 76.9 | 73.8 | 96.7 | 5.9 | 19.4 |
| shipping constants (b >= tau, margin 0.5), same fixed tau | watch | 91.6 | 78.8 | 74.9 | 96.9 | 5.8 | 11.9 |
| absolute veto, same fixed tau | card | 87 | 76.9 | 73.8 | 96.6 | 5.9 | 20.5 |
| absolute veto, same fixed tau | watch | 91.6 | 78.8 | 74.9 | 96.7 | 5.8 | 13.7 |
| robustness scorer (baseline + KB anchors) + recommended rule, fixed tau 3.28 | card | 88.2 | 77.6 | 76.4 | 96.6 | 5.3 | 19.3 |
| robustness scorer (baseline + KB anchors) + recommended rule, fixed tau 3.49 | watch | 92.4 | 81.4 | 80.6 | 97.2 | 4.9 | 13.6 |
| robustness scorer (baseline + KB anchors) + absolute veto, fixed tau 3.28 | card | 88.2 | 77.6 | 76.4 | 96.4 | 5.3 | 21.1 |
| robustness scorer (baseline + KB anchors) + absolute veto, fixed tau 3.49 | watch | 92.4 | 81.4 | 80.6 | 97.1 | 4.8 | 14.6 |

**Ablations.**

- Absolute veto (hide if b >= tau) instead of the difference rule → Worse everywhere. Among videos passing the allow threshold (pooled over 15 carve-out persona variants) it makes the same useful vetoes with roughly 3-7x the false ones: baseline card 29 useful / 14 false vs 29 / 2; watch 52 / 24 vs 52 / 6; KB scorer card 16 / 25 (net harmful) vs 16 / 8; raw cosine 40 / 29 vs 36 / 4. Carve-out wrongly-hidden rises 3.4-6.6 points at fixed tau in both tiers and both scorers. Paired over 180 persona-variant comparisons: recommended better 70, worse 9.
- Separate block threshold tau + db on top of the comparison (db from -1.5 to +1) → No value. db <= -0.5 gives exactly the pure-difference numbers; db >= +0.5 only loses useful vetoes on the baseline (card net 27 -> 22, watch 46 -> 38). The shipping condition b >= tau (db = 0) changes nothing on card and costs 4 useful vetoes on watch.
- Higher block threshold alone, no comparison (veto at tau + 1) → Safe but weak: baseline card 16 useful / 6 false, watch 40 / 8; KB scorer 12 / 0 and 14 / 0. Loses a quarter to a half of the useful vetoes of the difference rule.
- Margin 0, 0.5 or 1 instead of 0.25 → 0, 0.25 and 0.5 are within noise (net useful-minus-false, baseline card 22 / 27 / 23, watch 40 / 46 / 44; KB card 8 / 8 / 4, watch 14 / 12 / 12). Margin 1 is clearly worse with the KB scorer (card -4, watch 4) and on baseline cards (20). The plateau is 0 to 0.15 x tau across three scorers with different scales. The best margin does not move when tau moves by -0.8.
- Ratio rule (hide if b >= rho * a) → Identical to the difference rule at its best setting (rho 0.9: 29 / 2 card, 52 / 6 watch); paired 4 better / 4 worse. Needs a meaningful zero, so no reason to prefer it.
- Two-zone: add a 'sure block' zone b >= tau0 + dSure on top of the difference rule → dSure 1.5 or 2 added 0 useful and 0 false vetoes in every scorer and tier; dSure 1 added 0 useful and 4 false on the baseline (Investing 101, 5 Easy Dinners). No measurable benefit, but the dev set has no video labelled yes for both lists, so the case it targets is untested.
- Soft penalty (subtract lambda times block excess from the allow score) → Never better than the difference rule in cross-validation (carve-out accuracy 96.4 vs 96.3 card, 96.6 vs 96.6 watch) with two parameters instead of one.
- Tuning the rule's parameters freely per persona half (full grids) → Under-determined: one half picks margin 0.25, the other 0.75-1, and cross-validated accuracy stays within 0.1-0.2 points of the fixed-constant rule. Supports fixing the constant rather than tuning it.
- Blocklist-only threshold offset dOnly (hide iff b >= tau + dOnly) → Baseline card, 12 single-topic blocklists: dOnly 0 misses 25.4% of blocked videos and over-hides 0.8%; -0.5 gives 20.9% / 2.0%; -1 gives 16.1% / 3.6%. Accuracy-tuned CV picks -0.25 to +0.5, balanced-error tuning picks -0.25 to -2. Lowering by 0.5 hides about 4 innocent videos per extra blocked video caught, so the default stays at tau and the mirrored slider exposes the trade-off.
- Second scorer: baseline + knowledge-base terms and example titles as anchors (robustness check only) → cvMacroF1 73.8 -> 76.4 card, 74.9 -> 80.6 watch; mukbang AP 58.5 -> 84.3. Rule ranking unchanged. It inflates sibling-topic scores, which is where the absolute veto turned net harmful.

**Failure cases.**

- False veto still made (card and watch): "Meals So Easy A College Student Could Make It" [Joshua Weissman], recipes 4.01 vs food challenges 4.03.
- False veto still made (watch): "I Cook Dinner But My Budget Doubles Every Day" [Joshua Weissman], recipes 3.24 vs food challenges 4.08 (a challenge-format cooking video).
- False veto still made (watch): "Let's Talk About the Tech Sell-Off" [The Plain Bagel], investing 2.91 vs crypto trading 3.56.
- False veto with the KB scorer: "Learn React With This One Project" [Web Dev Simplified], coding 3.77 vs tech industry drama 3.85 (the block phrase matched a KB entry with many anchors).
- False vetoes of the absolute veto that the recommended rule avoids: "Investing 101" [Ben Felix] investing 5.09 vs crypto trading 3.91; "Index Fund Investing 101: The Complete Course" 6.91 vs 3.58; "5 Easy Dinners You Can Make Without a Recipe" [Allrecipes] recipes 5.20 vs food challenges 3.86; "The Biggest Myths in Personal Finance" 4.06 vs 3.36.
- Blocked video still shown, no rule on the two scores can catch it: "Scaling Slop" [The PrimeTime], scalable backend systems 4.86 vs tech commentary 0.85.
- Blocked video still shown: "No AI Slop Manifesto" [The PrimeTime], coding 3.05 vs tech industry drama 2.26 on card, 4.76 vs 2.26 on watch.
- Blocked video still shown on watch that an absolute veto would catch: "The wild world of tech in 2027..." [Fireship], coding 3.78 vs tech industry drama 3.25; also "Finally AI is making new Jobs" [The PrimeTime], 3.57 vs 3.11.
- Blocked video still shown: "beginners vs. pros doing the FIRE noodles challenge" [teabang], cooking 2.77 vs mukbang 1.12; "Eating Happy Meals in my car... until i'm Happy" [Matt Stonie] on watch, cooking 2.81 vs mukbang -1.77.
- Blocklist-only misses are scorer misses: "Why Xbox is Dying" [ColdFusion] scores -0.61 for tech news, "Scaling Slop" 0.85, "THE 'MONSTER MUNCHBOX' CHALLENGE..." [BeardMeatsFood] 1.34 for mukbang/cryptocurrency list; all more than 1 below the threshold.
- Blocklist-only over-hides at the default threshold: "Learn React With This ONE Project" [Tech With Tim] scores 2.87 for tech news (channel name leaks); "Rust Programming Full Course" scores 2.80 on the crypto/mukbang list.

**Risks.**

- The gain over the shipping rule is not measurable: harness CV numbers are identical and only 2 decisions per tier differ. The firm findings are the negative ones (no absolute veto, no separate block threshold, no ratio, no sure-block zone).
- No dev video is labelled yes for both an allow and a block topic of the same persona, so a video that is genuinely both with a much higher allow score (index funds vs Bitcoin comparison) is untested. The recommended rule shows it; an absolute veto would hide it.
- Evidence comes from three topic pairs, and the tech-news pair produces almost no vetoes under any rule, so it is mostly two pairs (investing/crypto, cooking/mukbang). Margins 0, 0.25 and 0.5 cannot be told apart.
- The rule compares scores of two different topics, so it depends on cross-topic calibration. A topic with many anchors (KB match) scores systematically higher than one without; any scorer change that shifts per-topic offsets should be re-checked with eval/experiments/blacklist/vetoes.mjs.
- The bottleneck is block-topic scoring, not the rule: after the rule, 19 of 20 (card) and 33 of 41 (watch) remaining wrongly-shown decisions have a block score more than 1 below the threshold (tech news, mukbang).
- The margin is in score units; if the final scorer is not z-like it must be rescaled to about 0.1 x its default threshold.
- The mirrored slider in blocklist-only mode and the default offset of 0 rest on a cost judgement (about 4 innocent videos hidden per extra blocked video caught when lowering by 0.5), not on user data.
- The 180 paired comparisons are not independent (same videos across phrasings, tiers and scorers); treat the win/loss counts as direction, not significance.
- Near-tie escalation is only partly supported: near-ties are wrong 30-63% of the time on watch and with the KB scorer versus 9-13% elsewhere, but on baseline cards there is no enrichment (11% vs 9%). Whether extra evidence fixes them was not tested here.

**Cost in the product.** Zero extra embeddings and zero extra requests. Block topics are scored with the same video vectors already computed for allow topics (one dot product per block anchor), then one max, one subtraction and two comparisons per video. No new precomputed assets. It removes one tuned parameter (the separate block threshold) from today's resolution code and changes one constant (margin 0.5 to 0.25). The optional close-call flag marks about 6-8% of videos that pass the allow threshold as candidates for paid evidence.

### Independent verification — verdict: **ship** (reproduced: true; overfitting risk: low)

**Violations / caveats.**

- No hard rule broken: scorers read videos only through fieldsFor, labels are used only for measuring and printing, no statistics from evaluation videos, no network, zero extra embeddings or requests (the rule is two scalar comparisons on scores already computed).
- Soft: MARGIN = 0.25 was picked in-sample (peak of their veto table pooled over the whole dev set) and reported on the same data. Impact is nil: 0.125 to 0.375 give identical persona metrics and veto counts within 1.
- Soft: the 'nothing tuned on personas' rows (96.7/5.9/19.2 card, 96.9/5.8/11.7 watch) fix tau at scorer.tau, which is fitted on all dev labels. With tau fitted on the other persona half's topics I get 96.7/6.2/20.6 card and 96.9/5.9/13.4 watch; the rule ranking is unchanged.
- Misleading comparator: their 'no block list' row also ignores the block list in blocklist-only personas (hence 13.1% wrongly shown). With blocklist-only handled normally, no-block-in-whitelist-mode scores 96.5/6.3/22.9 card and 96.7/6.9/17.5 watch in harness CV, so the whitelist-mode rule is worth at most about 0.1 point of all-persona accuracy (about 0.9 to 1.4 points on carve-out personas at fixed tau).
- Minor misstatement: '2 decisions differ per tier' versus the shipping rule holds for card at tau0; on watch at tau0 it is 8 decisions over 5 videos (3 extra correct hides, 1 extra correct show, 1 extra miss).
- The advice to rescale the margin to 0.1 x tau0 on another score scale is not supported: on raw cosine with my 10 extra topic pairs, that margin makes 10 false vetoes (unique videos) versus 1 at margin 0.
- The KB robustness scorer's gain (76.4 / 80.6 cvMacroF1) vanishes completely when the KB entries matching the evaluated topics are removed (back to exactly 73.8 / 74.9). It does not affect the recommended rule, but those numbers say nothing about topics without a KB entry.

**Robustness.** Every reported number I re-ran matched (best.mjs, baseline, veto counts, paired, tau-only, blocklist-only). Margin perturbed to 0.125, 0.1875, 0.3125, 0.375: identical persona metrics in both tiers; 0 and 0.5 within 0.2 points. Per phrasing: the rule never loses to the absolute veto; phrasing 0 is a tie, phrasings 1 and 2 give 4 to 12 points less wrongly-hidden. Per half: all evidence is half B (crypto, mukbang); half A produces almost no vetoes, so cross-validation across halves says nothing about the margin. I added 10 synthetic sibling/reversed carve-outs and 12 "allow one, block the other eleven" personas: difference rule 1 to 2 false vetoes (unique videos) versus 20 to 30 for the absolute veto; tied with shipping. Paired bootstrap over videos: better than veto (CI excludes 0, both tiers); not distinguishable from shipping or margin 0. Ranking holds on baseline, KB and raw-cosine scorers, and with KB entries removed.

**Simpler alternative.** Zero-constant version: whitelist mode show iff a >= tau and a > b (margin 0; block wins exact ties); blocklist-only hide iff b >= tau. Harness CV: card 96.5 / 6.2 / 22.7, watch 96.7 / 6.2 / 14.0 (recommended: 96.5 / 6.1 / 22.7 and 96.7 / 6.2 / 14.0). Fixed tau0, all personas: identical (96.7/5.9/19.2 card, 96.9/5.8/11.7 watch). Carve-out accuracy is 0.16 to 0.18 points lower (96.5 vs 96.7 card, 96.7 vs 96.9 watch; bootstrap interval touches 0); it loses 1 to 3 useful vetoes (unique videos) per tier on the baseline scale, and is equal or better on the KB and raw-cosine scorers. Leaving the shipping rule untouched (b >= tau and b >= a - 0.5) is also within noise: identical harness CV numbers, 1 to 2 more false-veto videos per tier.

**What the verifier would ship.** Ship as proposed: whitelist mode show iff a >= tau and a - b > 0.25; blocklist-only hide iff b >= tau; slider tau = tau0 + s, blocklist-only threshold tau0 - s, margin fixed. Expect no measurable change from today's rule; the real result is negative: do not build an absolute veto (7 to 12 wrongly hidden videos per tier here, 20 to 30 on sibling topics), a separate block threshold, a ratio or a sure-block zone. Keep 0.25 only while scores stay on the baseline's z-like scale (tau0 about 2.7); if the final scorer changes scale or per-topic offsets, use margin 0 instead of rescaling, and re-run the veto count. Treat the close-call flag as optional: errors are enriched on watch (30% vs 13%) but not on cards (11% vs 9%). Remaining misses are block-topic scoring failures (tech news, mukbang), not rule failures. The blocklist-only default offset 0 is accuracy-optimal within noise; the mirrored slider is a product choice, untested with users.

---

## Track: errors — What the baseline gets wrong and the cheapest fixes

Code and notes: `eval/experiments/errors/` (best.mjs, NOTES.md, verify/)

### Researcher's report (confidence: medium)

**Recommendation.** Keep the shipping scorer and add two things. (1) When the starter lexicon has no entry for the typed phrase, take related terms from the knowledge base topic whose name or alias matches it. (2) For close calls, fetch the channel feed and let the channel's typical score lift the video. Together: cvMacroF1 +6.7 on cards and +7.1 on watch pages, persona accuracy +0.4 and +0.9, improving in both persona halves. Caveats: the KB fallback alone is a wash on cards (188 to 184 errors; one topic, mukbang, carries it). Sibling-topic false matches, about 80% of wrongly shown, are not fixed; they need a parent field in the KB.

**Mechanism.**

Shipping scorer unchanged: texts, z-score against the reference corpus, contrast penalty 0.5, score = max(name, 0.6*bestTerm + 0.4*name), max over texts.

Fix 1, related terms for a phrase, first hit wins:
a) shipping lexicon lookup (exact name, else nearest name with cosine >= 0.85);
b) KB fallback: for every KB topic take the max cosine between the phrase and its name and aliases; if the best topic reaches 0.8, use its `terms` (12 strings) as term-kind anchors, calibrated exactly like lexicon terms. KB examples and aliases are not used;
c) otherwise name only.

Fix 2, channel prior, only when the channel's recent uploads are available and at least 5 remain after excluding the video itself:
- for each upload build the shipping texts from the feed: "title — channel" and "title. description[0..300]";
- upload score = max over those texts of the same topic model's score;
- typical = median of the upload scores (sorted ascending, index floor(n/2));
- final = max(own, 0.5*own + 0.5*typical). It can only raise a score.

Debug label: "matched <phrase> via <best term> (kb:<topic>), lifted by channel (typical x.x)".

Constants: lexicon 0.85 (shipping); KB match 0.8 (every dev match at or above it is the right topic, the one wrong match sits at 0.75, results flat from 0.6 to 0.8); channel weight 0.5 (untuned; 0.5 to 0.75 equivalent, 1.0 hurts on watch pages); minimum 5 uploads; median (75th percentile ranks better but shows more wrong videos).

The best global threshold moves from 2.67 to 3.07 (card+channel) and from 2.80 to 3.45 (watch+channel).

**Parameters.** LEXICON_MIN_SIM = 0.85 (shipping value, unchanged). KB_MIN_SIM = 0.8 (cosine between the phrase and a KB name or alias; flat from 0.6 to 0.8). CHANNEL_WEIGHT = 0.5 (untuned; 0.5 to 0.75 equivalent). CHANNEL_MIN_UPLOADS = 5. Channel statistic = median. Upload text = title plus description[0..300]. Shipping constants unchanged: contrastWeight 0.5, hintWeight 0.6, sigma floor 0.03, on-topic exclusion z >= 2. No change to resolve, grid or persona params.

**Results.**

| variant | tier | mAP | macroF1 | cvMacroF1 | persona acc | wrongly shown | wrongly hidden |
|---|---|---|---|---|---|---|---|
| baseline (shipping) | card | 87 | 76.9 | 73.8 | 96.5 | 6.1 | 22.7 |
| baseline (shipping) | watch | 91.6 | 78.8 | 74.9 | 96.7 | 6.2 | 14 |
| KB fallback only (best.mjs on tiers without channel uploads) | card | 88.3 | 78.1 | 77.8 | 96.5 | 5.7 | 22.6 |
| KB fallback only (best.mjs on tiers without channel uploads) | watch | 92.8 | 82.2 | 81.3 | 97.2 | 4.9 | 15.1 |
| channel prior only | card+channel | 89.4 | 78.2 | 76.4 | 96.6 | 6 | 20.2 |
| channel prior only | watch+channel | 92 | 79.6 | 77.5 | 96.8 | 6 | 14.5 |
| best.mjs: KB fallback + channel prior | card+channel | 90.6 | 80.6 | 80.5 | 96.9 | 5.4 | 19.3 |
| best.mjs: KB fallback + channel prior | watch+channel | 93.1 | 83.4 | 82 | 97.6 | 4.3 | 12.8 |
| negative: KB terms replace the lexicon for every topic | card | 85.9 | 75.2 | 75.1 | 95.8 | 6.4 | 27.5 |
| negative: KB terms replace the lexicon for every topic | watch | 90.1 | 79.2 | 79.5 | 96 | 6.7 | 18.9 |
| negative: KB terms+examples replace the lexicon, KB background | card | 88 | 77.2 | 76.9 | 96.3 | 5.5 | 24.6 |
| negative: KB terms+examples replace the lexicon, KB background | watch | 92.2 | 80 | 79.6 | 96.4 | 5.9 | 20.5 |
| negative: KB aliases as extra name anchors (with lexicon) | card | 85.7 | 74 | 70.7 | 96.3 | 6.7 | 23.6 |
| negative: one centroid profile vector per KB topic | card | 87.8 | 77.9 | 77.3 | 96.2 | 5.9 | 25.2 |
| negative: positive-side calibration from KB example titles | card | 87 | 75.2 | 74.3 | 94.3 | 7.1 | 32.7 |
| negative: contrast penalty removed | card | 86 | 75.8 | 74.8 | 96.1 | 7.1 | 24.8 |
| negative: channel name embedded as its own text | card | 81.6 | 70.3 | 67.3 | 95.7 | 8.1 | 26 |
| negative: raw-cosine nearest prototype over KB anchors, z-normalised per topic | card | 83 | 73.6 | 73 | 95.8 | 6.4 | 27.2 |
| oracle upper bound (not shippable): hand-written KB children as terms for the programming topic only | card | 89.4 |  | 74.7 | 96.6 |  | 19.2 |

**Ablations.**

- KB fallback alone, no channel prior → Card: cvMacroF1 73.8 to 77.8, mAP +1.3, but raw errors only 188 to 184 and persona accuracy unchanged (half A -0.2, half B +0.3). Watch: cvMacroF1 74.9 to 81.3, errors 192 to 156, persona +0.5. On the 16 phrasings it touches, AP rises on 6, falls on 4, is flat on 6 (mean +2.9, not significant). Wins: eating shows 48 to 81, mukbang 59 to 79, food challenges 68 to 80. Losses: software development 69 to 52, bitcoin 97 to 92.
- Channel prior alone on the shipping scorer → card+channel cvMacroF1 76.4, mAP 89.4, persona 96.6, wrongly hidden 20.2. watch+channel cvMacroF1 77.5, persona 96.8. It helps the phrasings the lexicon already covers (mean AP 91.5 to 94.4 with both fixes), which the KB fallback cannot touch.
- Channel uploads read by title only instead of title plus description → card+channel cvMacroF1 79.4 vs 80.5, persona 96.7 vs 96.9; watch+channel equal within noise (82.4 vs 82.0, 97.5 vs 97.6). Channels with opaque titles have opaque titles everywhere.
- Channel statistic 75th percentile instead of median → Ranks better (mAP 91.7 and 94.0, cvMacroF1 82.1 and 83.8) but persona accuracy drops to 96.6 and 96.8 and wrongly shown rises to 6.3 at both tiers. Median kept.
- Channel weight 0.25 / 0.5 / 0.75 / 1.0 → Persona accuracy on cards 96.6 / 96.9 / 97.1 / 97.1; on watch pages 97.4 / 97.6 / 97.6 / 97.1. 0.5 to 0.75 equivalent; 1.0 hurts on the watch page (wrongly hidden 16.8).
- KB match threshold 0.6 / 0.7 / 0.8 → Card cvMacroF1 77.8 at all three; watch 81.1 / 81.1 / 81.3. 0.8 chosen because the one wrong match (tech commentary to commentary channels) is at 0.75.
- KB fallback uses terms+examples, or only examples, or only the first 6 terms → Card cvMacroF1 76.2 / 76.9 / 78.3 vs 77.8 for terms; persona 96.8 / 96.0 / 96.4. No variant is better on both metrics.
- Lexicon and KB terms together for every topic → cvMacroF1 77.2 / 81.5, persona 96.5 / 96.8, wrongly hidden 24.9 / 18.0. No better than fallback-only.
- Top-2 mean of term anchors instead of the best term (shipping scorer) → cvMacroF1 73.4 / 74.0, persona 96.3 / 96.5. No gain.
- Watch page: cap how far the description text may lift the title score (+1, +2, +3), or average the two texts → All worse than max: cvMacroF1 78.1 to 79.5 vs 81.1, persona 96.2 to 96.9 vs 97.0.
- Rival margin against the nearest other KB topic (analysis only, not built) → The margin does not separate siblings from sub-topics: look-alike negatives have median margin 0.19, programming positives 0.38. Any threshold that removes Spanish from Mandarin removes every programming tutorial. Name, centroid and coverage similarities fail the same way (programming to React 0.35, learn Chinese to learn Spanish 0.46, cooking to mukbang 0.65).
- Oracle: hand-written KB children (Python, Rust, React and so on) as terms for programming → programming card AP 68 to 98, persona wrongly hidden 22.7 to 19.2. Shows what a parent/children field in kb.json would be worth; not shippable as written.

**Failure cases.**

- TAXONOMY, wrongly hidden (card 129, watch 93, video x phrasing): A1 phrasing not understood and no lexicon terms 55 (43%) card, 60 (65%) watch; A2 phrasing-specific despite lexicon terms 5, 6; B title has no topical words, watch page finds it 42 (33%) card; C missed at both tiers 27 (21%) card, 27 (29%) watch.
- Overlapping views of the wrongly hidden on cards: 94 (73%) under a phrasing with no lexicon terms; 37 (29%) in the genre topic tech-news; 26 (20%) name an entity the model cannot link; 13 (10%) phrasing narrower than the label. Nine phrasings hold 84 of 129: tech commentary 17, eating shows 15, tech industry drama 12, mukbang 9, tech news 8, index fund investing 7, software development 6, scalable backend systems 5, coding 5.
- TAXONOMY, wrongly shown (card 59, watch 99): sibling topic 46 (78%) card, 79 (80%) watch; unrelated topic sharing a format word 7, 10; lexical coincidence, misleading name or distractor 6, 10. Card sibling pairs: Chinese/Spanish 21, crypto/personal finance 11, cooking/mukbang 7. 69% sit within 0.5 of the threshold: calibration more than ranking (learn-chinese AP 99.9).
- Persona-level wrong decisions on cards (354): allow topic missed 194 (55%), blocklist-only block topic missed 82 (23%), allow topic false match 59 (17%). Wrongly shown 6.1% is almost entirely blocklist-only personas letting 33-58% of blocked videos through. Blacklist over-reach onto allowed videos: 2 cases.
- Still hidden by best.mjs: 'Why Xbox is Dying - ColdFusion' and 'Is it finally over? - TechLinked' for tech commentary (no KB match, all 18 positives hidden); 'Rust in 100 Seconds - Fireship' for every programming phrasing; 'How to Use a Talk Box - JustinGuitar' at 1.9 despite channel typical 4.7; 'This Comeback Should Have Been Impossible - JxmyHighroller' at 1.7 against threshold 3.1.
- Still shown by best.mjs: 'Learn Spanish in 10 Minutes - ALL the Basics You Need' for learn Mandarin (23 language-sibling cases on cards); 'Index Fund Investing 101: The Complete Course' for bitcoin via 'Bitcoin ETF'; 'Meals So Easy A College Student Could Make It' for eating shows via 'eat with me'.
- New with the KB fallback: 'Is it finally over? - TechLinked' shown for software development via 'tech stack'; 'The EASY Fix for 90% of Strumming Problems! - JustinGuitar' shown for it via 'debugging'; 'Spaghetti Cacio e Pepe - Chef in Rome shares easy Pasta Recipe' hidden for cooking because the global threshold rose.
- KB terms used for every topic match by accident: 'Lang Lang' pulls '15 hours of Spanish Listening Practice - Kendra's Language School' into piano; 'sustain pedal technique' pulls 'Clean or Dirty Pedal Platform?' into classical piano (+21 wrongly shown for piano).
- Labels I would question, none changed: Jatwf_XOncE tech-news borderline, I say yes (same Fireship format as two yes labels); fyTxwIa-1U0 system-design yes, I say borderline (Session vs JWT); IHqPcDaMtFg tech-news yes, borderline (TED policy essay); 3I-xv56cBUY tech-news yes, borderline (human-interest piece); rnJrc1QOFME tech-news no, borderline (AI and jobs opinion).
- Phrasing narrower than the labelling definition (13 card misses, not label errors): budgeting and IRA videos OdYxJBuglhs, pN8ofg8AwPk, 4Eh8QLcB1UQ, CuOzEX_Nck8, l9TMesiI7SE, 3u-mP3C26mg under 'index fund investing'; XRP and altcoin videos gTOZgaXH0n8, ztZ3-6Ssz8E, Qlsr1DlB05Q under 'bitcoin'.

**Risks.**

- The KB fallback gain rests on one topic (mukbang). On held-out topics with self-explanatory names expect it to be neutral on cards; where the KB's terms for a broad topic are generic vocabulary expect a small loss (software development -17 AP).
- The KB may be tuned to these development topics: aliases include 'eating show' and 'scalable system architecture', terms include 'Zach Choi', 'Matt Stonie', 'TechLinked'. Coverage of held-out phrasings is unknown.
- The lexicon covers 15 of 36 development phrasings; the fallback's scope elsewhere depends on how many phrasings the lexicon misses.
- The channel prior lifts sibling channels too (a Spanish-lessons channel has a typical learn-Mandarin score of 3.5) and cannot handle channels that mix topics (Fireship, The PrimeTime).
- The eval applies the channel prior to every video; the product should fetch the feed only for scores near the threshold. That gating was not simulated.
- Sibling-topic false matches (about 80% of wrongly shown) are untouched. The embedding cannot tell a sibling from a sub-topic, so competing-label schemes need a parent field in kb.json, which does not exist.
- About five in six corpus videos were collected for one of the twelve topics, so sibling confusion is over-represented and ordinary feed junk under-represented.
- The best global threshold moves (2.67 to 3.07 on cards, 2.80 to 3.45 on watch pages); the strictness default must move with it.
- best.mjs reads the shipping lexicon and reference corpus from a snapshot (shipping-snapshot.json) so it imports nothing from src/; re-run make-snapshot.mjs if those tables change.

**Cost in the product.** KB fallback: once per topic, one nearest-neighbour search over 8,549 precomputed name and alias vectors (about 3.3 MB as int8, shipped or computed in the background at install) plus 12 term vectors (precomputed or embedded once, inside the 40-anchor budget). Per card: no extra embedding, at most 12 extra dot products per text. Channel prior: one RSS request per channel (33 KB, cacheable for days) and up to 30 embeddings per channel once (15 uploads x 2 texts); afterwards free for every card of that channel. Fetch only for close calls.

### Independent verification — verdict: **ship-simplified** (reproduced: true; overfitting risk: medium)

**Violations / caveats.**

- No hard rule violation found: best.mjs never touches labels, sourceKind or split, reads videos only through fieldsFor, and computes no statistics from the evaluation videos (calibration uses the shipping reference corpus; the channel statistic uses the channel's other uploads, with the video itself excluded by fieldsFor). The snapshot of the lexicon and reference corpus is score-for-score identical to eval/lib/baseline.mjs.
- Soft: KB_MIN_SIM = 0.8 was justified by looking at the dev matches ('the one wrong match sits at 0.75'). That does not generalise: with the right KB topic removed, 'programming tutorials' matches 'Blender' (via 'Blender tutorials') at 0.80. Harmless in practice because results are flat from 0.6 to 0.9.
- Soft: median was preferred over the 75th percentile using persona accuracy on the same dev data that is reported.
- Untested constant: CHANNEL_MIN_UPLOADS = 5 cannot be evaluated on this corpus. 214 of 215 videos have at least 5 other uploads, and results are identical for 1, 3, 5, 8 and 12.
- Budget: the channel prior embeds up to 30 texts per channel (15 uploads x 2 texts), above 'a handful per card / a dozen per watch page' whenever it triggers; acceptable only because it is cached per channel. Title-only uploads halve it but cost about 0.2 points of persona accuracy on cards (consistent in a paired bootstrap).
- Reporting: the headline cvMacroF1 gains (+6.7 card, +7.1 watch) benefit from the single official topic split. Averaged over 30 random balanced topic splits the gains are +4.4 (74.6 to 79.0) and +6.0 (76.0 to 82.0).
- Reporting: 'improving in both persona halves' is true pooled, but not per phrasing index. For phrasing index 2 both fixes together lower persona accuracy (card 96.1 to 95.3, watch 96.1 to 95.7) and half A drops to 94.5 on cards.
- Disclosed by them and confirmed: the close-call gating the product needs was not simulated, and the 'card' comparison is card+channel (one extra request) against plain card.

**Robustness.** Reproduced exactly, score for score. Constants are stable: KB threshold 0.6 to 0.9, channel weight 0.375 to 0.75 and quantile 0.375 to 0.625 stay within about 1 point of cvMacroF1 and 0.2 of persona accuracy. Fetching the channel only when the score is within 1.5 below the threshold keeps the whole gain. The channel prior is positive with every topic left out and at all three phrasing indexes on cards, but is noise on watch pages. The KB fallback is a wash on cards (gain vanishes without mukbang; errors 188 to 184) and real on watch pages (192 to 156; still +2.7 cv without mukbang). Phrasing index 2 gets worse with both fixes. Removing the matched KB topics returns to baseline with no harm; removing only aliases that literally copy the phrasing (11 of 16 matches) erases the card gain and costs 0.4 persona accuracy. KB terms naming dev channels do not drive the result.

**Simpler alternative.** Same scorer with one step removed and one made explicit. Topic anchors: phrase as name anchor; terms from the lexicon (exact name, else nearest name at cosine >= 0.85), else from the KB topic with max cosine over name and aliases >= 0.8 (its `terms`, 12 strings), else none. Score per text unchanged (z-score vs reference corpus, contrast 0.5, max(name, 0.6*bestTerm + 0.4*name), max over texts). Watch page: stop there, no channel request (KB-only watch: cvMacroF1 81.3, persona 97.2, versus 82.0 and 97.6 with the channel prior; the prior alone on watch is +0.1 persona and is slightly negative at each phrasing index on top of the KB). Feed card: only if tau - 1.5 <= own < tau, fetch the channel feed once (cache for days), score each other upload as max over "title — channel" and "title. description[0..300]", take the median, final = max(own, 0.5*own + 0.5*median); require at least 5 other uploads (unvalidated guard). Measured gated: card cvMacroF1 80.5, persona 96.9, wrongly shown 4.8, wrongly hidden 18.4, the same as ungated. Smallest defensible option if the KB is not trusted: channel prior on cards alone (cvMacroF1 76.4, mAP +2.4, persona 96.6, wrongly hidden 22.7 to 20.2), which is the only part that is positive for every left-out topic and every phrasing index. Title-only uploads (15 embeddings instead of 30) are a cheaper fallback at about -1 cvMacroF1 and -0.2 persona on cards. Verification scripts: eval/experiments/errors/verify/ (lib.mjs, 01-reproduce.mjs, 02-kb-audit.mjs, 03-stress.mjs, 04-inspect.mjs, 05-simplify.mjs, 06-guard.mjs, 07-phrasing2.mjs; outputs in out/).

**What the verifier would ship.** Ship a simplified version. (1) KB fallback as written: lexicon first, else the KB topic whose name or alias has cosine >= 0.8 to the phrase, its 12 terms used as term anchors. (2) Channel prior on feed cards only, fetched when the card's own score is within 1.5 below the threshold: final = max(own, 0.5*own + 0.5*median of the channel's other uploads), uploads read as title plus description[0..300], minimum 5 uploads. Leave the channel prior off the watch page, where it is within noise. Expect roughly +4 cvMacroF1 and +0.4 persona accuracy on cards, +5 and +0.5 on watch pages, and less for topics the KB does not name almost literally. Move the default threshold with it (about 3.0 card, 3.3 watch). Known cost: single generic KB terms create new false matches ("Is it finally over? - TechLinked" for software development via "tech stack"); a name-score floor did not fix this.

---

## Track: adaptive — Whether the classifier can adapt from the unlabeled videos it sees

Code and notes: `eval/experiments/adaptive/` (best.mjs, NOTES.md, verify/)

### Researcher's report (confidence: medium)

**Recommendation.** Ship one adaptive step only: online neighbour smoothing (pull a card's score toward the mean score of the most similar cards already seen). Split-half it gives +1.8 card / +2.5 watch cvMacroF1, the same at an unchanged threshold, and was never worse than -0.3 in any stress feed; cold start equals today's behaviour. Do NOT ship online calibration: its +3.6/+4.6 is an artefact of all topics being equally common in the benchmark, and a topic that fills 40% of the feed loses half its recall (75 to 41). Do not ship prototype refinement yet: mAP +1.2 but the score scale moves and sibling topics bleed (46 new false positives vs 27 recovered). Expect a smaller real-world gain; re-measure on the combined scorer.

**Mechanism.**

Neighbour smoothing, applied after the base topic score (any base scorer; whitelist and blacklist topics alike).

Memory: the most recent distinct feed cards the extension scored, shown or hidden (suggested cap 500; tested up to 214). Per card store the embedding of "title — channel" (already computed) and its un-smoothed card-tier base score per active topic (recompute from stored vectors when topics change).

For a video v and topic t:
1. s = base score of v for t (card or watch tier, as today).
2. q = embedding of v's card text "title — channel".
3. N = the k=5 remembered cards with highest cosine(q, card), keeping only cosine >= 0.5 and excluding v itself (same videoId).
4. If N is empty: return s.
5. m = mean over N of each neighbour's stored un-smoothed base score for t.
6. return s + alpha * (|N|/k) * (m - s), with alpha = 0.5.

Constants: k=5 (3 and 10 also beat baseline); minSim=0.5 (only 1.2% of random card pairs reach it; median 0.09); alpha=0.5 (own evidence never counts less than half). The |N|/k factor fades the effect in gradually.

Rules that keep it safe: neighbours contribute un-smoothed scores only (no recursion, no drift loop); anchors and calibration statistics never change; the output is a convex combination on the same scale, so the global threshold keeps its meaning; nothing depends on how common a topic is in the feed.

Debug label: "system design 2.86 (own 2.50; 2 similar earlier videos average 4.32, e.g. 'How Netflix Scales to Millions of Users')".

Code: eval/experiments/adaptive/best.mjs, withNeighbourSmoothing(makeBase, { observed, k, minSim, alpha }).

**Parameters.** k=5 neighbours; minSim=0.5 cosine on "title — channel" embeddings; alpha=0.5; memory = most recent distinct cards seen (suggested cap 500, untested beyond 214), storing the vector and un-smoothed card-tier score per topic. No resolve/grid change (harness default). Defaults were fixed a priori; sensitivity (natural feed, delta cvMacroF1 card/watch): k3 +2.4/+3.0, k10 +1.3/+1.4, minSim 0.4 +2.4/+3.6, minSim 0.6 +0.5/+0.7, alpha 0.3 +1.1/+1.5, alpha 0.7 +2.0/+3.9. Rejected mechanisms' constants (for the record): prototype refinement k=5, confidence z>=3.7, at least 2 matches, weight 0.5; online calibration pool weight 1:1 per title.

**Results.**

| variant | tier | mAP | macroF1 | cvMacroF1 | persona acc | wrongly shown | wrongly hidden |
|---|---|---|---|---|---|---|---|
| baseline (static), full dev via report() | card | 87 | 76.9 | 73.8 | 96.5 | 6.1 | 22.7 |
| baseline (static), full dev via report() | watch | 91.6 | 78.8 | 74.9 | 96.7 | 6.2 | 14 |
| online neighbour smoothing, transductive (memory = same 215 videos minus the scored one), report() | card | 88.2 | 79.4 | 77.1 | 97 | 5.8 | 19.5 |
| online neighbour smoothing, transductive (memory = same 215 videos minus the scored one), report() | watch | 92.4 | 82.4 | 80.9 | 97 | 7.1 | 14.1 |
| baseline (static), split-half mean of 20 folds (~107 test videos) | card | 87.7 | 76.7 | 73.4 | 96.5 | 6.3 | 22.4 |
| baseline (static), split-half mean of 20 folds (~107 test videos) | watch | 91.8 | 78.9 | 75.2 | 96.7 | 6.5 | 14.3 |
| online neighbour smoothing, split-half, natural feed (RECOMMENDED) | card | 88.5 | 78.4 | 75.2 | 96.7 | 6.1 | 20.1 |
| online neighbour smoothing, split-half, natural feed (RECOMMENDED) | watch | 92.5 | 81.1 | 77.6 | 97.1 | 6.2 | 13.6 |
| online neighbour smoothing, split-half, uneven feed (topics at 0/33/100% of natural rate) | card | 88 | 77.5 | 74.7 | 96.6 | 6.2 | 21.4 |
| online neighbour smoothing, split-half, uneven feed (topics at 0/33/100% of natural rate) | watch | 92.1 | 79.8 | 75.5 | 96.8 | 6.5 | 14 |
| online neighbour smoothing, split-half, topic absent from feed | card | 88.4 | 78.1 | 75.2 |  |  |  |
| online neighbour smoothing, split-half, topic absent from feed | watch | 92.5 | 81.1 | 77.6 |  |  |  |
| online feed statistics (mean+std from feed), split-half, natural feed | card | 87.7 | 80 | 77 | 96.7 | 5.6 | 17.6 |
| online feed statistics (mean+std from feed), split-half, natural feed | watch | 91.8 | 83.2 | 79.7 | 97.3 | 5 | 11 |
| online feed statistics, split-half, uneven feed | card | 87.7 | 74.5 | 70.3 | 95.4 | 7.2 | 19.4 |
| online feed statistics, split-half, uneven feed | watch | 91.8 | 76.2 | 72.2 | 95.4 | 7.8 | 15.8 |
| online pool calibration (reference + feed), split-half, natural feed | card | 87.7 | 79.5 | 76 | 96.9 | 5.5 | 18.1 |
| online pool calibration (reference + feed), split-half, natural feed | watch | 91.9 | 82.7 | 79 | 97.4 | 5.4 | 10.7 |
| online pool calibration, split-half, uneven feed | card | 87.7 | 77.1 | 73.9 | 96.3 | 6.6 | 20.7 |
| online pool calibration, split-half, uneven feed | watch | 91.9 | 79.6 | 75.3 | 96.6 | 6.7 | 14.7 |
| online prototype refinement (5 confident matches as anchors), split-half, natural feed | card | 88.9 | 78.3 | 76.2 | 96.8 | 6.4 | 18.7 |
| online prototype refinement (5 confident matches as anchors), split-half, natural feed | watch | 92.5 | 79.8 | 77.8 | 97.1 | 6.7 | 14.2 |
| online prototype refinement, split-half, uneven feed | card | 88.3 | 76.9 | 74.3 | 96.7 | 6.3 | 21.2 |
| online prototype refinement, split-half, uneven feed | watch | 92.1 | 78.9 | 76.2 | 96.9 | 6.6 | 15 |
| online prototype refinement (recent-5) + neighbour smoothing, split-half, natural feed | card | 89.4 | 79.7 | 77.4 | 97 | 6.1 | 17.5 |
| online prototype refinement (recent-5) + neighbour smoothing, split-half, natural feed | watch | 93 | 81.6 | 79 | 97.3 | 6.3 | 12.1 |
| online channel memory (alpha 1, kappa 2), split-half, natural feed | card | 88.8 | 76.6 | 73.5 |  |  |  |
| online channel memory (alpha 1, kappa 2), split-half, natural feed | watch | 92.1 | 78.4 | 74.7 |  |  |  |

**Ablations.**

- Online calibration decomposed: std only from feed vs mean only from feed (natural feed) → std only +3.2 card / +3.8 watch cvMacroF1; mean only +0.4 / +2.1. The gain is the std, i.e. the on-topic tail.
- Online calibration with the on-topic tail removed (sigma-clipping at z>=2, or lower-half median/left-RMS statistics) → Gain disappears: clipped pool -1.8 / -1.5; left stats +0.1 / +1.2 natural, -1.6 / -0.8 uneven, -4.1 / -3.8 on an off-topic-only feed. Confirms the gain comes from topic prevalence (positives land at z = sqrt((1-p)/p)).
- Online feed statistics on feeds where topics are not equally common (half the topics absent; uneven 0/33/100%) → -2.4 card / -3.5 watch and -3.1 / -2.9 cvMacroF1; persona accuracy -1.1 / -1.3.
- One topic is 40% of the feed (filter-bubble case), that topic's recall at the global threshold → Baseline 75.2 card / 82.4 watch. Online feed stats 41.4 / 37.5. Pool 67.1 / 72.2. Neighbour smoothing 76.1 / 83.1 (F1 +0.4 / +0.8). Prototype refinement 79.4 / 84.5 with lower precision.
- Static control: calibrate on 510 knowledge-base example titles instead of the 123 reference titles (not adaptive) → -0.9 card / -1.3 watch. A bigger static background does not reproduce the online gain.
- Cold start: number of remembered videos 5 / 10 / 20 / 40 / 70 / 107 (natural feed, delta cvMacroF1 card) → Neighbour smoothing +0.1 / +0.1 / +0.4 / +0.9 / +1.3 / +1.8 (watch +0.1 / +0.7 / +0.7 / +1.2 / +2.4 / +2.4), never negative. Prototype refinement about 0 until 40, then +0.7 / +1.0 / +2.7. Feed statistics -11.6 at 5 and -3.8 at 10 videos.
- Feed with nothing on the topic (topicAbsent) and feed of only unlabeled videos (offTopicOnly) → Neighbour smoothing +1.8 / +2.5 (it mostly learns what is not the topic) and -0.3 / +0.1 (0.0 at fixed threshold). Prototype refinement -0.1 / -0.2 and exactly 0. Feed statistics +1.5 / +3.6 and +0.3 / +0.9.
- Fixed threshold (baseline's best threshold, slider not moved), natural feed, delta macro-F1 → Neighbour smoothing +1.5 card / +1.7 watch, better in 100% of folds, precision 88.7 to 91.7 with recall unchanged. Prototype refinement +0.3 / -1.3 (precision 88.7 to 84.5, recall 75.0 to 79.3). Pool calibration -2.7 / -1.0.
- Prototype refinement guards: confidence 3.0 instead of 3.7; minimum matches 1 instead of 2 (topic absent from feed) → Drift: -2.3 / -1.4 and -0.7 / -0.5. With conf 3.7 and min 2: -0.1 / -0.2. Weight 0.3-0.7, k 3-10, top-5 vs most-recent-5 all within about 1 point.
- Prototype refinement as a Rocchio centroid (name + centroid of matches) instead of individual anchors → +1.5 / +1.5 (max with base) and +1.6 / +2.3 (average), weaker than individual anchors (+2.8 / +2.6).
- Prototype refinement per topic after re-tuning the threshold → Strong topics improve (system design F1 81.9 to 91.3 card); weak topics fall further behind (tech news 41.4 to 28.2, mukbang 47.5 to 40.6 on watch) because they rarely produce confident matches.
- Neighbour smoothing restricted to neighbours from other channels / from the same channel only → Other channels only keeps +1.4 / +2.0; same channel only -0.1 / +0.4. It is not a channel-memory effect. Explicit channel memory: +0.1 / -0.5.
- Neighbour smoothing on a weaker base scorer (topic name only, no lexicon terms) → +1.2 card / +2.4 watch: the gain does not depend on the particular base.
- Neighbour smoothing constants one at a time (natural feed) → k 3: +2.4 / +3.0; k 10: +1.3 / +1.4; cosine 0.4: +2.4 / +3.6; cosine 0.6: +0.5 / +0.7; alpha 0.3: +1.1 / +1.5; alpha 0.7: +2.0 / +3.9. Every setting >= baseline in natural, uneven and topic-absent feeds.
- Persona halves (split-half, natural feed), neighbour smoothing vs baseline accuracy → Card: half A 96.6 vs 96.5, half B 96.8 vs 96.5. Watch: A 97.1 vs 96.5, B 97.0 vs 96.9. Small but positive in both halves and both tiers.

**Failure cases.**

- Neighbour smoothing, new false positive for 'Chinese language learning': "Learn Spanish in 4 Hours | All the Basics You Need" (Fluent with Isabella) 2.58 -> 2.73; its five neighbours are other Spanish lessons that all score about 2.9 for Chinese learning. Smoothing reinforces a systematic bias of the base scorer.
- Neighbour smoothing, new false negative for 'NBA' (watch): "5 Game-Changing Shooting Drills for Perfect Footwork | Basketball Shooting Drills" (BreakthroughBBall) 2.93 -> 2.74, pulled down by a single neighbour "Dave Rice: Continuous Shooting Drill" that the base scorer misses (0.98).
- Neighbour smoothing, new false negative for 'tech industry drama' (watch): "Life Lessons From Big Tech Workers Who Got Laid Off" (Business Insider) 3.06 -> 2.73.
- Neighbour smoothing does not help the weak topics: tech news F1 42.8 -> 42.1 and mukbang 42.1 -> 41.6 (card, fixed threshold); e.g. "YUMMY Foods Mukbang | Extra Huge Lobster, King Crab, Imitation Crab, Onion Boil & Buldak Mukbang" (Sorah Mukbang) 2.85 -> 2.76 for 'food challenges'.
- Prototype refinement drift for 'Chinese language learning': "Learn Spanish in 35 minutes: The 100+ everyday Spanish sentences you need to know!" (Butterfly Spanish) 2.63 -> 4.00 because "Efficient training of Spoken Spanish listening" (Kendra's Language School) had been accepted as a confident Chinese-learning match.
- Prototype refinement drift for 'system design': "No AI Slop Manifesto" (The PrimeTime) 0.99 -> 3.30 via the earlier match "Scaling Slop" from the same channel.
- Prototype refinement drift for 'food challenges': "I Cook Dinner But My Budget Doubles Every Day" (Joshua Weissman) 2.66 -> 4.58 via another Joshua Weissman cooking video. Overall at the baseline threshold: 46 new false positives vs 27 recovered false negatives.
- Online feed statistics with system design at 40% of the feed: "Partitioning vs Sharding vs Replication – Explained in 5 Minutes for Interviews" (CodeView) goes from 3.70 (threshold 2.35) to 1.35 (threshold 1.53) and is hidden.
- Online feed statistics with cooking at 40% of the feed: "Easy Sourdough Starter Guide: Just Flour & Water!" (Natashas Kitchen) 2.81 -> 1.21, hidden.

**Risks.**

- Benchmark density: the dev set is 12 tight clusters, so 58% of test videos find a neighbour in a memory of 107. Of the 33 videos with no dev label, 55% have no neighbour among the other 214. A real, more varied feed will likely show a smaller gain (it decays to no change, not to harm).
- Overlap with other tracks: most removed false positives are sibling-topic or title-format confusions ('lesson', 'for beginners') that competing labels or video-side normalisation may fix statically. Gains will not simply add; re-measure with withNeighbourSmoothing(combinedScorer).
- The gain (+1.8 / +2.5 cvMacroF1 split-half) is only just above the stated 1.5-point noise floor; it is credible because it repeats across both tiers, every stress feed, both persona halves and at a fixed threshold, but standard errors come from re-splitting the same 215 videos and are optimistic.
- Persona-level effect is small: +0.2 to +0.5 accuracy points. On the transductive watch run wrongly shown rose from 6.2 to 7.1 while accuracy rose 0.3.
- Decisions are no longer a pure function of the video: a card can flip as the memory fills. Cache the decision per video and show the neighbour evidence in the debug label.
- Memory beyond 214 cards and memories dominated by one near-duplicate series are untested.
- Smoothing reduces noise, never bias: a whole sibling cluster sitting just under the threshold can be dragged over it.
- The sensitivity table hints that cosine 0.4 or alpha 0.7 are slightly better; adopting them without the holdout exam would be tuning on dev.
- Scenario feeds (topic absent, uneven, dominant topic) were built using labels to shape the feed; scorers never read labels, but the scenarios are simulations of real feeds, not real feeds.
- The memory is a local record of what the user saw and must stay on the device.

**Cost in the product.** No network request and no extra embedding. Per card: one pass of dot products over the memory (500 x 384 multiply-adds, well under a millisecond) plus 5 score lookups per topic. Storage: about 0.8 MB for 500 float32 vectors (or an index into the existing embedding cache) plus one number per card per topic. Adding or editing a topic means re-scoring the remembered vectors once (dot products only). Decisions become dependent on what was seen earlier, so cache the decision per video for the session.

### Independent verification — verdict: **needs-work** (reproduced: true; overfitting risk: high)

**Violations / caveats.**

- No hard rule broken: scorers never read labels, sourceKind or split (labels appear only in metrics and in the disclosed feed-scenario builders); videos are read through fieldsFor; every adaptive variant is named 'online'; no extra embeddings (budget respected). My scripts added nothing to the shared embedding cache (audited).
- Soft: minSim=0.5 is justified by a dev-set statistic ('only 1.2% of card pairs reach it'). That statistic hides that the gate is computed on 'title — channel': 45% of same-channel pairs pass 0.5 versus 0.5% of other-channel pairs, so the gate often means 'same channel', not 'about the same thing'. The dev set has 146 channels for 215 videos, so this never showed.
- Overstated claim: 'every setting tried was >= baseline'. True only inside the range tried (0.4-0.6). minSim 0.3 gives -0.9 (split-half) / -1.1 (stream) macro-F1 on cards at an unmoved threshold.
- Overstated claim: 'convex combination on the same scale, so the threshold keeps its meaning'. On watch pages the neighbours contribute card-tier scores, which are systematically lower than watch-tier scores. With same-tier neighbour scores the watch gain halves (+1.3 instead of +3.0 cvMacroF1 on my folds).
- Overstated claim: 'in a more varied feed it decays to no change, not to harm'. With a denser, subscription-like memory it lowers watch-page recall (82.4 to 77.3) and raises wrongly hidden (14.0 to 17.6).
- The suggested 500-card cap was untested by the researcher (they said so). My test shows the cap matters: beyond about 500 cards the gain erodes at the default constants.

**Robustness.** Holds on dev: my own 40 folds give +2.2 card / +3.0 watch cvMacroF1; a prequential stream +1.9 / +3.8; F1 at an unmoved threshold +1.2 / +1.8; both persona halves +0.2; no single topic carries it. Fragile elsewhere. minSim 0.6 keeps only +0.5 / +0.9; 0.3 is negative at fixed threshold. Phrasing index 1 shows no watch gain. Half the watch gain comes from mixing lower card-tier neighbour scores into watch scores. Decisive: the 0.5 gate on "title — channel" is passed by 45% of same-channel pairs versus 0.5% of others. With a realistic 2,238-card memory (dev plus 2,024 real uploads of the same channels) 65% of chosen neighbours are same-channel and the gain becomes -0.7 card / +0.5 watch cvMacroF1, 0.0 / -0.3 F1 at fixed threshold, watch recall 82.4 to 77.3, wrongly hidden 14.0 to 17.6.

**Simpler alternative.** None found that is both simpler and within noise across memory regimes. Tried on my folds (split-half delta cvMacroF1 card / watch; recommended = +2.2 / +3.0): nearest neighbour only (k=1) +1.6 / +2.1 but noisier and weaker at fixed threshold; dropping the |N|/k fade +3.0 / +3.4 on dev but negative at fixed threshold with a large memory (-0.4 / -0.9); down-only +1.7 / +2.6 on dev but -1.2 / -1.0 with a large memory; similarity-weighted mean identical to plain mean (+2.1 / +2.8), so no reason to add it. A fully static version (neighbours taken from the 12,438 knowledge-base example titles, no online state) does not work: card -0.5 cvMacroF1 and 0.0 F1 at fixed threshold, watch +2.4 / +0.7; removing the 15 KB entries that match evaluated topics makes it -0.9 / +1.4. The one change that improves robustness is not a simplification but a different constant and scope: minSim 0.6, cards only. Scripts: eval/experiments/adaptive/verify/ (common.mjs, v1-repro, v2-stress, v4-memory, v5-memsize, v6-personas-topics, v7-decisions).

**What the verifier would ship.** Do not build neighbour smoothing as specified into this release. It reproduces exactly and breaks no rule, and the rejections of online calibration and prototype refinement are sound (I re-ran exp1 and exp2). But the user-level gain is +0.2 persona accuracy, the constants only suit the dev set's neighbour density, and a subscription-like memory erases the card gain and hides more on-topic watch pages. If revisited once the static scorer is settled: apply it to feed cards only (never lower a watch-page score with card-only neighbour scores), use k=5, alpha=0.5, minSim=0.6 (the only setting that never went negative from 100 to 2,238 remembered cards: +0.2 to +1.6 card F1 at an unmoved threshold), cap memory at 500, and re-measure on the combined scorer and the holdout. Expect about +1 point, possibly zero.
