# integrate-simplicity: porting specification

One scoring function, two texts per video, two optional second opinions, one threshold.
Reference implementation: `final.mjs` (`makeScorer`, `resolve`, `PARAMS`). Full development-split output: `results-dev.txt`.
Run: `node eval/experiments/integrate-simplicity/final.mjs [--quick] [--split holdout]`.

Everything below is enough to implement the pipeline in TypeScript without reading `final.mjs`.

## 1. The pipeline at a glance

| step | what | embeddings | constants |
|---|---|---|---|
| topic model (once per topic) | name anchor + up to 6 term anchors; one "ceiling" number per anchor | 1 to 7 | 0.85, 6, 3 |
| score a text | `S = 4 + 10·(max(name, 0.6·term + 0.4·name) − ½·crowd)` | 0 | ½, 0.6, 10 (K), 4 and 10 (display) |
| feed card | `S("title — channel")` | 1 | |
| card close call | channel's upload titles may lift the card half-way | up to 15 per channel, cached | band 1.0, best 3 of 15, weight ½ |
| watch page | `max(card, S(card + ". " + tags))` (description only when there are no tags) | 1 more | 600 chars |
| watch close call | transcript start averaged in with weight ⅓ | 1 | band 0.5, 600 chars, weight ⅓ |
| decision | best match wins, "Never show me" wins ties | 0 | none |
| default threshold | **τ = 3.5** | | |

Development split, fixed constants (baseline = today's shipping scorer, harness numbers):

| tier | mAP | macroF1 | cvMacroF1 (harness / all splits) | F1 at τ=3.5 | persona acc | wrongly shown | wrongly hidden |
|---|---|---|---|---|---|---|---|
| baseline card | 87.0 | 76.9 | 73.8 / ~74.5 | | 96.5 | 6.1 | 22.7 |
| baseline watch | 91.6 | 78.8 | 74.9 / ~75.7 | | 96.7 | 6.2 | 14.0 |
| card | 89.0 | 80.3 | 80.2 / 78.8 | 79.9 | 96.8 | 4.9 | 19.5 |
| card+channel | 90.7 | 84.5 | 83.9 / 83.3 | 84.0 | 97.1 | 4.3 | 10.7 |
| watch | 93.7 | 86.4 | 86.2 / 85.3 | 86.0 | 97.6 | 3.5 | 8.0 |
| watch+transcript (= watch+all) | 94.3 | 88.8 | 88.6 / 88.1 | 88.7 | 98.2 | 3.3 | 8.4 |

Persona columns for our rows use the fixed τ; the baseline's were tuned by the harness on the other persona half.

## 2. Shipped data

| asset | content | size |
|---|---|---|
| A1 crowd vectors | embedding of each of the 1,530 knowledge-base entry **names** (`kb.json[i].name`, as written) | 1,530 × 384 int8 = 588 KB (+ one float scale per vector) |
| A2 reference vectors | embedding of the 123 titles in `src/engine/reference-corpus.ts` | 123 × 384 int8 = 47 KB, or embed them at install as today |
| A3 topic table | per knowledge-base entry: `name`, `aliases`, first 6 `terms` (text only) | about 320 KB of JSON (8,549 labels) |
| A4 lexicon | `src/engine/lexicon.ts`, unchanged (42 entries, 86 names, at most 6 terms each) | already shipped |

int8 = each unit vector scaled by its largest absolute component to ±127. Measured effect on any score: at most 0.002 (`lab/check.mjs`).
No per-entry signature vectors, no example titles, no knowledge-base term vectors.

Embedding model, unchanged: `Xenova/all-MiniLM-L6-v2`, q8, mean pooling, L2-normalised. `cos(a, b)` is the dot product.

## 3. Text helpers

```
clean(s) = collapse every run of whitespace to one space, trim
norm(s)  = clean(s), lower-cased, curly apostrophe → ', "&" → "and"
fold(s)  = norm(s) with one trailing "s" removed from every space-separated word that is longer than 3 characters
           and does not end in "ss"            ("eating shows" → "eating show")
topMean(values, k) = mean of the k largest values (of all of them if there are fewer than k)
```

## 4. Topic model (once per topic, when the user adds or edits it)

Input: the phrase `p` the user typed (one entry of the comma-separated "Show me" or "Never show me" list, `clean`ed).

1. **Lexicon** (shipping behaviour, unchanged): the entry with a name `n` such that `n.toLowerCase() == p.toLowerCase()`;
   otherwise the entry owning the name with the highest `cos(E(p), E(name))` over all 86 lexicon names, accepted if that
   cosine is ≥ **0.85**. If found, `terms` = that entry's terms.
2. **Else knowledge base, exact only**: the first entry (in file order) with a label (name or alias) whose `norm` equals
   `norm(p)`; if none, the first entry with a label whose `fold` equals `fold(p)`. If found, `terms` = the entry's
   **first 6** terms.
3. **Else** no terms.

Anchors: one `name` anchor with text `p`, plus one `term` anchor per term (text = the term itself, not
"phrase: term"), skipping a term whose `norm` equals `norm(p)` or repeats an earlier one. At most 7 anchors (mean 5.1
on the development phrasings: 15 from the lexicon, 11 from the knowledge base, 10 bare).

Per anchor `a`, once: `vector(a) = E(text)` and

```
ceiling(a) = topMean( cos(vector(a), r) for the 123 reference vectors r , 3 )
```

There is no nearest-neighbour knowledge-base match, no per-topic statistics other than `ceiling`, and block topics are
modelled exactly like allow topics.

## 5. The scoring function

For any text `t` (already `clean`ed) and topic `T`:

```
crowd(t)  = topMean( cos(E(t), n) for the 1,530 crowd vectors n , 10 )        cache it with the text's vector
local(a)  = cos(E(t), vector(a)) − 0.5·ceiling(a)
name      = local(name anchor)
term      = max local over the term anchors          (absent when the topic has no terms)
blend     = max(name, 0.6·term + 0.4·name)           (= name when there are no terms)
S(t, T)   = 4 + 10·( blend − 0.5·crowd(t) )
```

`via` (for the debug label) = the label of the best term when `0.6·term + 0.4·name > name`, otherwise nothing.
`4 +` and `10·` only set the display scale (an unrelated video scores about 1.9, the default threshold is 3.5); they
change no decision. Every piece of text in the pipeline is scored with this one function.

## 6. Texts

```
card        = clean(title) + " — " + clean(channel)                      (just the title when there is no channel name)
detail      = card + ". " + tags.map(clean).filter(nonEmpty).join(", ")  when the video has at least one tag
            = card + ". " + clean(description).slice(0, 600).trim()      otherwise, when the description is not empty
            = none                                                       otherwise
transcript  = clean(transcript).slice(0, 600).trim()                     (missing when empty)
uploads     = the channel's latest uploads (at most 15, the video itself excluded): clean(title) of each, de-duplicated
```

Not used: category, hashtags, chapters, the game/music box, search snippet, upload descriptions, comments.
On the development videos 175 of 215 take the tags form, 39 the description form, 1 has neither; the detail text
is at most 128 words.

## 7. Order of operations

`τ` is the user's threshold (default 3.5). The bands below are centred on the threshold in force, so they move with
the slider. (The harness scorer centres them on the constant 3.5, because the harness chooses its threshold afterwards.)

**Feed card** (per card, for every listed topic T, allow and block alike)

1. `s = S(card, T)`.
2. Close call: `τ − 1.0 ≤ s < τ` for at least one listed topic → make sure the channel's upload list is available
   (one request per channel, cache the 15 title vectors and their `crowd` for days). For each topic whose own `s` is inside
   that band, and only for those:
   `c = topMean( S(u, T) for u in uploads , 3 )`, `s = max(s, (s + c)/2)`.
   A score outside the band is never changed, whether or not the feed happens to be cached: lazy fetching gives exactly
   the same decisions as always fetching. No uploads: `s` unchanged.
3. Decide (section 8).

**Watch page**

1. `w = max( S(card, T), S(detail, T) )` (the card vector is reused; `detail` may be missing).
2. Close call: `|w − τ| < 0.5` for at least one listed topic → fetch the transcript, embed its first 600 characters.
   For each topic whose own `w` is inside that band: `t = S(transcript, T)`, `w = w + (t − w)/3`.
   No transcript: `w` unchanged. Scores outside the band are never changed.
3. Decide (section 8).

The channel lift is not applied on the watch page and the transcript is never used for cards.

## 8. Whitelist / blacklist resolution

`a` = highest score among "Show me" topics, `b` = highest score among "Never show me" topics (−∞ if the list is empty).

```
no "Show me" topics:   hide iff b ≥ τ                  reason blocked-topic, else not-blocked
otherwise:             show iff a ≥ τ and a > b        reasons: match | no-match (a < τ) | blocked-topic (a ≥ τ, b ≥ a)
```

No margin, no separate block threshold, no absolute veto. A block topic hides a video exactly when it explains the
video at least as well as the best allow topic.

## 9. Debug label

```
<phrase> <score> [<field>] via "<term>"                                   field = title | tags | description
<phrase> <score> [<field>] · channel: <before> → <after> (uploads <c>, e.g. "<best upload title>")
<phrase> <score> [<field>] · transcript: <before> → <after> (transcript <t>)
```

Two decimals. `via "…"` is omitted when the name anchor won. Real examples:

```
system design 6.71 [title]
tech news 4.75 [title] via "big tech"
home cooking recipes 3.72 [title] via "easy dinner recipes" · channel: 2.98 → 3.72 (uploads 4.46, e.g. "I Tried the Best (and WORST) Instant Pot Recipes")
learn Mandarin 3.38 [tags] via "Mandarin tones" · transcript: 3.75 → 3.38 (transcript 2.64)
```

The topic's term source (`lexicon`, `kb:<entry name>`, `none`) is available as `explain().source` for the topic editor.

## 10. Cost

| event | embeddings | dot products (384-d) | requests |
|---|---|---|---|
| topic added | 1 + at most 6 terms | 86 (lexicon names) + 123 per anchor | 0 |
| feed card | 1 | 1,530 (crowd, once per text) + at most 7 per topic | 0 |
| card close call | at most 15 upload titles, once per channel | 1,530 per title once; 7 per title per topic | 1 per channel (33 KB), cacheable for days |
| watch page | 1 more (2 with the card) | as a card | 0 |
| watch close call | 1 | as a card | 1 transcript |

How often, at τ = 3.5 on the development personas (share of video-by-persona decisions with a listed topic in the band):

| request | decisions in band | range over personas | decisions changed | note |
|---|---|---|---|---|
| channel feed | 16.9% | 3.3% to 45.1% | 1.9% | 20.5% of distinct channels per persona; 9.5% of (video, topic) pairs |
| transcript | 10.8% | 0.5% to 29.3% | 1.3% | 10.3% have a transcript; 5.9% of pairs |

On unrelated topic-video pairs (118 random knowledge-base topics × the development videos, no labels) 15.4% of pairs fall in
the channel band and 6.8% in the transcript band.

## 11. Constants and where they come from

Scale-dependent constants are marked ●. Label-free statistics come from `lab/check.mjs`: every evidence source scored
against 118 random knowledge-base topics on the development videos ("null pairs").

| constant | value | derivation |
|---|---|---|
| ● default threshold τ | 3.5 | Development labels. Mean macro F1 at a fixed τ over the four tiers: 82.1 / 84.4 / **84.6** / 84.4 / 84.2 / 82.8 for τ = 3.3 … 3.8 (plateau 3.4 to 3.7); with every topic unknown: 79.7 / 80.3 / **80.0** / 79.3 / 77.8 / 76.0. 3.5 is the centre of the plateau in both regimes. Label-free reading: 1.8% of null card pairs reach it (98.2nd percentile). Thresholds picked on half of the topics average 3.4 to 3.7 depending on the tier. |
| ● channel band | 1.0 below τ | Label-free: a card at the bottom of the band needs a channel profile `c ≥ τ + 1.0 = 4.5` to be shown; the 99.5th percentile of null profiles is 4.57 (0.56% reach 4.5). Below the band the channel could only flip a decision with evidence that 1 unrelated channel in 200 shows. Check with labels: band 0.5 / 1.0 / 1.5 / 2.5 gives card+channel F1 83.0 / 84.0 / 84.5 / 84.8 for 6% / 17% / 38% / 84% of decisions. |
| channel weight | ½ | Scale-free (plain average of title and channel, upwards only). 0.3 and 0.7 cost 0.8 and 1.4 F1 on card+channel. No offset on `c`: null profiles sit 0.45 above null card scores at the 97.5th to 99th percentile, but subtracting 0.4 or 0.8 changes card+channel F1 by +0.2 and −0.6, so there is no such constant. |
| channel uploads / best k | 15 / 3 | Channel track's values (all the feed returns; 3 so that one stray upload is not proof). Best 1 instead of 3: −1.6 F1 on card+channel. |
| ● transcript band | 0.5 either side | Development labels, as a cost dial: 0.25 / 0.5 / 0.75 / 1.0 give watch+transcript F1 88.3 / 88.7 / 88.8 / 88.8 (unknown topics 82.3 / 82.4 / 82.4 / 82.4) for 5.6% / 10.8% / 16.4% / 24.6% of decisions. Label-free cross-check: at the band edge a rescue needs `t ≥ τ + 1.0`, which under 0.5% of null transcripts reach (99.5th percentile 4.05), so a wider band cannot add rescues. |
| transcript weight | ⅓ | Scale-free. There is no "neutral point" constant: the transcript is compared with the page's own score. ⅓ against ½ at τ = 3.4 / 3.5 / 3.6: known topics 88.8 / 88.7 / 87.9 against 88.2 / 87.8 / 86.9; unknown topics 83.2 / 82.4 / 80.1 against 82.3 / 81.3 / 78.8 (⅓ is better in all 12 cells of four knowledge-base coverage regimes × three thresholds). ¼ behaves like ⅓. |
| watch handicap | none | Label-free drift of `max(card, detail)` over `card` on null pairs is 0.15 at the 97.5th to 99th percentile (half the 0.28 of the fields track's three extra texts). Handicaps 0.1 and 0.15 change watch F1 by +0.9 / +0.3 / −0.5 and +0.8 / −0.2 / −0.6 at τ = 3.4 / 3.5 / 3.6: no consistent sign, so there is no such constant. |
| blacklist margin | 0 | Scale-free. Margins 0 / 0.1 / 0.25 / 0.5 / 1.0 on the final scale: accuracy of personas with both lists 97.4 / 97.3 / 97.2 / 97.0 / 96.5. |
| description / transcript characters | 600 / 600 | Fields track's value; one embedding each. Transcript 600 against 1,200 in two chunks: within 0.5 F1. |
| term anchors per topic | 6 | The lexicon's maximum. 3, 4, 6, 8, 12 knowledge-base terms: mean F1 84.5 / 84.5 / 84.6 / 84.5 / 83.8 at τ 3.5 and 84.1 / 84.2 / 84.4 / 84.0 / 83.0 at τ 3.4. More terms mostly raise the topic's whole score distribution (with 12 terms the median null card score rises by about 0.5), which a shared threshold then has to absorb. |
| lexicon cosine, term weight | 0.85, 0.6 | Shipping values, unchanged. |
| ceiling K, crowd K, local weight | 3, 10, ½ | Calibration track's values (textbook CSLS). On the final pipeline K = 1 / 3 / 5 (ceiling) gives mean F1 83.6 / 84.6 / 84.7 and K = 5 / 10 / 20 (crowd) 84.3 / 84.6 / 85.0, each at its own best threshold. |
| display offset, unit | 4, 0.1 | No effect on decisions. |

If the score scale is ever changed, only τ and the two bands need rescaling (they are 0.35, 0.10 and 0.05 in units
of cosine after the offset).

**Slider.** `τ = 3.5 + strictness`; both bands follow τ. One score unit is 0.1 cosine; a range of about ±0.5
covers the whole useful plateau. In blocklist-only mode the same τ applies to the block list.

## 12. What each component is worth (ablations on the final pipeline)

Macro F1 at the fixed threshold, change against the final pipeline; "mean" is over the four tiers; cv = cvMacroF1
averaged over all 462 balanced topic splits. The two calibration rows get the threshold that is best for them.

| removed | card | card+channel | watch | watch+transcript | mean F1 | mean cv | persona acc | unknown-topic mean F1 |
|---|---|---|---|---|---|---|---|---|
| (final) | 79.9 | 84.0 | 86.0 | 88.7 | 84.6 | 83.8 | 97.4 | 80.0 |
| ceiling | −0.7 | −2.1 | −0.6 | −2.5 | −1.5 | −2.4 | 0.0 | −2.1 |
| crowd | −1.4 | −0.7 | −1.2 | −3.3 | −1.7 | −1.6 | −0.1 | −3.1 |
| both (raw cosine) | −2.6 | −3.3 | −1.9 | −3.5 | −2.8 | −3.2 | −0.3 | −2.6 |
| lexicon terms | −3.7 | −2.3 | −3.6 | −4.2 | −3.4 | −3.5 | −0.4 | 0 |
| knowledge-base terms | −1.4 | +0.4 | −0.1 | −1.7 | −0.7 | −0.9 | +0.1 | 0 |
| all terms | −5.2 | −2.6 | −3.4 | −6.3 | −4.4 | −3.8 | −0.4 | 0 |
| plural fold | −1.2 | −0.5 | −0.2 | −0.9 | −0.7 | −1.0 | 0.0 | 0 |
| detail text | 0 | 0 | −6.2 | −5.9 | −3.0 | −2.9 | −0.4 | −3.7 |
| description fallback | 0 | 0 | −0.5 | −0.8 | −0.3 | −0.4 | 0.0 | −0.5 |
| channel close call | 0 | −4.1 | 0 | 0 | −1.0 | −1.1 | −0.1 | −1.6 |
| transcript close call | 0 | 0 | 0 | −2.7 | −0.7 | −0.7 | −0.2 | −0.1 |

Kept although under 1.5 points on the mean, and why:

- **Knowledge-base terms** (−0.7 mean, −1.4 on cards, +1.3 mAP): the only source of terms outside the 42 lexicon entries.
  On the eleven development phrasings it touches it is worth +4.6 F1 on cards on average (eating shows 11 → 54, software
  development 36 → 46, mukbang 58 → 67; but learn Mandarin 97 → 91, tech news 75 → 71) and nothing once tags are
  available. It is the weakest kept component and the first to cut.
- **Plural fold** (−0.7): one line, one development phrasing ("eating shows"); kept for coverage, not accuracy.
- **Description fallback** (−0.3 mean): −0.5 to −1.2 F1 on both watch tiers in both the known and the unknown regime,
  and 1.7 to 2.9 points more wrongly hidden without it. It is the only watch-page evidence for videos without tags.

Channel close call per tier: +4.1 F1, +4.5 cv, +0.3 persona accuracy; positive for every phrasing index (+3.1 / +4.1 / +5.2)
and for the topics of both persona halves (+5.6 / +2.6); wrongly hidden 19.5 → 10.7.
Transcript close call per tier: +2.7 F1, +2.8 cv, +0.6 persona accuracy; phrasing index +3.3 / +3.1 / +1.6;
halves +3.6 / +1.8; with unknown topics only +0.3.

Resolution rule at τ = 3.5 (personas with both lists, accuracy / wrongly shown / wrongly hidden): final 97.4 / 0.8 / 23.5;
block list ignored 97.1 / 1.2 / 21.3; absolute veto 96.7 / 0.7 / 31.4; margin 0.25 97.2 / 0.8 / 25.5; shipping rule 97.0 / 0.8 / 27.5.

## 13. What was tried and dropped (same table, alternative swapped in)

| alternative | mean F1 | mean cv | verdict |
|---|---|---|---|
| fields track's four watch texts (category, tags + hashtags, description, handicap 0.25) | −0.2 | −0.2 | two more embeddings and a handicap for nothing |
| one merged "tags. description" text | −0.5 | −0.9 | worse than tags alone: the description dilutes the tags |
| description instead of tags | −1.3 | −1.5 | tags are the field that matters |
| hashtags appended to the tag list | +0.2 | +0.2 | noise; needs a camel-case splitter |
| knowledge-base terms as "<phrase>: <term>" | +0.1 | +0.1 | no gain once anchors have ceilings (+0.7 with the lexicon removed) |
| all 12 knowledge-base terms | −0.8 | −0.8 | inflates termed topics against bare ones |
| per-topic correction for term inflation (three variants) | −0.5 to +0.1 | | does not earn a component |
| nearest-neighbour knowledge-base match | not built | | verdict of the topics track |
| 510 crowd vectors instead of 1,530 (own best threshold) | −0.7 | −0.8 | keep the full set (still one asset) |
| channel band 2.5 | +0.2 | +0.2 | 80% of decisions would fetch instead of 17% |
| channel profile from the best single upload | −0.4 | 0.0 | −1.6 on its tier |
| transcript in two 600-character chunks (centroid), 50-distinct-word filter | −0.3 on its tier | −0.1 on its tier | one embedding and no filter is at least as good |
| transcript weight ½, band 1.0 | −0.2, 0.0 | | |
| comments (top 3 of the first 12, averaged in or rescue-only, in the watch band; nine variants) | −2.5 to 0.0 on watch+comments, −4.0 to 0.0 on watch+all | at best +2.0 without the transcript, +0.2 with it | nothing at the fixed threshold, persona accuracy −0.4 to +0.4; the +1.5 required is not there once the transcript is in; not shipped |
| adaptive scores, title-anchored votes | not built | | verdicts of their tracks |

## 14. Unknown topics

Every lexicon and knowledge-base entry that any phrasing of the evaluated topics matches is removed (also from the
crowd vectors), so every topic is a bare name:

| tier | mAP | cvMacroF1 (harness / all splits) | F1 at τ=3.5 | persona acc | wrongly shown | wrongly hidden |
|---|---|---|---|---|---|---|
| card | 85.7 | 73.5 / 73.8 | 74.6 | 96.2 | 5.6 | 26.6 |
| card+channel | 86.9 | 80.4 / 80.1 | 81.0 | 96.9 | 4.8 | 17.2 |
| watch | 91.1 | 82.2 / 80.6 | 82.1 | 97.1 | 3.9 | 14.2 |
| watch+transcript | 90.9 | 82.4 / 82.5 | 82.4 | 97.5 | 4.1 | 17.0 |

Bare-name topics score lower as a whole: their own best threshold is 3.1 to 3.6 instead of 3.4 to 3.7. At the shared 3.5
they lose 1.4 F1 against their own optimum on cards, 1.0 on watch+transcript and nothing on the other two tiers.

## 15. Known limits

- Topics with terms and bare-name topics are not on exactly the same scale (null card scores differ by about 0.3 at
  the threshold with six terms). The default threshold is a compromise; a persona that allows a termed topic and blocks
  a bare one gives the allow topic that head start.
- The transcript rule works at τ ≤ 3.5. At 3.6 it still helps known topics (+1.9) but costs unknown ones 1.9 F1,
  because transcripts score lower than page texts; adding 0.3 to `t` re-centres it there (one more constant, not shipped).
- In blocklist-only mode the channel lift also lifts block topics: on the two blocklist-only personas it caught about one
  more blocked video for every two it wrongly hid (accuracy −0.2 and −1.6). The extension may skip the channel request
  when the "Show me" list is empty.
- The channel profile repeats the title scorer's sibling confusions (a Spanish-lessons channel lifts Mandarin topics).
- The development corpus has about 6% on-topic videos per topic. A real feed has far fewer, which favours a stricter
  threshold than 3.5; persona accuracy on the development split keeps rising until 3.7.
- No transcript filter: a caption track of a few words is still averaged in (it helped slightly on the development split).
- Reaching the transcript from the extension was not tested by any track.
