# Track "topics": how to represent a typed topic with the knowledge base

Run `node eval/experiments/topics/best.mjs` for the recommended scorer, `node eval/experiments/topics/final.mjs --kb`
for every table below.

## Recommendation

1. **Resolve** the typed phrase to at most one knowledge-base entry.
   - exact: the phrase equals a name or alias (case-insensitive, plural-folded: "eating shows" = "eating show");
   - else nearest: the entry with the highest `phrase · signature`, accepted if ≥ **0.58**, where
     `signature = ½·centroid(name, aliases) + ½·centroid(name, aliases, terms, examples)` (one shipped vector per entry);
   - else nothing: the topic is its name alone.
2. **Anchors**: the phrase (name anchor) plus the entry's first **12 terms**, each embedded *in the context of the
   phrase* as `"<phrase>: <term>"` (13 embeddings per topic, once).
3. **Score**: the baseline's calibration untouched; `topic = max(name, 0.7·bestTerm + 0.3·name)`.

Do not use aliases or example titles as anchors, do not average anchors into a prototype, do not take several entries.

## Results on dev (215 videos, 12 topics × 3 phrasings)

| variant | tier | mAP | macroF1 | cvMacroF1 | persona acc | wrongly shown | wrongly hidden |
| --- | --- | --- | --- | --- | --- | --- | --- |
| baseline (42-entry lexicon) | card | 87.0 | 76.9 | 73.8 | 96.5 | 6.1 | 22.7 |
| name only (no lexicon, no KB) | card | 85.2 | 74.2 | 73.4 | 95.7 | 7.0 | 23.9 |
| KB dropped into the baseline rule (plain terms, w 0.6) | card | 86.1 | 75.8 | 74.8 | 95.9 | 6.3 | 25.9 |
| **recommended** | card | **87.6** | **77.4** | **77.2** | 96.1 | 5.9 | 22.1 |
| baseline | watch | 91.6 | 78.8 | 74.9 | 96.7 | 6.2 | 14.0 |
| name only | watch | 89.8 | 77.4 | 75.5 | 96.5 | 6.0 | 18.8 |
| KB dropped into the baseline rule | watch | 90.2 | 79.8 | 79.7 | 96.0 | 6.6 | 18.6 |
| **recommended** | watch | **91.6** | **80.0** | **79.5** | 96.4 | 5.9 | 16.1 |

Honest reading: against *name only* the knowledge base is worth +2.4 / +1.8 mAP and about +4 cvMacroF1. Against the
*shipping lexicon* it is a tie on ranking and on persona accuracy (differences of 0.3 to 0.6 points are inside the noise:
the term-count sweep moves persona accuracy by ±0.4 with no trend) and +3.4 / +4.6 on cvMacroF1. The lexicon is flattered
on dev: its terms for personal finance, programming, piano, cooking and system design paraphrase the labelling
definitions of exactly those dev topics. The knowledge base reaches the same level for 1,530 topics instead of 42.
The largest single-topic effect is mukbang (not in the lexicon): AP 59 / 48 / 68 → 76 / 83 / 84.

### Per phrasing index (the point of this track)

| variant | tier | mAP p0 / p1 / p2 | F1 at the global threshold p0 / p1 / p2 | cvMacroF1 p0 / p1 / p2 |
| --- | --- | --- | --- | --- |
| baseline | card | 89.5 / 86.3 / 85.1 | 82.1 / 75.3 / 73.3 | 82.8 / 70.9 / 68.6 |
| recommended | card | 90.1 / 87.3 / 85.3 | 84.1 / 75.2 / 73.0 | 84.1 / 75.2 / 69.6 |
| baseline | watch | 93.9 / 92.8 / 88.2 | 83.8 / 76.7 / 75.8 | 82.5 / 69.7 / 75.4 |
| recommended | watch | 94.7 / 91.7 / 88.5 | 85.7 / 79.8 / 74.6 | 84.4 / 79.5 / 71.8 |

The third phrasing stays the weak one (it is the most indirect wording: "tech commentary", "index fund investing",
"scalable backend systems"). A hand-made "oracle" that assigns all three phrasings of a topic to the entry a human would
pick reaches mAP 90.5 card / 94.5 watch with p2 at 91.3 / 95.0, so about 3 mAP of headroom is in *matching*, and nearly
all of it sits in three phrases ("tech industry drama" and "tech commentary" → tech news, "index fund investing" →
personal finance). No automatic matcher I tried recovers it without being fitted to those three phrases.

### Unknown topics (the entry a phrase resolves to is removed, then the phrase is resolved again)

| regime | tier | mAP | cvMacroF1 | persona acc |
| --- | --- | --- | --- | --- |
| all topics known | card / watch | 87.6 / 91.6 | 77.2 / 79.5 | 96.1 / 96.4 |
| half of the topics unknown (both halves, averaged) | card / watch | 87.1 / 91.2 | 76.3 / 79.7 | 96.0 / 96.2 |
| every topic unknown | card / watch | 86.7 / 90.8 | 77.5 / 79.9 | 95.8 / 96.2 |
| every topic unknown, cut-off 0.66 | card / watch | 85.8 / 89.9 | 71.6 / 76.7 | 95.5 / 96.2 |
| every topic unknown, exact match only (= name only) | card / watch | 85.2 / 89.8 | 73.4 / 75.5 | 95.7 / 96.5 |

The drop from known to unknown is 0.9 / 0.8 mAP; a single threshold still works for a mix of known and unknown topics.
With the entry removed, 32 of 36 phrases inherit a neighbour ("learn Mandarin" → learn Cantonese, "system design" →
UI UX design, "tech news" → tech reviews), and on dev that is still better than the name alone. Dev however contains
almost no videos from such neighbour topics, which is why the second benchmark exists.

## A second, label-free benchmark built from the knowledge base (`kbbench.mjs`)

306 topics. Typed phrase = one alias of an entry; positives = that entry's held-out example titles; negatives = held-out
titles of its 30 nearest entries (siblings, parents, sub-topics) plus about 150 unrelated entries. Three regimes:
*exact* (entry intact), *known* (the typed alias hidden from the entry, so only the nearest step can find it), *unknown*
(entry removed). The titles are synthetic and were written together with the terms, so it overstates the value of terms;
sub-topic titles count as negatives, so it overstates the cost of inheriting. It is used to compare matching rules.

| variant | exact mAP | known mAP | unknown mAP | right entry found | neighbour inherited when unknown |
| --- | --- | --- | --- | --- | --- |
| name only | 22.6 | 22.6 | 22.6 | | |
| recommended (cut-off 0.58) | 54.0 | 48.0 | 19.5 | 84.6% | 62.7% |
| cut-off 0.66 | 54.0 | 45.9 | 21.6 | 78.1% | 30.1% |
| cut-off 0.75 | 54.0 | 40.0 | 22.5 | 60.1% | 6.9% |
| exact match only | 54.0 | 22.6 | 22.6 | 0% | 0% |
| plain terms, w 0.6 (baseline rule) | 60.5 | 53.1 | 18.0 | 84.6% | 62.7% |
| w 0.6 instead of 0.7 | 49.7 | 44.6 | 20.2 | | |
| 4 terms instead of 12 | 39.7 | 36.4 | 20.5 | | |

The nearest-entry step is worth +25 mAP when the topic exists under another wording and costs 3 when it does not.
No similarity signal separates "right entry" from "best neighbour of a missing entry" (AUC 0.73; per-phrase z-scores and
the gap to the runner-up are worse), so the cut-off is a trade, not a detector.

## What I tried

**Matching** (experiments x4, x4b, x4c, x5, x7, x8, x10, x11, x19)
- Signals: best label (max over name and aliases), label centroid, whole-entry centroid, and means of two. On leak-free
  self-retrieval of hidden aliases (3,052 queries) top-1 accuracy is 80 / 82 / 75 / 81 to 82%. The best single label is fooled by
  shared generic words ("programming tutorials" → *Blender tutorials* 0.80, "crypto trading" → *forex trading* 0.77);
  content centroids find indirect wordings ("index fund investing" → investing, 0.72 against 0.45 for the runner-up).
  The mean of label centroid and entry centroid has both properties and is one vector per entry. On dev every signal is
  within 0.3 mAP of every other.
- Cut-off: dev is flat when topics are known (87.3 to 87.6 for 0.50 to 0.75) and prefers ≤ 0.58 when topics are unknown
  (+0.9 mAP, +6 cvMacroF1 against 0.66; probably because fewer topics are left with a bare name while others have 12
  terms, which hurts the shared threshold). The knowledge-base benchmark is flat from 0.54 to 0.66 at P(known) = 0.5 and prefers the
  low end at 0.75. 0.58 is where right-entry recall has saturated (84.6% of an 85.3% ceiling).
- Hard cut-off against confidence-weighted term evidence (weight ramps with similarity): same frontier, so the simpler
  hard cut-off stays.
- Top-1 against top-3 within 0.05: no gain when known, slightly worse when unknown, with label-based signals. With the
  entry centroid alone at 0.54 it gives the best known-topic numbers on dev (88.7 / 92.9 mAP, cv 79.0 / 81.1) because
  "tech industry drama" becomes programming drama + tech podcasts + tech news; the same rule is 1.8 mAP worse on the
  benchmark's known regime and 1.4 worse in its unknown regime, and on dev, when every topic is unknown, it is 1.3 / 1.5
  mAP and 6 / 7 cvMacroF1 worse than the recommendation (85.4 / 89.3, cv 71.7 / 72.5). Three phrasings carry the gain,
  so I did not adopt it (`x25-top3-unknown.mjs`).

**Anchors** (x1, x9, x12, x15, x22, x23)
- Terms: the only anchors that help. mAP grows with their number (card 85.2, 86.3, 86.6, 86.8, 87.0, 87.6 for 0, 1, 4, 6,
  8, 12); half the gain arrives with 4.
- Form of a term: `"<phrase>: <term>"` instead of the bare term is the largest single effect on real videos: +1 to
  +2.4 mAP at both tiers and in all three regimes, for every matcher tried, and wrongly hidden falls by 2 to 5 points.
  Bare jargon and names ("tech stack", "Zach Choi", "Microsoft") fire on unrelated videos; in context they do not.
  It does not help the lexicon's terms, which are already descriptive phrases (86.7 against 87.0).
- Aliases as extra names: worse (−0.5 mAP, −3 cvMacroF1; the best of several names inflates near misses). As extra
  terms: no effect. Entry name as an anchor, canonical-name prototypes (x13): no effect.
- Example titles: no reliable effect added to terms (+0.5 mAP, −1 cvMacroF1), clearly worse instead of terms.
- Choosing terms by closeness to the phrase, or by an offline distinctiveness margin against other entries' example
  titles: worse than simply taking more terms.

**Combination** (x2, x12, x16)
- `max(name, w·bestTerm + (1−w)·name)` stays. With contextualised terms dev is flat for w from 0.5 to 0.8 and loses
  0.5 mAP at 0.9 and 1.0 at w = 1; the benchmark improves steadily with w (49.7, 54.0, 58.2 for 0.6, 0.7, 0.8) while
  unknown topics lose a little. 0.7 is the middle.
- Mean of the top 2 or 3 terms: no effect on dev, −9 mAP on the benchmark. One centroid prototype of the terms: −3.6
  cvMacroF1 on dev cards, −24 mAP on the benchmark. Re-standardising the best-of-N term score against the reference titles so
  that it does not depend on N: −1 to −2 macroF1.

**Other ideas that did not survive** (x14, x18, x17)
- Retrieving individual terms near the phrase from the 10 nearest entries instead of adopting one entry (hoping to
  inherit only what the phrase itself is close to): on the benchmark it recovers 4 of the 25 mAP that adopting the entry
  gives when the topic is known (26.5 against 48.0) and is no safer when it is unknown (20.2 against 19.5); on dev it is
  within noise of the recommendation in every regime. Terms close to the phrase add little; the distant ones do the work.
- Broadening a matched entry with phrase-near terms of neighbouring entries: +0.2 mAP on dev, −2 to −5 on the benchmark.
- Lexicon first, else knowledge base: 88.4 / 93.1 mAP on dev, the best shippable number, but see the caveat about the
  lexicon above. Keeping the 42 curated entries as overrides is reasonable; I would not read it as evidence.

## Real failure cases (card tier, global threshold)

Terms with a generic tail fire on neighbouring topics:
- "learn Mandarin" shows *"15 hours of Spanish Listening Practice — From morning to night!"* and *"Efficient training of
  Spoken Spanish listening"* via **Chinese listening practice**; *"Learn Spanish in 10 Minutes"* via **Pleco**.
- "classical piano" (→ piano, nearest 0.78) shows *"The EVOLUTION of the Electric Guitar Solo (in 15 Players)"* via
  **piano finger independence** and *"15 hours of Spanish Listening Practice"* via **Lang Lang** (word-piece overlap
  with "language").
- "crypto trading" shows *"Index Fund Investing 101: The Complete Course"* via **MetaMask wallet**; "bitcoin" shows
  *"The Basics of Database Sharding and Partitioning in System Design"* via **stacking sats**.
- "food challenges" shows *"5 Easy Dinners You Can Make Without a Recipe"* via **one chip challenge**.
- "NBA" shows *"don't let AI rob you — Hussein Nasser"* via **Stephen Curry** (a person's name matching a person's name).

The wrong entry:
- "tech commentary" → *commentary channels* (0.73): every tech-news video is hidden, e.g. *"The Real Reason NVIDIA's
  Board Folded — ColdFusion"* (best anchor: penguinz0). AP 45.5 against 49.7 with the name alone.
- "tech industry drama" → *programming drama* (0.69): *"Why Xbox is Dying — ColdFusion"* hidden (best anchor: framework wars).
- "programming tutorials" → *learn to code* (0.77): shows *"Guitar Lesson 1 - Absolute Beginner? Start Here!"* via
  **tutorial hell** and hides *"Rust in 100 Seconds — Fireship"*.

The entry is narrower than what the user means:
- "personal finance" → its own entry has budgeting-style terms only; *"Roth IRA Explained Simply for Beginners"* is hidden
  while *"Top 3 Altcoins to BUY RIGHT NOW"* is shown via **high-yield savings account**. The lexicon's six terms cover
  index funds, retirement accounts and mortgages and score AP 94.5 here against 84.5.

Not a representation problem: *"How Netflix Scales to Millions of Users (Deep Dive)"* is hidden for all three system-design
phrasings (score −0.1 to 1.3) although the entry has the example "How Netflix serves 200 million users".

## Open risks

- **The cut-off is a product decision.** At 0.58 roughly 6 in 10 topics that are *not* in the knowledge base inherit a
  neighbour's terms, and the debug label will say so ("learn Mandarin via Jyutping (entry: learn Cantonese, nearest
  0.69)"). Dev cannot see the cost (no neighbour videos); the benchmark puts it at −3 mAP. 0.66 halves the inheritance
  for −2 mAP on known paraphrases. Showing the matched entry in the options page, editable, removes most of the risk.
- **The two benchmarks disagree on the term form.** Contextualised terms win on real videos, bare terms on synthetic
  titles that literally contain the terms. I followed the real videos; if real titles in other domains look more like the
  synthetic ones (gear names, opening names, product names), bare terms with w 0.6 would be better there.
- **Twelve topics.** Every dev difference below about 1.5 points is noise, and the matching step was exercised by 14
  non-exact phrasings. The conclusions that are consistent across tiers, regimes and persona halves are: terms help,
  context helps, aliases-as-names and prototypes hurt.
- **Granularity.** Knowledge-base entries are finer than what users type ("personal finance", "programming",
  "cooking"). I found no safe automatic way to add sub-topics; the lexicon's hand-written sub-theme phrases do it better.
- Terms raise scores, so a topic with terms and a topic without live on slightly different scales. Whoever owns score
  normalisation should check a persona that mixes both.

## Files

- `best.mjs` the recommended scorer (`makeScorer`, `resolveTopic`, `topicAnchors`, `buildTopicIndex`, `TOPIC_PARAMS`).
- `final.mjs` reference rows, unknown-topic protocol, one-at-a-time ablations, on dev and (`--kb`) on the benchmark.
- `lab.mjs` config-driven version of everything tried; `kbbench.mjs` the knowledge-base benchmark; `distinct.mjs`.
- `x*.mjs` the individual experiments named above; `x21-failures.mjs` prints the failure cases with debug labels.
- `reference-corpus.json` verbatim copy of `src/engine/reference-corpus.ts` (best.mjs may not import from `src/`).
