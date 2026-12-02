# FocusFeed scoring pipeline — robustness integration

Porting specification. Reference implementation: `final.mjs` in this directory (`makeScorer`, `resolve`, `PARAMS`).
Everything below can be implemented in TypeScript without reading it.

Design rule used throughout: **optional evidence may only act when it is present and inside a stated band, and is
exactly neutral otherwise.** Missing tags, description, category, channel feed, transcript, lexicon entry or
knowledge-base entry each leave the score exactly as it would be without that component.

---

## 1. What ships

| asset | content | size | used for |
|---|---|---|---|
| lexicon | today's `src/engine/lexicon.ts`, unchanged (42 entries) | as today | term anchors, first choice |
| reference titles | today's 123 titles (`reference-corpus.ts`), unchanged | 123 embeddings at install, or 185 KB as float32 | per-anchor ceiling; crowd floor |
| knowledge base text | `kb.json` reduced to `name`, `aliases`, `terms` (1,530 entries, 8,549 labels) | about 500 KB | exact topic lookup |
| knowledge-base **name** vectors | 1,530 × 384, int8 per vector (scale = max abs value / 127) | 574 KB + 6 KB of scales | crowd of a text |
| `CROWD_FLOOR` | one number, **0.3725** for the shipped knowledge base | — | crowd floor |

Not shipped (all tried by a track and dropped here): knowledge-base example titles, signature vectors, alias vectors,
any per-topic or per-field weight, any statistic of the user's feed.

`CROWD_FLOOR` is the 25th percentile (linear interpolation: position `0.25·(n−1)` in the ascending list) of
`crowd(title)` over the 123 reference titles. It depends on the knowledge base, so **recompute it in the build whenever
`kb.json` changes** and ship the number. int8 name vectors give the same decisions as float32 (0.0 points difference
on every metric).

## 2. Text recipes

`clean(s)` = collapse every whitespace run to one space, trim.

**Card text** (the only text of a feed card; reused on the watch page)

    T0 = clean(title) + " — " + clean(channel)          (clean(title) alone when there is no channel name)

**Watch-only texts**, each omitted when its field is empty:

    T1 = clean(category) + ": " + T0                                         via "category"
    T2 = T0 + ". " + tagList                                                 via "tags"
         tagList = first 40 tags (cleaned, empties dropped) followed by the hashtags, joined with ", ";
         a hashtag has "#" removed, "_" → " ", and a space inserted at every [a-z0-9][A-Z] boundary
    T3 = T0 + ". " + clean(description).slice(0, 600).trim()                  via "description"

Nothing is stripped from the description. Chapters and the game/music box are not embedded.

**Channel upload titles** (feed-card close calls): the titles of the channel's latest uploads from its public feed,
the video itself removed (by videoId), each `clean`ed, empties dropped, exact duplicates removed, first 15 kept. Each
is embedded **alone** (no channel name, no description).

**Transcript chunks** (watch-page close calls):

    tr = clean(transcript).slice(0, 1800)
    usable iff tr is not empty and has ≥ 50 distinct words
           (lower-case, split on /[^\p{L}\p{N}]+/u, count distinct non-empty pieces)
    chunks: while rest.length > 600 { cut = rest.lastIndexOf(" ", 600); if (cut < 360) cut = 600;
                                      push rest.slice(0, cut).trim(); rest = rest.slice(cut).trim() }
            push rest if not empty; keep the first 3 chunks; drop any chunk after the first that is shorter than 200 characters
    centroid = L2-normalised mean of the chunk embeddings (each chunk embedded alone, no title)

All embeddings: the shipped quantized all-MiniLM-L6-v2, mean pooling, L2-normalised, so `cos` is a dot product.

## 3. Topic model (once per typed topic)

For a typed phrase `p`:

1. **Name anchor**: the text `p`.
2. **Term anchors**, first hit wins:
   - *Lexicon* (today's lookup, unchanged): the entry with a name equal to `clean(p).toLowerCase()`; else the entry
     owning the name with the highest cosine to `p`, if that cosine ≥ 0.85. Term texts = the entry's terms, as written.
   - *Knowledge base*, exact only: `norm(s)` = `clean(s)` lower-cased, curly apostrophe → `'`, `&` → `and`.
     `fold(s)` = `norm(s)` with one trailing `s` dropped from every word longer than 3 characters that does not end
     in `ss`. Take the first entry (file order) with a name or alias whose `norm` equals `norm(p)`; if there is none,
     the first whose `fold` equals `fold(p)`. Term texts = that entry's terms (all of them, at most 16), each as
     `"<p>: <term>"`, skipping a term whose `norm` equals `norm(p)` or repeats an earlier term. **No nearest-neighbour step.**
   - Otherwise: no term anchors (name only).
3. For every anchor `a`: `ceiling(a)` = mean of the 3 largest `cos(a, r)` over the 123 reference titles `r`.
4. `nTerms` = number of term anchors; `termPenalty = 0.105 · log2(1 + nTerms)` (0 for a name-only topic).

Cost: 1 + nTerms embeddings (1 to 17; 6.9 on average for the development phrasings), 123 dot products per anchor.

## 4. Score of one text for one topic

For a text vector `x`:

    local(a)   = cos(x, a) − 0.5 · (ceiling(a) − 0.30)
    name       = local(name anchor)
    term       = max over term anchors of local(a)
    raw        = name                                   if nTerms = 0
               = max(name, 0.6·term + 0.4·name)         otherwise
    crowd(x)   = mean of the 10 largest cos(x, n) over the 1,530 knowledge-base name vectors n
    excess(x)  = max(0, crowd(x) − CROWD_FLOOR)                         (CROWD_FLOOR = 0.3725)
    S(x)       = (raw − 0.5 · excess(x)) / 0.1 − termPenalty

`S` is "ten times an adjusted cosine": a typical topic (ceiling 0.30) and an uncrowded text get no correction at all.
`crowd(x)` and `excess(x)` depend only on the text: compute once per text and cache with its vector (1,530 dot
products). The anchor reported in the debug label is the arg-max term when the blended branch wins, else none.

## 5. Order of operations

`tau` below is the threshold in force (default **2.75**, moved by the strictness slider). Both bands are centred on it.

### Feed card

1. `card(topic) = S(T0)` for every listed topic ("Show me" and "Never show me" alike). 1 embedding.
2. **Close call**: a topic is in the channel band iff `tau − 1.0 ≤ card < tau`.
   - If at least one listed topic is in the band and the channel's feed is not cached, request it (one request per
     channel, cache the ≤ 15 title vectors and their crowd values for days).
   - For each topic **in the band** (and only those, also when the feed was already cached):

         u_i     = S(upload title i)                         for the ≤ 15 titles
         profile = mean of the 3 largest u_i − 0.5           (fewer than 3 titles: mean of all; none: no lift)
         card'   = max(card, card + 0.5 · (profile − card))

   - Topics outside the band keep `card`. A channel with no feed leaves everything unchanged.
3. Resolve (§6) with `card'`.

### Watch page

1. `page(topic) = max( S(T0), max(S(T1), S(T2), S(T3)) − 0.30 )` over the texts that exist. ≤ 3 new embeddings
   (`T0` is the card's). `page ≥ card` always. The channel lift is **not** applied on the watch page.
2. **Close call**: a topic is in the transcript band iff `|page − tau| < 0.5`.
   - If at least one listed topic is in the band, request the transcript once. If it is missing or not usable (§2),
     nothing changes.
   - For each topic in the band: `t = S(centroid)` and `page' = page + 0.5 · (t − 2.40)`.
3. Resolve (§6) with `page'`.

Comments are not used. Nothing adapts to what the user has watched.

## 6. Whitelist / blacklist resolution

`a` = highest score among "Show me" topics, `b` = highest among "Never show me" topics (−∞ if none), same scores,
same scale, same close-call treatment for both lists.

- No "Show me" topics (blocklist only): **hide iff `b ≥ tau`**.
- Otherwise: **show iff `a ≥ tau` and `a > b`**. The never-show list wins exact ties; there is no margin, no absolute
  veto and no separate block threshold.

Strictness slider `s` (0 = default, positive = stricter): `tau = 2.75 + s` in whitelist mode and `tau = 2.75 − s` in
blocklist-only mode, so that stricter always hides more (blacklist track; not re-tested here). `TR_NEUTRAL`,
`CH_BIAS` and `HANDICAP` do not move with the slider; the two bands do.

## 7. Constants and where they come from

"Null cohort" = the unlabeled development videos × 300 random knowledge-base topic names typed as topics; almost all
pairs are unrelated, no label is involved (`lab/derive.mjs`, three seeds, output in `results-derive.txt`).
"Tail gap" = mean difference at the 95th, 98th, 99th and 99.5th percentiles.

| constant | value | derivation |
|---|---|---|
| `tau` | **2.75** | Label-free: 99th percentile of the card score over the null cohort is 2.78 / 2.80 / 2.82 (1.0–1.1 % of unrelated pairs pass at 2.75). Cross-check with labels: best single threshold per tier 2.70 (card), 2.74 (card+channel), 2.75 (watch), 2.88 (watch+transcript). |
| `W` | 0.5 | Local scaling's standard weight (calibration track). Because both corrections are centred, ±30 % moves F1 by ≤ 1.6. |
| `CEILING_K`, reference set | 3, the 123 shipped titles | Calibration verifier's variant S2 (no new asset). |
| `CEILING_REF` | 0.30 | Median ceiling of the 1,530 knowledge-base topic names (centring only: fixes the scale's zero). |
| `CROWD_K` | 10 | Calibration track. 7 to 40 are within 0.7 points. |
| `CROWD_FLOOR` | 25th percentile of the reference titles' crowd = 0.3725 | New. Without the floor a text the knowledge base does not recognise gets a bonus for every topic; see §11. 17.5th to 32.5th percentile: within 1 point. |
| `HINT` | 0.6 | Today's blend weight, unchanged. |
| `TERM_LOG` | 0.105 | Label-free: on the null cohort, term anchors raise the tail of a topic's scores by 0.20 / 0.30 / 0.41 with 3 / 6 / 12 terms = 0.10–0.11 per `log2(1+n)` in three seeds. Removing exactly that puts topics with and without terms on one scale. |
| `HANDICAP` | 0.30 | Label-free: tail gap between the best watch-only text and the card text on the null cohort is 0.31–0.33. |
| `DESCRIPTION_CHARS`, `MAX_TAGS` | 600, 40 | Fields track, unchanged (not scale-dependent). |
| `CH_WEIGHT`, `CH_TOP_K`, `CH_UPLOADS` | 0.5, 3, 15 | Channel track, unchanged (a convex combination does not depend on the scale). |
| `CH_BIAS` | 0.5 | Label-free: "mean of the best 3 of 15 titles" exceeds one card score by 0.43–0.51 in the null tail. Replaces the channel track's "+0.4 on the threshold", which a shared threshold cannot afford. |
| `CH_BAND` | 1.0 | Cost choice. A card further below `tau` would need a profile ≥ 4.25, reached by under 0.2 % of unrelated profiles. Keeps about 90 % of the lift's gain (+3.1 of +3.5 F1) for 12 % of decisions (no band: 94 % of pairs would need the feed). |
| `TR_BETA` | 0.5 | Transcript track, unchanged; 0.35–0.65 within 0.3 points. |
| `TR_NEUTRAL` | 2.40 = `tau` − 0.35 | Two label-free anchors: (a) the transcript score with the same null rank as `tau` has among page scores is `tau` − 0.10 … 0.18 (upper bound: creators write pages to be on-topic, speech wanders); (b) on the unlabeled development pairs the second opinion promotes as many pairs across `tau` as it demotes at an offset of 0.35–0.40 (+34 / −36). With labels the plateau is `tau` − 0.8 … `tau` − 0.05. |
| `TR_BAND` | 0.5 | Cost choice; 0.35–1.0 give the same accuracy, 0.5 needs the transcript for 8.7 % of decisions instead of about 20 % at 1.0. |
| `TR_CHARS`, `TR_CHUNK`, min distinct words | 1800, 600, 50 | Transcript track (three chunks; two chunks are 0.0–0.9 points lower). |
| `margin` | 0 | Counted on this scale: among videos that pass the allow threshold, margin 0 makes 41 useful and 1 false veto over all ordered pairs of development topics on cards (60 / 3 on watch pages); 0.25 makes 44 / 6 (64 / 10); 0.5 makes 49 / 13 (71 / 19). Each extra useful veto costs about two false ones. |

## 8. Budget

| moment | embeddings | requests | other work |
|---|---|---|---|
| topic added or edited | 1 + number of terms (≤ 17) | none | 123 dot products per anchor |
| feed card | 1 | none | 1,530 dot products (crowd), then ≤ 17 per topic |
| card close call | ≤ 15 short titles **per channel**, once (cache vectors + crowd) | 1 channel feed (33 KB), cacheable for days | 3-of-15 mean per in-band topic |
| watch page | ≤ 3 more (3.84 texts on average including the card's) | none | — |
| watch close call | ≤ 3 chunks of ≤ 600 characters | 1 transcript | one centroid, one `S` per in-band topic |

How often (development split, default threshold): the channel band is entered by 12.1 % of video × persona decisions
(1.4–34.4 % by persona; 6.6 % of video × topic pairs) and the transcript band by 8.7 % (0.5–22.8 %; 4.9 % of pairs).
For unrelated topics (null cohort): 7.4 % of pairs per listed topic are in the channel band, 3.4 % in the transcript band.

## 9. Debug label

One line per listed topic, built from the `explain()` record `{ score, phrase, source, via, base, anchor, lifted,
profile, uploads, transcript }`:

    <score> <phrase> [<source>]: <via> <base>[ via "<anchor>"][; channel lift, profile <p> from "<title>", "<title>", "<title>"][; transcript <t> → ±<shift>]

- `source`: `lexicon: <first name of the entry>`, `kb: <entry name>` or `name only`.
- `via`: `title`, `category`, `tags` or `description` (the text that produced `base`); `anchor`: the winning term, omitted when the name won.
- The channel part appears only when the lift raised the score; the transcript part whenever a transcript was scored.

Examples (real output):

    3.17 system design [lexicon: system design]: title 2.11 via "scalability and high traffic"; channel lift, profile 4.23 from "System Design Basics: How to Architect Scalable Applications", "Microservices vs Monolith Which Architecture Should You Choose", "…"
    2.63 learn Mandarin [kb: learn Chinese]: description 2.88 via "chengyu idioms"; transcript 1.89 → −0.26
    2.97 mukbang [kb: mukbang]: title 2.97

For the decision itself: `shown: <allow label>` / `hidden: no topic reaches 2.75` / `hidden: "<block topic>" <b> ≥ "<allow topic>" <a>`.

## 10. Porting pitfalls

- The handicap applies to the best **watch-only** text, never to the card text; the bias applies to the **profile**, not to the lifted score.
- The channel band is half-open (`tau − 1 ≤ card < tau`), the transcript band is open and two-sided (`|page − tau| < 0.5`).
- Evidence is applied per topic. A cached channel feed or an already fetched transcript must not touch topics outside their band, or decisions would depend on what happened to be cached.
- The term penalty is subtracted after the division by 0.1 (it is in score units).
- `crowd` uses the name vectors only (not aliases, terms or examples) and includes the entry of the user's own topic.
- A knowledge-base term equal to the phrase is skipped; lexicon terms are embedded plain, knowledge-base terms as `"<phrase>: <term>"`.
- The transcript centroid is scored like any text: it has its own crowd.

## 11. Measured on the development split (fixed constants, nothing tuned at run time)

`node eval/experiments/integrate-robustness/final.mjs --perturb` → `results-dev.txt`.

| tier | mAP | macroF1 | cvMacroF1 (harness / all splits) | F1 at 2.75 | weakest phrasing F1 | persona acc | wrongly shown | wrongly hidden | weakest persona slice |
|---|---|---|---|---|---|---|---|---|---|
| card | 88.4 | 80.3 | 80.2 / 79.1 | 80.5 | 74.4 | 97.0 | 4.3 | 20.9 | 96.2 |
| card+channel | 89.7 | 83.7 | 83.7 / 82.5 | 83.6 | 78.4 | 97.3 | 3.8 | 16.7 | 96.6 |
| watch | 94.3 | 86.3 | 86.0 / 84.8 | 86.4 | 80.4 | 97.7 | 3.2 | 11.1 | 96.8 |
| watch+transcript = watch+all | 94.4 | 88.9 | 88.1 / 88.1 | 88.7 | 83.4 | 98.2 | 2.8 | 8.8 | 97.5 |

Today's scorer: card 87.0 / 76.9 / 73.8, persona 96.5 / 6.1 / 22.7; watch 91.6 / 78.8 / 74.9, persona 96.7 / 6.2 / 14.0.
"Weakest persona slice" = lowest accuracy among the three phrasing indexes and the two persona halves.

**Unknown topics** (every knowledge-base and lexicon entry that any evaluated phrasing matches removed; same constants):
card 84.6 mAP / 74.7 F1 at 2.75 / 96.1 accuracy; card+channel 85.9 / 78.1 / 96.5; watch 92.0 / 82.1 / 97.0;
watch+transcript 91.7 / 84.1 / 97.6. The best threshold stays at 2.68–2.82. With every entry within cosine 0.5 of any
phrasing removed (a quarter of the knowledge base): 84.3 / 75.0 / 96.0, 85.0 / 77.8 / 96.3, 91.8 / 82.2 / 96.9,
91.4 / 82.7 / 97.3.

**Constants ±30 %** (one at a time, 17 constants): worst F1 at 2.75 is 77.3 / 80.9 / 84.3 / 87.2 (card, card+channel,
watch, watch+transcript; the worst is `HINT` 0.42), worst persona accuracy 96.6 / 97.0 / 97.5 / 98.0.
Threshold ±0.15: at most −1.8 F1 and −0.4 accuracy.

**Misleading evidence**: with another channel's uploads the card falls to 79.4 F1 / 96.7 accuracy (card alone 80.5 /
97.0; without the band 76.2 / 96.0; without band and bias 72.9 / 95.1). With another video's transcript the watch
page falls to 81.9 F1 / 97.5 accuracy (watch alone 86.4 / 97.7; without the band 73.3 / 96.4). The bands were
introduced to save requests; they are also what bounds the damage.

**Ablations** (points of F1 at the fixed threshold; card / card+channel / watch / watch+transcript):

| removed | effect |
|---|---|
| all term anchors | −5.4 / −4.9 / −3.7 / −4.0 |
| knowledge-base terms (lexicon kept) | −2.5 / −2.3 / −1.1 / −0.8 |
| lexicon (knowledge base kept) | −2.7 / −1.5 / −3.1 / −2.1 |
| term offset | −1.0 / −0.8 / −2.3 / −2.8; persona accuracy −0.4 to −0.7; null false-match rate 1.0 % → 2.3 % |
| local scaling (back to z-score + contrast, own best threshold) | −1.8 / −2.6 / −2.6 / −3.6 |
| ceiling term (own threshold) | −1.7 / −2.7 / −3.3 / −2.3 |
| crowd term (own threshold) | −0.8 / −0.9 / −1.9 / −1.3 |
| crowd floor | +0.7 / +1.1 / +0.1 / +0.2 here; −1.8 watch F1 with a quarter of the knowledge base missing; null false-match rate 1.03 % → 1.23 % |
| tags text / description text / category text | watch −2.4 / −1.4 / −0.2 (category: +18 F1 at 2.75 on eight broad pseudo-topics built from unions of labels, e.g. "sports" 32 → 93, "technology" 42 → 68) |
| watch handicap | watch −1.5, persona −0.5; null false-match rate 1.4 % → 2.1 % |
| channel lift | card+channel −3.2, weakest phrasing −4.0 |
| channel bias | +1.2 here; null false-match rate 1.12 % → 1.37 % (card alone 1.03 %); worse with a misleading feed |
| transcript second opinion | −2.3, weakest phrasing −3.0, persona −0.4 |
| margin 0 → 0.25 | 0.0 F1, −0.1 weakest persona slice |

**Dropped**: comments (rescue rule re-derived on this scale: +1.2 F1 on the watch page, +0.3 once the transcript is
used, +0.1 persona accuracy: under the +1.5 bar); adaptive scoring; knowledge-base nearest-neighbour matching; a
per-topic drift correction measured on the reference titles (−3 F1); a crowd neighbourhood of 40 (no better once the
crowd is centred); the channel lift on the watch page (+0.5 to +0.9 F1, within noise, −0.7 to −1.1 with a wrong
feed); blacklist margin; fusion votes.

**Known weak spots**: "tech news"-style genre topics (F1 57–59 in every tier, 26–33 for the phrasing "tech commentary");
broad one-word topics ("music", "food") rank well (AP 80 on cards, 85 on watch pages over ten pseudo-topics) but need a
threshold about 0.9 lower (today's scorer: 1.8 lower on its own scale; F1 at the default threshold 45 / 62 here, 47 / 52 today); three robustness devices (crowd floor, channel bias, band) cost about one
F1 point each on this topic-dense corpus in exchange for the null-cohort and missing-knowledge-base behaviour above.

## 12. Files

- `final.mjs` — reference implementation and report (`--split holdout` is passed through to `report()`; `--quick` skips the ablations; `--perturb` adds the ±30 % table). Uses only `eval/lib`, the lexicon, the reference titles and `kb/kb.json`.
- `results-dev.txt` — its output on the development split. `results-derive.txt` — output of `lab/derive.mjs` for three seeds.
- `lab/derive.mjs` — the label-free derivations of §7. `lab/port-check.mjs` — a second implementation written from this
  document only; it reproduces all 38,700 development scores of `final.mjs` (five tiers) to within 1.2e-7.
- `lab/x01 … x21` — the exploration behind the choices (x01–x12 use the earlier, uncentred `lab/engine.mjs`: lab score = final score + 0.6375).
