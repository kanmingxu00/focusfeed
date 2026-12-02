# FocusFeed scoring pipeline — porting specification (integrate-accuracy)

Reference implementation: `eval/experiments/integrate-accuracy/final.mjs` (exports `makeScorer`, `resolve`, `PARAMS`).
Run `node eval/experiments/integrate-accuracy/final.mjs [--split holdout] [--quick]` from the project root; it prints every table quoted here.

Everything below is on one score scale. One score unit is 0.1 of cosine similarity. The default threshold is **3.5**.

## 1. Order of operations

1. **Topic preparation** (once per topic the user types, allow and block topics alike): look the phrase up, build its anchors, embed them, compute one ceiling per anchor (§4).
2. **Feed card**: embed `title — channel` (1 embedding), compute its crowd (§5), score it against every listed topic: card score `c`. Decide (§9).
3. **Card close call**: for each listed topic with `tau − 1.25 ≤ c < tau`, apply the channel lift (§6). Fetch the channel feed if any listed topic is in that band and the feed is not cached. Topics outside the band keep `c` exactly, even when the feed is cached. Decide again.
4. **Watch page**: embed up to three more texts (§3), compute the watch score `w` (§7). The channel lift is not applied on the watch page. Decide.
5. **Watch close call**: for each listed topic with `tau − 0.5 ≤ w < tau + 0.5`, apply the transcript second opinion (§8). Fetch the transcript if any listed topic is in that band. Topics outside the band keep `w` exactly. Decide again.
6. **Decision** (§9): best allow score against `tau`, compared with the best block score.

Comments are never fetched (§12).

## 2. What ships

| asset | content | size |
|---|---|---|
| Knowledge-base lookup table | per entry: `name`, `aliases`, `terms` (no examples, no domain) | 1,530 entries, 513 KB of JSON |
| Knowledge-base name vectors | embedding of each entry's `name`, 1,530 × 384, int8 | 588 KB |
| Reference title vectors | the 123 titles of `src/engine/reference-corpus.ts` (already shipped as text) | embed at install (123 embeddings) or ship 123 × 384 int8 = 47 KB |
| Lexicon | `src/engine/lexicon.ts`, unchanged (42 entries) | already shipped |

int8 storage of the name vectors: `q = round(x · 127 / m)` with one global `m = max |x|` over all components; use `q · m / 127` in the dot product. Measured: identical decisions on every tier (ablation "knowledge-base name vectors as int8": 0 changed persona decisions).

All embeddings are the quantized all-MiniLM-L6-v2 with mean pooling and L2 normalisation, so cosine = dot product.

## 3. Text recipes

`clean(x)` = replace every run of whitespace with one space, trim.

| name | text | when |
|---|---|---|
| card | `clean(title) + " — " + clean(channel)`; just `clean(title)` when the channel name is empty | always |
| category | `clean(category) + ": " + card` | watch page, category not empty |
| tags | `card + ". " + tagList` | watch page, tagList not empty |
| description | `card + ". " + clean(description).slice(0, 600).trim()` | watch page, description not empty |
| upload title | `clean(uploadTitle)` (title only, no channel name, no description) | card close call |
| transcript chunk | see below, no title prefix | watch close call |

`tagList` = the first 40 tags (each cleaned, empty ones dropped) followed by the hashtags, joined with `", "`. Each hashtag: remove the leading `#`, replace `_` with a space, insert a space at every boundary matching `([a-z0-9])([A-Z])`, clean. Example: `#PythonForBeginners` → `Python For Beginners`.

Nothing is stripped from the description (URLs, promo lines and timestamps stay). Chapters and the game/music box are not used.

**Channel uploads**: the up to 15 entries of the channel's public RSS feed, the judged video itself removed (by video id). Clean each title, drop empty ones, de-duplicate case-insensitively keeping the first occurrence.

**Transcript chunks**: `start = clean(transcript).slice(0, 1200)`. If `start` is empty or has fewer than 50 distinct words (lower-case it, split on every run of characters that are not Unicode letters or digits), there is no usable transcript. Otherwise cut `start` into pieces of at most 600 characters: while more than 600 characters remain, cut at the last space at or before position 600 (at position 600 if that space is before position 360), trim both parts. Keep the first piece always, and any later piece of at least 200 characters. That gives two chunks as a rule, at most three.

## 4. Topic preparation

Input: the phrase `p` exactly as typed (whitespace-cleaned). Output: anchors, each with a vector and a ceiling, and a term penalty.

1. Name anchor: the text `p`.
2. Terms, first hit wins:
   - **Lexicon**: an entry one of whose `names` equals `p` case-insensitively; else the entry holding the lexicon name with the highest cosine to `p`, if that cosine is at least 0.85. Term anchors = the entry's `terms`, embedded as written. Term penalty 0.
   - **Knowledge base, exact only**: the first entry one of whose labels (`name` or an alias) satisfies `norm(label) = norm(p)`; else the first entry with `fold(label) = fold(p)`. `norm(s)` = clean, lower-case, curly apostrophe to straight, `&` to `and`. `fold(s)` = `norm(s)` with one trailing `s` dropped from every word longer than 3 characters that does not end in `ss`. Term anchors = the entry's terms (up to 16; skip a term whose `norm` equals `norm(p)` or repeats), each embedded as the text `p + ": " + term`. Term penalty **0.03** (cosine units).
   - **Otherwise**: no terms. There is no nearest-neighbour step.
3. For every anchor `a`: `ceiling(a)` = mean of the 3 largest cosines between `a` and the 123 reference title vectors.

Embeddings per topic: 1 for the phrase, plus 4–6 (lexicon) or 10–16 (knowledge base). At most 17 anchor texts, inside the budget of 40. Store per topic: anchor vectors, ceilings, term penalty, the source label (`lexicon`, `kb:<entry name>` or `name only`).

## 5. The text score S(text, topic)

For a text vector `v` (any of the texts of §3, or the transcript centroid of §8):

```
crowd(v)   = mean of the 10 largest cosines between v and the 1,530 knowledge-base name vectors      (once per text, cache it with the embedding)
local(a)   = cos(v, a) − 0.5 · ceiling(a)                                                           (per anchor)
name       = local(name anchor)
term       = max over term anchors of local(a)                                                       (only if the topic has terms)
branch     = 0.6 · term + 0.4 · name − termPenalty
topic      = max(name, branch)                 (= name when the topic has no terms)
S          = 4 + (topic − 0.5 · crowd(v)) / 0.1
```

The "via" of a score is the label of the best term anchor when `branch > name`, else nothing.

## 6. Card score and the channel lift

```
c = S(card text, topic)
```

Card close call, per topic, only when `tau − 1.25 ≤ c < tau`:

```
u_i      = S(upload title i, topic)            for each de-duplicated upload title (crowd computed per title, cache per channel)
profile  = mean of the 3 largest u_i  − 0.5    (fewer than 3 uploads: mean of all; no uploads: no lift)
c'       = max(c, c + 0.5 · (profile − c))
```

Otherwise `c' = c`. The lift never lowers a score. It is applied to allow and block topics alike. Cache the upload title vectors and their crowds per channel for days: a topic edit then needs only dot products.

## 7. Watch score

```
w = max( S(card text),  max( S(category text), S(tags text), S(description text) ) − 0.3 )
```

Texts whose field is empty are skipped. The card text is the feed card's and its embedding is reused. `w ≥ c` always. The field of the winning text (`title`, `category`, `tags` or `description`) goes into the debug label.

## 8. Transcript second opinion

Per topic, only when `tau − 0.5 ≤ w < tau + 0.5`:

```
centroid = L2-normalised mean of the chunk vectors
t        = S(centroid, topic)                  (crowd computed on the centroid vector)
w'       = w + 0.5 · (t − 3.2)
```

No usable transcript (§3) or outside the band: `w' = w`. The neutral point 3.2 is a constant: it does not move with the slider. The band is centred on the threshold in force.

## 9. Decision

`a` = largest final score over the allow topics, `b` = largest over the block topics (−∞ if none).

- **Blocklist only** (no allow topics): hide iff `b ≥ tau`.
- **Otherwise**: show iff `a ≥ tau` and `a > b`. The never-show list wins exact ties; there is no margin, no absolute veto and no separate block threshold.

On the final scores this rule hides 10 videos that pass the allow threshold on cards (all correctly), 19 correctly and 4 wrongly on watch pages, 25 and 4 with the transcript. An absolute veto (`b ≥ tau`) makes the same correct vetoes plus 13, 19 and 22 wrong ones (`lab20.mjs`).

Slider (from the blacklist track, not re-tested here): strictness `s`, default 0. With allow topics `tau = 3.5 + s`. In blocklist-only mode the block threshold is `3.5 − s`, so stricter always hides more. The bands of §6 and §8 are centred on the threshold in force.

## 10. Constants

| constant | value | how it was derived on this scale |
|---|---|---|
| default threshold `tau` | **3.5** | Development labels: the label-tuned optimum per tier is 3.43 (card), 3.47 (card+channel), 3.66 (watch), 3.72 (watch+transcript); 3.5 lies inside the 10–90% range of thresholds chosen over all 924 balanced topic halvings on every tier, and is also where persona errors are lowest when every topic is unknown. Label-free cross-check: 3.53 is the 99th percentile of the score of a bare topic name against knowledge-base example titles of other entries (`null1.mjs`). |
| blacklist margin | 0 | Margins 0 to 0.15 change at most 5 of about 930 wrong persona decisions (four tiers summed); 0.25 and above add wrongly hidden videos (931 → 966). The blacklist verifier's advice for a changed scale is margin 0. |
| local-scaling weight, ceiling top-3, crowd top-10, term weight 0.6, unit 0.1, offset 4 | unchanged | Scale-free, taken from the calibration track's verified variant; re-checked on the combined pipeline (`lab11.mjs`), no setting better beyond noise. |
| knowledge-base term penalty | 0.03 cosine | The one constant fitted on development labels. Twelve contextualised terms raise a topic's scores on unrelated titles by 0.40 units, label-free (`null1.mjs`); on development topics the best threshold of knowledge-base topics sat 0.3 above the others. 0.03 halves the inflation (0.40 → 0.17) and aligns the three groups; 0.02 to 0.04 are equivalent. |
| watch handicap | 0.3 | Label-free (`null3.mjs`): on 64,500 random pairs (300 random knowledge-base topics × the development videos, labels unread) each watch-only text has the same distribution as the card text (shift within ±0.1), and the max of the three sits 0.24–0.32 higher at every quantile; matched at the card text's exceedance rate of 3.5 the shift is 0.31. Development plateau: 0.2–0.4. |
| channel uploads 15, top 3, weight 0.5 | unchanged | Scale-free, from the channel track; flat on the combined pipeline (weight 0.4–0.7, top 1–3). |
| channel profile offset | 0.5 | Label-free (`null3.mjs`): the mean of the best 3 of 15 upload scores exceeds 3.99 as often as a card text exceeds 3.5; the offset 0.49 removes that selection bias. Development plateau: 0–0.75. |
| channel band | 1.25 below `tau` | Label-free (`null4.mjs`): the smallest quarter step that keeps at least 95% of the decision flips of the unbanded rule on random pairs (97%; 1.0 keeps 93%). Development: the same 240 wrong persona decisions as a band of 1.5, against 237 with no band at all. |
| transcript 1,200 characters, 600-character chunks, 50 distinct words, weight 0.5 | unchanged | Scale-free, from the transcript verifier's simplified variant; weight 0.35–0.5 equivalent here. |
| transcript neutral | 3.2 | Two label-free bounds bracket it (`null3.mjs`, `null5.mjs`): 3.59 (the transcript exceeds this as often as a card text exceeds 3.5) and 2.4 (equal-error point between transcripts of pairs the page score is sure about either way). The transcript track's verified "threshold − 0.8" rescaled by the ratio of the two scales' spreads (0.45) gives 3.14. Development plateau 3.1–3.5 (`lab17.mjs`); within it, lower values cost broad topics less (`lab16.mjs`), so the lower end was taken. |
| transcript band | 0.5 either side | Same label-free rule as the channel band (keeps 95% of flips). Development: 0.35–1.0 equivalent. |

To re-derive after a change of model, knowledge base or text recipe: run `null3.mjs` (handicap, profile offset), `null4.mjs` (bands), `null1.mjs` (threshold cross-check), then `final.mjs`.

## 11. Cost

| event | embeddings | requests |
|---|---|---|
| new topic | 1 + up to 16 | none |
| feed card | 1 | none |
| card close call | up to 15 upload titles, once per channel (cached for days) | one channel feed, 33 KB, when not cached |
| watch page | up to 3 more (4 with the card's, reused) | none |
| watch close call | 2 (at most 3) | one transcript request |

Dot products: 1,530 per new text for the crowd, 123 per new anchor for the ceiling, one per anchor per text per topic.

Requests at the default threshold on the development corpus, which is far denser in the listed topics than a home feed: the channel band holds 22.2% of video × persona decisions (12.8% of video × topic pairs; 26.4% of distinct channels per persona once cached). The transcript band holds 9.6% of video × persona decisions (5.5% of pairs). A channel band of 1.0 would cut the first figure to 14.8% for 9 more wrong persona decisions (249 against 240).

## 12. Dropped

- Comments: a rescue rule adds +0.5 split-averaged cvMacroF1 and +0.3 F1 at the threshold on the final pipeline (best setting), under the 1.5-point bar; a wider setting is negative.
- Channel lift on the watch page: +0.7 cvMacroF1, −0.4 F1, 7 more wrong decisions.
- Title-anchored votes: no accuracy gain on the watch page in its own track; not combined.
- Self-adjusting scores: rejected by their verifier.
- Nearest-neighbour knowledge-base match, absolute blacklist veto, separate block threshold, transcript cap: no gain.

## 13. Debug label

```
<score> <≥|<> <tau> <topic> [<lexicon | kb:<entry> | name only>]: <evidence chain>
```

Evidence chain, in order:
- `card <c>` plus ` (via <term>)` when a term carried it; or `watch page <w> (<field>[, via <term>]; card <c>)` when a watch-only text won;
- ` → channel lift <c'> (profile <profile>, e.g. "<best upload title>")` when the lift raised the score; ` → channel checked, no lift (profile <profile>)` when it was in the band but not raised;
- ` → transcript <t> → <w'>` when a transcript was used; ` → transcript unusable, unchanged` when the band applied but there was none.

Examples printed by `final.mjs`:

```
3.87 ≥ 3.5 system design [lexicon]: watch page 3.87 (tags, via scalability and high traffic; card 3.05)
3.53 ≥ 3.5 scalable backend systems [name only]: card 3.06 → channel lift 3.53 (profile 4.01, e.g. "Docker Explained in 10 Minutes: Dockerfiles, Layer Caches, Virtualization")
3.40 < 3.5 coding [lexicon]: watch page 3.50 (description, via backend development; card 2.68) → transcript 2.99 → 3.40
```

For a hidden video in whitelist mode the reason is `no match` when `a < tau`, else `"<block topic>" <b> beats "<allow topic>" <a>`.

## 14. Measured on the development split, fixed constants

cvAll is cvMacroF1 averaged over all 924 balanced halvings of the 12 topics. F1@3.5 is macro-F1 at the fixed threshold. Persona columns are at the fixed constants, nothing tuned.

| tier | mAP | macroF1 | harness cvMacroF1 | cvAll | F1@3.5 | persona accuracy | wrongly shown | wrongly hidden |
|---|---|---|---|---|---|---|---|---|
| card | 89.5 | 81.6 | 80.9 | 80.4 | 81.1 | 97.1 | 4.2 | 18.6 |
| card+channel | 91.4 | 85.6 | 85.2 | 84.6 | 85.4 | 97.6 | 3.7 | 11.3 |
| watch | 94.3 | 86.9 | 86.6 | 85.9 | 86.7 | 97.9 | 3.1 | 8.3 |
| watch+transcript | 94.8 | 88.4 | 88.4 | 87.5 | 88.4 | 98.2 | 2.9 | 6.9 |
| watch+all | 94.8 | 88.4 | 88.4 | 87.5 | 88.4 | 98.2 | 2.9 | 6.9 |

Shipping scorer for comparison, each tier at its own label-tuned threshold: card cvAll 74.8, persona 96.7 / 5.9 / 19.4; watch cvAll 75.9, persona 96.9 / 5.8 / 11.9.

Per phrasing index (persona accuracy, then F1@3.5) and per persona half (accuracy / wrongly shown / wrongly hidden):

| tier | acc p0 / p1 / p2 | F1 p0 / p1 / p2 | half A | half B |
|---|---|---|---|---|
| card | 97.8 / 97.1 / 96.4 | 86.5 / 81.8 / 75.1 | 96.8 / 5.4 / 18.6 | 97.5 / 3.0 / 18.7 |
| card+channel | 98.3 / 97.8 / 96.9 | 88.8 / 86.9 / 80.6 | 97.6 / 4.9 / 8.0 | 97.7 / 2.6 / 14.5 |
| watch | 98.7 / 97.7 / 97.2 | 91.0 / 86.9 / 82.2 | 97.5 / 4.6 / 5.5 | 98.2 / 1.7 / 11.2 |
| watch+transcript | 98.9 / 98.0 / 97.7 | 92.3 / 88.4 / 84.3 | 98.1 / 4.4 / 3.6 | 98.3 / 1.4 / 10.2 |

Harness cross-validation across persona halves, for reference (threshold tuned on the other half): card 97.1 / 4.5 / 20.6, card+channel 97.5 / 4.1 / 14.3, watch 97.8 / 3.2 / 10.2, watch+transcript 98.2 / 3.0 / 9.1.

**Unknown topics.** Removing the 16 knowledge-base entries and 7 lexicon entries that any phrasing of the 12 topics matches (the removed names also leave the crowd cohort), same constants:

| tier | mAP | cvAll | F1@3.5 | persona accuracy | wrongly shown | wrongly hidden |
|---|---|---|---|---|---|---|
| card | 85.7 | 73.8 | 74.6 | 96.2 | 5.6 | 26.6 |
| card+channel | 87.6 | 77.9 | 78.6 | 96.7 | 5.1 | 20.8 |
| watch | 92.1 | 80.6 | 82.7 | 97.2 | 4.1 | 15.2 |
| watch+transcript | 92.2 | 82.7 | 83.8 | 97.7 | 3.9 | 14.2 |

Removing a further random 25% or 50% of the knowledge base changes these by at most 1.5 points of F1 and 0.4 of accuracy (`lab19.mjs`).

**Ablations** (one change at a time, same constants; Δ on the tier named):

| change | tier | ΔcvAll | ΔF1@3.5 | Δ persona accuracy | Δ wrong decisions |
|---|---|---|---|---|---|
| no terms at all | card / watch | −5.4 / −4.1 | −6.5 / −4.2 | −0.8 / −0.6 | +79 / +59 |
| no lexicon | card / watch | −2.5 / −3.9 | −3.0 / −3.1 | −0.4 / −0.5 | +38 / +46 |
| no knowledge-base terms | card / watch | −3.5 / −0.8 | −2.7 / −0.8 | −0.3 / −0.1 | +30 / +8 |
| knowledge-base terms plain | card / watch | −1.4 / −0.5 | −0.7 / −0.5 | −0.2 / −0.1 | +22 / +7 |
| knowledge-base term penalty 0 | card / watch | −0.8 / −1.0 | −0.7 / −1.8 | −0.4 / −0.6 | +43 / +58 |
| no tags text | watch | −2.6 | −2.6 | −0.3 | +28 |
| no description text | watch | −0.8 | −0.4 | −0.1 | +6 |
| no category text | watch | −0.4 | +0.2 | +0.1 | −8 |
| watch handicap 0 | watch | +0.5 | −1.6 | −0.5 | +46 |
| channel lift off | card+channel | −4.2 | −4.3 | −0.5 | +52 |
| channel profile offset 0 | card+channel | −0.1 | +0.2 | −0.1 | +11 |
| channel lift without band | card+channel | −0.5 | +0.1 | 0.0 | −3 |
| transcript off | watch+transcript | −1.6 | −1.7 | −0.3 | +35 |
| transcript without band | watch+transcript | −0.3 | −0.3 | 0.0 | +3 |
| added: channel lift on watch page | watch+all | +0.7 | −0.4 | −0.1 | +7 |
| added: comment rescue (best setting) | watch+all | +0.5 | +0.3 | 0.0 | −1 |

Local scaling, each variant at its own best threshold (card / watch cvAll): final 80.4 / 85.9; no ceiling term 77.7 / 81.7; no crowd term 77.8 / 84.6; raw cosine 76.0 / 81.1.

The category text earns nothing on these 12 narrow topics. It is kept because on broad pseudo-topics built from unions of development labels (music, sports, technology, education and so on, `lab15.mjs`) removing it costs 3.3 points of mean AP and 11.7 of F1@3.5.

## 15. Known limits

- Broad topics typed as one bare word ("music", "food") score lower than narrow ones: at 3.5 their recall is about 46% on the watch page in the pseudo-topic test. The slider is the remedy today.
- The knowledge-base term penalty is fitted on 11 development phrasings.
- Phrasings the model does not understand and that match no entry ("tech commentary", "tech industry drama") stay mostly hidden: no component fixes them.
- The transcript lowers scores of format-defined topics whose speech does not name the topic; the neutral point 3.2 limits this but does not remove it.
- The caption request and the channel feed request were never tested inside the extension.
- The model truncates at 512 word pieces; the description text (card + 600 characters) and tag text stay below it.

## 16. Files in this directory

| file | purpose |
|---|---|
| `final.mjs` | the reference implementation and every table of §14 |
| `evalkit.mjs`, `unknown.mjs` | measurement helpers used by `final.mjs` (split-averaged cvMacroF1, fixed-threshold persona metrics, unknown-topic knowledge base) |
| `null1.mjs` … `null5.mjs` | the label-free derivations of §10 |
| `core.mjs`, `pipe.mjs`, `cmp.mjs`, `lab1.mjs` … `lab20.mjs` | the exploration engine and experiments behind each choice |
| `check.mjs` | confirms that `final.mjs` and the exploration engine give identical scores on all eight tiers |
