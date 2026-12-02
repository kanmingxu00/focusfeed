# errors track: what the baseline gets wrong and the cheapest fixes

Development split only (215 videos, 12 topics x 3 phrasings). Every number is reproducible with the scripts listed at the end.

## Recommendation

Keep the shipping scorer and add two small things (`best.mjs`):

1. **KB fallback for related terms.** When the starter lexicon has no entry for what the user typed, look the phrase up in the knowledge base (max cosine over each topic's name and aliases, accept at >= 0.8) and use that topic's `terms` exactly as lexicon terms are used today. Lexicon keeps priority.
2. **Channel prior for close calls.** Score the channel's other recent uploads (RSS: title + first 300 characters of description) with the same topic model, take the median, and let it lift the video: `final = max(own, 0.5*own + 0.5*median)`.

| | tier | mAP | macroF1 | cvMacroF1 | oracleF1 | persona acc | wrongly shown | wrongly hidden |
|---|---|---|---|---|---|---|---|---|
| baseline | card | 87.0 | 76.9 | 73.8 | 86.4 | 96.5 | 6.1 | 22.7 |
| KB fallback only | card | 88.3 | 78.1 | 77.8 | 86.5 | 96.5 | 5.7 | 22.6 |
| channel prior only | card+channel | 89.4 | 78.2 | 76.4 | 88.6 | 96.6 | 6.0 | 20.2 |
| **both (best.mjs)** | card+channel | **90.6** | **80.6** | **80.5** | 88.5 | **96.9** | **5.4** | **19.3** |
| baseline | watch | 91.6 | 78.8 | 74.9 | 90.4 | 96.7 | 6.2 | 14.0 |
| KB fallback only | watch | 92.8 | 82.2 | 81.3 | 91.2 | 97.2 | 4.9 | 15.1 |
| channel prior only | watch+channel | 92.0 | 79.6 | 77.5 | 90.5 | 96.8 | 6.0 | 14.5 |
| **both (best.mjs)** | watch+channel | **93.1** | **83.4** | **82.0** | 91.1 | **97.6** | **4.3** | **12.8** |

Raw error counts (video x phrasing, each scorer at its own best threshold): card 188 -> 167 (-11%), watch 192 -> 139 (-28%). Persona-level wrong decisions: card 354 -> 315, watch 332 -> 246. Persona accuracy improves in both persona halves at both tiers (A 96.5 -> 96.7, B 96.5 -> 97.1 on cards; A 96.6 -> 97.5, B 96.9 -> 97.6 on watch pages).

**How much to trust it.** Honest reading of the two parts:

- The KB fallback alone is **a wash on feed cards**: 188 -> 184 errors, persona accuracy unchanged (half A -0.2, half B +0.3). The +4.0 cvMacroF1 comes from one topic (mukbang: AP 58 -> 80) lifting the global threshold. On the 16 phrasings it touches, AP rises on 6, falls on 4, is flat on 6 (mean +2.9, not significant at n = 16). It is a clear win on the watch page (192 -> 156 errors, persona +0.5).
- The channel prior is the part that helps on cards, and it helps the phrasings the lexicon already covers (mean AP 91.5 -> 94.4), which the KB fallback cannot.
- Neither part touches the largest group of wrongly shown videos (sibling topics). I found no cheap fix for that; see "What did not work".

## Error taxonomy of the baseline

Counted per video x phrasing at the baseline's best global threshold (card tau 2.67, watch tau 2.80). `taxonomy.mjs` prints all of it; `--list` adds the videos.

### Wrongly hidden: card 129, watch 93

| cause (mechanical rule) | card | watch | example |
|---|---|---|---|
| **A1. Phrasing not understood, and it has no lexicon terms.** The same video is shown under another phrasing of the same topic. | 55 (43%) | 60 (65%) | "ASMR MUKBANG \| Fried Chicken, Triple Cheeseburger" hidden for *eating shows*; "Tech Slides as Nvidia, AI Risks Take Center Stage - Bloomberg Tech" hidden for *tech commentary* |
| A2. Phrasing-specific although it has lexicon terms | 5 (4%) | 6 (6%) | "This Amp Tries The Impossible - Paul Davids" hidden for *guitar lessons* |
| **B. Title has no topical words.** Hidden under every phrasing on the card, found on the watch page. | 42 (33%) | - | "This Comeback Should Have Been Impossible - JxmyHighroller", "How to Use a Talk Box - JustinGuitar", "Rust in 100 Seconds - Fireship" |
| **C. Nothing says it.** Hidden under every phrasing at both tiers. | 27 (21%) | 27 (29%) | "Why Xbox is Dying - ColdFusion", "Scaling Slop - The PrimeTime", "KOREAN FIRE NOODLE CHALLENGE! w/ our DAD" |

Overlapping views of the same errors:

- 94 of 129 (73%) on cards and 81 of 93 (87%) on watch pages fall under a phrasing with **no lexicon terms**. Nine phrasings hold 84 of the 129: tech commentary 17, eating shows 15, tech industry drama 12, mukbang 9, tech news 8, index fund investing 7, software development 6, scalable backend systems 5, coding 5.
- 37 (29%) are in **tech-news**, a genre topic (news / drama / commentary) whose titles are clickbait and whose subject can be anything. Its best phrasing reaches F1 69; "tech commentary" reaches 11.
- 26 (20%) name an **entity the model cannot connect to the topic** (Rust, React, Python for programming; talk box for guitar; XRP for bitcoin).
- 13 (10%) are **debatable**: the phrasing is narrower than the labelling definition ("index fund investing" vs budgeting and Roth IRA videos; "bitcoin" vs XRP and altcoin videos; "NBA" vs a coaching drill).
- Non-English: none in this corpus. Misleading channel name: one case (below).

### Wrongly shown: card 59, watch 99

| cause | card | watch | example |
|---|---|---|---|
| **S. Sibling topic** | 46 (78%) | 79 (80%) | "Learn Spanish in 10 Minutes" shown for *learn Mandarin*; "Best 10 Altcoins To Invest In For 2027" shown for *investing*; "ASMR MUKBANG" shown for *cooking* |
| F. Unrelated topic sharing a format word (learn / lesson / tutorial / beginners) | 7 (12%) | 10 (10%) | "Guitar Lesson 1 - Absolute Beginner?" shown for *programming tutorials* |
| X. Lexical coincidence, misleading person or channel name, distractor | 6 (10%) | 10 (10%) | "Yuja Wang: Chopin Piano Concerto - Peter Chen 2.0" shown for *mandarin chinese lessons*; "I Cook Dinner But My Budget Doubles Every Day" shown for *personal finance*; "$250,000 Hunger Games In Real Life" shown for *food challenges* |

Sibling pairs on cards: learn-chinese <-> learn-spanish 21, crypto <-> personal-finance 11, cooking <-> mukbang 7, programming/system-design <-> tech-news 5, guitar <-> piano 2. On watch pages the description adds topical noise: 31, 24, 10, 12, 2.

These are **calibration errors more than ranking errors**: 69% (card) and 62% (watch) of the wrongly shown sit within 0.5 of the threshold, and learn-chinese / learn-spanish have AP 99.9-100. Positives of concrete topics score z = 4-6, positives of abstract ones z = 1-3 (`dist.mjs`); the one global threshold that keeps abstract topics alive is too low for concrete ones. Only 4 (card) and 5 (watch) of the wrongly shown are videos that belong to none of the twelve topics, but about five in six corpus videos were collected for one of the twelve, so that share will be higher in a real feed.

### What the user experiences (`persona-causes.mjs`)

| persona-level wrong decisions | card (354) | watch (332) |
|---|---|---|
| allow topic missed the video | 194 (55%) | 108 (33%) |
| block topic missed the video (blocklist-only personas) | 82 (23%) | 71 (21%) |
| block topic missed, video also matched an allow topic | 8 | 19 |
| allow topic matched a video it should not | 59 (17%) | 113 (34%) |
| block topic fired on an allowed video | 11 | 21 |

On feed cards **80% of what users see wrong is a recall failure** of either list. The 6.1% "wrongly shown" headline is almost entirely blocklist-only personas letting 33-58% of blocked videos through because tech news and mukbang are not detected; with an allow list the rate is 0-4%. The blacklist over-reaching onto allowed videos is negligible (2-4 cases with an allow list).

## The two fixes

### 1. KB fallback (targets A1)

`lexiconTerms(phrase) ?? kbTerms(phrase) ?? none`. 16 of the 21 phrasings without lexicon terms find a KB topic at >= 0.8.

- Fixes 13 of 55 A1 errors on cards and 19 of 60 on watch pages. Per phrasing AP (card): eating shows 48 -> 81, mukbang 59 -> 79, food challenges 68 -> 80, tech news 82 -> 88, NBA 88 -> 93, crypto trading 95 -> 98.
- Hurts where KB terms are generic vocabulary rather than members of the topic: *software development* 69 -> 52 (KB "programming" terms are "source code, technical debt, tech stack", which pull in tech-news videos), *bitcoin* 97 -> 92, *tech industry drama* 72 -> 67, *programming tutorials* 70 -> 66.
- Threshold 0.8: every development match at or above it is the right topic; the one wrong match ("tech commentary" -> "commentary channels") is at 0.75. Results are identical within noise from 0.6 to 0.8 (cvMacroF1 77.8 / 77.8 / 77.8 on cards).
- Terms only. Adding the KB example titles, or the aliases, or using the KB for topics the lexicon already covers, does not help (table below).

### 2. Channel prior (targets B)

- With both fixes, 8 of 42 B errors are fixed (4 with the KB fallback alone) and 4 of 5 A2 (0 alone). basketball AP 94 -> 100, guitar 93 -> 99, guitar lessons 88 -> 96, coding 66 -> 72.
- Reading uploads by title only is weaker on cards (cvMacroF1 79.4 vs 80.5, persona 96.7 vs 96.9): channels with opaque titles have opaque titles everywhere; the descriptions carry the words.
- Median. The 75th percentile ranks better (mAP 91.7 / 94.0) but shows more wrong videos (persona 96.6 / 96.8, wrongly shown 6.3) because one quarter of a mixed channel is enough to lift everything on it.
- Weight 0.5, not tuned. Persona accuracy at weight 0.25 / 0.5 / 0.75 / 1: cards 96.6 / 96.9 / 97.1 / 97.1, watch pages 97.4 / 97.6 / 97.6 / 97.1. Anything from 0.5 to 0.75 is fine; 1 (the channel overrides the video) starts to hurt on the watch page.
- It can only raise a score. At 0.5 the lift is often too small for a truly opaque title: "This Comeback Should Have Been Impossible - JxmyHighroller" goes from 0.0 to 1.7 against a channel typical of 3.4 and a threshold of 3.1.
- It lifts sibling channels as well: a Spanish-lessons channel has a typical *learn Mandarin* score of 3.5, so its uploads are nudged up, not down. It cannot fix channels that mix topics (Fireship, The PrimeTime) or one-off uploads.

## What did not work

All at card / watch, same harness. Reference: baseline cvMacroF1 73.8 / 74.9, persona accuracy 96.5 / 96.7.

| idea | cvMacroF1 | persona acc | why |
|---|---|---|---|
| KB terms replace the lexicon for every topic | 75.1 / 79.5 | 95.8 / 96.0 | Entity terms match by accident: "Lang Lang" pulls "15 hours of Spanish **Lang**uage practice" into *piano*; "sustain pedal technique" pulls guitar pedal videos. +21 wrongly shown for piano alone. |
| KB terms + examples replace the lexicon, KB background | 76.9 / 79.6 | 96.3 / 96.4 | Same; wrongly hidden rises to 24.6 / 20.5. |
| Lexicon and KB terms together for every topic | 77.2 / 81.5 | 96.5 / 96.8 | No better than fallback-only, wrongly hidden 24.9 / 18.0. |
| KB aliases as extra *name* anchors (canonicalise the phrasing) | 70.7 / 77.5 | 96.3 / 96.5 | Loose aliases ("piano music", "coding") act as loose names; mAP falls to 85.7. |
| One profile vector (centroid of the KB topic) instead of separate terms | 77.3 / 80.0 | 96.2 / 96.5 | Robust to accidents but blurs; wrongly hidden 25.2 / 18.6. |
| Positive-side calibration: divide by the score of the KB example titles | 74.3 / 74.2 | 94.3 / 94.0 | KB examples are written to be diverse, real titles say "Learn Chinese"; the estimated positive level is unrelated to the real one (piano 2.3 vs 5.2). Wrongly hidden 32.7. |
| Remove the contrast penalty | 74.8 / 75.9 | 96.1 / 96.5 | mAP falls 1.0 / 0.5, wrongly shown rises to 7.1 / 6.7. The penalty is worth keeping. |
| Top-2 mean of terms instead of the best term | 73.4 / 74.0 | 96.3 / 96.5 | |
| Nearest prototype on raw cosine, z-normalised per topic | 73.0 / 74.5 | 95.8 / 96.0 | The name/term blend matters; mAP 83.0. |
| Channel name embedded as its own text | 67.3 / 71.9 | 95.7 / 96.1 | Short names are noise. Clearly harmful. |
| Watch page: cap how far the description may lift the title score | 78.9 vs 81.1 | 96.8 vs 97.0 | Max over the two texts stays best (measured on the fallback scorer, watch only). |
| **Rival margin** against the nearest other KB topic (`rival-explore.mjs`) | not built | | The margin by which a rival beats the user's topic does not separate siblings from sub-topics: look-alike negatives have median margin 0.19, programming positives 0.38 ("Rust" beats "programming" on "Rust for Dummies"). Any threshold that removes Spanish from Mandarin removes every programming tutorial. Name similarity, centroid similarity and coverage ratios (`kb-relations.mjs`) all fail the same way: programming -> React 0.35, learn Chinese -> learn Spanish 0.46, cooking -> mukbang 0.65. |

The last row is the real finding about sibling confusion: **the embedding cannot tell a sibling from a child, so no competing-label scheme is safe without a hierarchy.** An oracle check (`oracle-children.mjs`, hand-written child list, not shippable) shows what the hierarchy would be worth: giving *programming* the names of its KB children (Python, Rust, React, ...) as terms takes its card AP from 68 to 98 and persona wrongly hidden from 22.7 to 19.2. A `parent` field in `kb.json` would enable both that and a safe rival margin. I did not build it.

## Remaining failures of best.mjs (real titles)

`remaining.mjs card+channel --list` prints all 167 with their debug labels (109 hidden, 58 shown); watch+channel has 139 (95 hidden, 44 shown).

- tech-news stays at F1 44. *tech commentary* (no KB match) hides all 18 positives: "Why Xbox is Dying - ColdFusion" (-0.8), "The Real Reason NVIDIA's Board Folded - ColdFusion", "Scaling Slop - The PrimeTime", "Is it finally over? - TechLinked".
- 23 language-sibling cases remain on cards: "Learn Spanish in 10 Minutes - ALL the Basics You Need" shown for *learn Mandarin* at 3.6, label "via Taiwanese Mandarin (kb:learn Chinese)".
- "Index Fund Investing 101: The Complete Course" shown for *bitcoin* "via Bitcoin ETF" and for *crypto trading* "via MetaMask wallet"; "Meals So Easy A College Student Could Make It" shown for *eating shows* "via eat with me".
- New with the KB fallback: "Is it finally over? - TechLinked" shown for *software development* "via tech stack"; "The EASY Fix for 90% of Strumming Problems! - JustinGuitar" shown for it "via debugging".
- New because the global threshold moved from 2.67 to 3.07: "Spaghetti Cacio e Pepe - Chef in Rome shares easy Pasta Recipe" hidden for all three cooking phrasings at 2.7-2.9.
- "Rust in 100 Seconds - Fireship" still hidden for every programming phrasing on cards (-0.8 to 0.7); "How to Use a Talk Box - JustinGuitar" still hidden at 1.9 despite a channel typical of 4.7.

## Labels I would question (none changed)

Few, and none changes a conclusion.

| videoId | title | label | I would say | why |
|---|---|---|---|---|
| Jatwf_XOncE | 17 million lines of AI slop just cracked a 167-year-old math problem... (Fireship) | tech-news: borderline | yes | Same news-commentary format as Me_NU5PI8Vk and sPGzM3ktJVE from the same channel, both labelled yes. |
| fyTxwIa-1U0 | Session Vs JWT: The Differences You May Not Know! (ByteByteGo) | system-design: yes | borderline | A web authentication concept, not architecture at scale. |
| IHqPcDaMtFg | Why Big Tech Is Incompatible with Democracy (TED) | tech-news: yes | borderline | A policy essay, not industry news or drama. |
| 3I-xv56cBUY | Life Lessons From Big Tech Workers Who Got Laid Off (Business Insider) | tech-news: yes | borderline | Human-interest career piece. |
| rnJrc1QOFME | AI will not replace elite engineers (Hussein Nasser) | tech-news: no | borderline | Opinion on AI and jobs; the sibling upload -T39cM3LPk0 is tech-news borderline. |

Not label errors but phrasing-versus-definition mismatches that cost 13 "misses": budgeting and IRA videos (OdYxJBuglhs, pN8ofg8AwPk, 4Eh8QLcB1UQ, CuOzEX_Nck8, l9TMesiI7SE, 3u-mP3C26mg) are personal-finance positives scored under "index fund investing"; XRP and altcoin videos (gTOZgaXH0n8, ztZ3-6Ssz8E, Qlsr1DlB05Q) under "bitcoin"; altcoin picks (bqUMSTtMLE8, Qlsr1DlB05Q) are personal-finance negatives under "investing".

## Open risks

- **The KB fallback gain rests on one topic.** If held-out phrasings are self-explanatory names, expect it to be neutral on cards; if the KB's terms for a broad topic are generic vocabulary, expect a small loss (software development -17 AP).
- **The KB may be tuned to these topics.** Its aliases contain "eating show" and "scalable system architecture", its terms contain "Zach Choi", "Matt Stonie", "TechLinked". Coverage of held-out phrasings is unknown.
- **The lexicon covers 15 of 36 development phrasings.** The fallback's scope on other topics depends on how many phrasings the lexicon misses there.
- **Channel prior and mixed channels.** A programming video on a mostly-news channel gets no lift and a news video on a mostly-programming channel gets one. The median limits this; it does not remove it. The eval applies the prior to every video; the product should fetch the feed only for scores near the threshold, which I did not simulate.
- **Corpus composition.** 84% of the videos belong to one of the twelve topics, so sibling confusion is over-represented and "random feed junk" under-represented relative to a real home feed.
- **Thresholds move.** Best global threshold goes from 2.67 to 3.03 (card), 3.07 (card+channel) and from 2.80 to 3.45 (watch+channel); the strictness slider default has to move with it.

## Cost in the product

- KB fallback: once per topic, one nearest-neighbour search over 8,549 precomputed name/alias vectors (3.3 MB as int8, or a background pass at install) and 12 term vectors (precomputed or embedded once, inside the 40-anchor budget). Per card: no extra embedding, at most 12 extra dot products per text.
- Channel prior: one RSS request per channel (33 KB, cacheable for days) and up to 30 embeddings per channel once (15 uploads x 2 texts); afterwards free for every card of that channel.

## Files

| file | what it does |
|---|---|
| `best.mjs` | recommended scorer; prints the report table (`--per-topic` for topics) |
| `taxonomy.mjs` | the error taxonomy above (`--list` for videos) |
| `dump-errors.mjs` | every baseline error with name / term / penalty diagnostics (`card\|watch --list`) |
| `dist.mjs` | per-phrasing score distributions and own-best thresholds (calibration) |
| `persona-causes.mjs`, `personas-table.mjs`, `halves.mjs` | persona-level causes, per-persona table, per-half consistency |
| `fix-coverage.mjs`, `per-phrasing.mjs`, `ablate-best.mjs`, `remaining.mjs` | which error groups best.mjs fixes and breaks; AP per phrasing; ablations (`--weights`); what is still wrong, with debug labels |
| `scorer.mjs`, `run-variants.mjs` | configurable research scorer and the variant sets behind "What did not work" (`anchors`, `formula`, `pos`, `canon`, `raw`, `fallback`, `profile`, `channel --channel`, `meta --watch`, `h1`) |
| `rival-explore.mjs`, `kb-relations.mjs`, `kb-neighbours.mjs`, `oracle-children.mjs` | the rival-margin analysis and the hierarchy oracle |
| `make-snapshot.mjs`, `shipping-snapshot.json` | copy of the shipping lexicon and reference corpus, so best.mjs imports nothing from `src/` |
