# Evaluation harness

Measures how well a scoring approach decides "does this video belong to this topic?" on real YouTube videos,
using the exact embedding model the extension ships (quantized all-MiniLM-L6-v2).

## Data

`eval/corpus/dev.jsonl` — real videos, each with every signal the extension could see and topic labels (three AI labellers, majority vote; see the main README):

| field | meaning |
| --- | --- |
| `videoId`, `title`, `channel`, `channelId`, `handle` | basics |
| `category` | YouTube's own category ("Education", "Gaming", …) |
| `tags`, `description`, `chapters`, `hashtags`, `richMetadata` | watch-page metadata (`richMetadata` is the game/music box) |
| `comments` | up to 20 top comments `{ text, likes }` |
| `transcript` | first 6,000 characters of the transcript (`''` when there is none) |
| `search.snippet` | the description snippet YouTube shows on a search result |
| `labels` | `{ topicKey: 'yes' \| 'borderline' }`; a missing key means "no" |

`eval/corpus/channels.dev.json` — per channel, its latest ~15 uploads (title + description) from the public RSS feed.
`eval/topics.json` — the topics, three ways a user might type each (`phrasings`), and the labelling definition.
`kb/kb.json` — a static knowledge base of 1,530 topics `{ name, aliases, terms, examples, domain }` the product can ship.

The held-out topics are listed in `eval/topics.json`, but their videos and labels are kept outside the repository and are
only read by the final exam (`FOCUSFEED_HOLDOUT_DIR`). The corpus itself is not published: it is YouTube content.

The shipped engine follows `eval/experiments/integrate-robustness/PIPELINE.md`. The `verify/` folders under
`eval/experiments/` keep the raw outputs of the independent checks as evidence; they are not inputs to anything.

## Tiers: what the extension can see, and what it costs

Always read a video through `fieldsFor(video, tier, channels)`; it returns only what that tier may use.

| tier | fields | cost in the product |
| --- | --- | --- |
| `card` | title, channel | free (feed cards) |
| `card+snippet` | + snippet | free (search results only) |
| `card+channel` | + channelRecent, channelSelf | one 33 KB request per channel, cacheable for days |
| `watch` | + description, tags, category, chapters, hashtags, rich, lengthSeconds | free (already in the watch page) |
| `watch+comments` | + comments | one extra request per watched video |
| `watch+channel` | + channelRecent | as above |
| `watch+transcript` | + transcript | one extra request per watched video, ~10 KB per minute of video |
| `watch+all` | everything | |

## Writing an experiment

```js
import { fieldsFor } from '../../lib/data.mjs';
import { E, dot, embedAll, centroid, mean, stddev } from '../../lib/embed.mjs';
import { report, printPerTopic, loadKB } from '../../lib/run.mjs';

async function makeScorer({ videos, phrases, tier, channels, kb }) {
  // 1. build the texts you need, 2. await embedAll(texts), 3. return a synchronous scorer
  return (video, phrase) => number; // higher = more related; must be comparable across topics
}
const results = await report('my idea', makeScorer, { tiers: ['card', 'watch'] });
printPerTopic(results[0]);
```

Run from the project root: `node eval/experiments/<your-dir>/<file>.mjs`. See `eval/experiments/example/raw-cosine.mjs`
and `eval/lib/baseline.mjs` (the first version's scorer, the reference point: `node eval/baseline.mjs --per-topic`).

`report()` options: `tiers`, `resolve` (a whitelist/blacklist rule `({ allow: number[], block: number[] }, params) => boolean`),
`grid` (parameter candidates for that rule), `params` (fixed parameters instead of tuning).

## Metrics

Scorer quality (topic membership over every video × topic × phrasing; borderline labels ignored):

- `mAP` — ranking quality, threshold-free.
- `macroF1` — mean per-topic F1 at the single best global threshold.
- `cvMacroF1` — **headline**: threshold chosen on half of the topics, applied to the other half, both ways.
- `oracleF1` — per-topic best thresholds; the gap to `macroF1` is miscalibration across topics.

Persona quality (what a user experiences; whitelist + blacklist; parameters tuned on one half of the personas and tested on the other):

- `persona acc`, `wrongly shown` (should be hidden but shown), `wrongly hidden` (should be shown but hidden).

## Rules for experiments

- Never use `labels`, `sourceKind` or `split` inside a scorer. Labels are for measuring only.
- Do not calibrate on the evaluation videos themselves, except in a variant explicitly named "online" (the product could keep
  running statistics of the unlabeled videos a user sees, but must also work on a cold start).
- Stay within what the browser can afford: a few embeddings per card, a dozen per watch page, up to ~40 anchors per topic (once).
- Embeddings are cached on disk (`eval/cache`); `embedAll` is cheap for texts already seen.
