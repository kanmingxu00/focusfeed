/**
 * Track "fields": which watch-page fields to embed, and how.
 *
 * Recommended recipe (at most 4 embeddings per watch page; the first is the feed card's and can be reused):
 *
 *   card         "title — channel"
 *   category     "Category: title — channel"                                  e.g. "Music: Nocturne Op. 9 No. 2 — Rousseau"
 *   tags         "title — channel. tag1, tag2, …, hashtag words"              every tag, then the hashtags
 *   description  "title — channel. " + first 600 characters of the raw description (whitespace collapsed, nothing removed)
 *
 *   score = max( s(card), max(s(category), s(tags), s(description)) − WATCH_HANDICAP )
 *
 * s() is the shipping calibration, unchanged (z-score against background titles minus the contrast penalty,
 * eval/lib/baseline.mjs). Chapters are not embedded. On a feed card only the first text exists, so card-tier
 * scores are identical to today's.
 *
 * Run from the project root:  node eval/experiments/fields/best.mjs [--per-topic]
 */
import { fileURLToPath } from 'node:url';
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { fieldsFor } from '../../lib/data.mjs';
import { printPerTopic, report } from '../../lib/run.mjs';

/** Every constant of the recipe, with the reason for its default. */
export const DEFAULTS = {
  /** Characters of description kept. 600 chars ≈ 157 word pieces (median), so with the prefix 98% of
   *  descriptions fit the model's 256-piece window; 300 and 1000 score the same within noise. */
  descriptionChars: 600,
  /** Tags kept. YouTube caps the whole tag list at ~500 characters (≤ 171 word pieces here), so "all" is safe;
   *  quality rises steadily from 3 → 6 → 12 → all tags. */
  maxTags: 40,
  /** Append the hashtags (split into words) to the tag list. Present on 30% of videos, costs nothing. */
  hashtags: true,
  /** Add the "Category: title — channel" text. Neutral-to-positive on narrow topics, clearly positive on broad
   *  ones ("music", "sports"), which coincide with YouTube's categories. */
  category: true,
  /** Subtracted from the best watch-only text before it competes with the card text, in units of the
   *  calibration's z-score. A max over three more texts drifts upward (≈ +0.7 at the 98th–99th percentile on
   *  unrelated topics); 0.5 puts the watch page's best threshold on top of the feed card's (2.63 vs 2.67), so the
   *  single strictness setting means the same thing in both places. 0 is right if tiers get separate thresholds. */
  watchHandicap: 0.5,
};

const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
/** "#PythonForBeginners" → "Python For Beginners" */
const hashtagWords = (h) => clean(String(h).replace(/^#/, '').replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2'));

/**
 * Fields → the texts to embed, in a fixed order. Entries whose field is missing are omitted.
 * Returns [{ via, text }]; `via` is what a debug label would show ("matched system design via tags").
 */
export function buildTexts(fields, options = {}) {
  const o = { ...DEFAULTS, ...options };
  const title = clean(fields.title);
  const card = fields.channel ? `${title} — ${clean(fields.channel)}` : title;
  const out = [{ via: 'title', text: card }];

  const category = clean(fields.category);
  if (o.category && category) out.push({ via: 'category', text: `${category}: ${card}` });

  const tags = (fields.tags ?? []).map(clean).filter(Boolean).slice(0, o.maxTags);
  const hashtags = o.hashtags ? (fields.hashtags ?? []).map(hashtagWords).filter(Boolean) : [];
  const tagText = [...tags, ...hashtags].join(', ');
  if (tagText) out.push({ via: 'tags', text: `${card}. ${tagText}` });

  const description = clean(fields.description).slice(0, o.descriptionChars).trim();
  if (description) out.push({ via: 'description', text: `${card}. ${description}` });
  return out;
}

/** Combines per-text scores: the card text counts in full, watch-only texts must clear the bar by `handicap` more. */
export function combine(scored, handicap = DEFAULTS.watchHandicap) {
  let best = scored[0];
  let bestValue = scored[0].score;
  for (const s of scored.slice(1)) if (s.score - handicap > bestValue) { best = s; bestValue = s.score - handicap; }
  return { score: bestValue, via: best.via };
}

/**
 * The shipping calibration for an arbitrary text, obtained through the baseline's public API: a text is wrapped
 * as a channel-less feed card, for which the baseline scores exactly that one string.
 */
async function baselineTextScorer(texts, phrases) {
  const unique = [...new Set(texts)];
  const wrapped = new Map(unique.map((text, i) => [text, { videoId: `text-${i}`, title: text }]));
  const score = await makeBaselineScorer({ videos: [...wrapped.values()], phrases, tier: 'card', channels: {} });
  return (text, phrase) => score(wrapped.get(text), phrase);
}

export function makeScorerWith(options = {}) {
  const o = { ...DEFAULTS, ...options };
  return async function makeScorer({ videos, phrases, tier, channels }) {
    const textsOf = new Map(videos.map((v) => [v.videoId, buildTexts(fieldsFor(v, tier, channels), o)]));
    const scoreText = await baselineTextScorer([...textsOf.values()].flat().map((t) => t.text), phrases);
    const explain = (video, phrase) => combine(textsOf.get(video.videoId).map((t) => ({ via: t.via, score: scoreText(t.text, phrase) })), o.watchHandicap);
    const scorer = (video, phrase) => explain(video, phrase).score;
    scorer.explain = explain; // { score, via } for debug labels
    return scorer;
  };
}

/** The harness contract. */
export const makeScorer = makeScorerWith();

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const results = await report('fields: card | category | tags | description[0..600], max with watch handicap 0.5', makeScorer, { tiers: ['card', 'watch'] });
  if (process.argv.includes('--per-topic')) for (const r of results) printPerTopic(r);
}
