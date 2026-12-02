/**
 * errors track — recommended scorer.
 *
 * The shipping scorer, unchanged, plus the two cheapest fixes for its two largest error groups:
 *
 *  1. KB fallback for related terms (fixes "the phrasing has no related terms": 73% of card misses).
 *     The shipping lexicon knows ~40 topics by exact name. When it has nothing for what the user typed,
 *     look the phrase up in the shipped knowledge base (max cosine over each topic's name and aliases)
 *     and, if the best topic reaches KB_MIN_SIM, use that topic's `terms` exactly as lexicon terms are
 *     used today. The lexicon keeps priority because its hand-written descriptive terms measure better
 *     than KB terms wherever both exist.
 *
 *  2. Channel prior for opaque titles (only on tiers that include the channel's recent uploads).
 *     "Is it finally over? — TechLinked" has no topical words. Score each of the channel's other recent
 *     uploads (title and the first 300 characters of its description, both in the RSS feed) with the same
 *     topic model, take the median, and let it pull the video up:
 *         final = max(own, (1 − w)·own + w·median)        w = CHANNEL_WEIGHT
 *     It can only raise a score, never lower one.
 *
 * Everything else (texts, z-score against the reference corpus, contrast penalty, name/term blend) is
 * imported from eval/lib/baseline.mjs and is identical to what ships.
 *
 *   node eval/experiments/errors/best.mjs [--per-topic]
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { baselineTexts, calibratedAnchors, scoreAgainst } from '../../lib/baseline.mjs';
import { fieldsFor } from '../../lib/data.mjs';
import { E, dot, embedAll } from '../../lib/embed.mjs';
import { printPerTopic, report } from '../../lib/run.mjs';

const { LEXICON, REFERENCE_CORPUS } = JSON.parse(readFileSync(new URL('./shipping-snapshot.json', import.meta.url), 'utf8'));

/** Shipping value: a phrase "is" a lexicon entry at this cosine to one of its names. */
export const LEXICON_MIN_SIM = 0.85;
/**
 * A phrase "is" a KB topic at this cosine to its name or one of its aliases. On the development phrasings every
 * match at or above 0.8 is the right topic; the one wrong match seen ("tech commentary" → "commentary channels")
 * sits at 0.75. Results are flat from 0.6 to 0.8, so the stricter value costs nothing.
 */
export const KB_MIN_SIM = 0.8;
/** Equal say for the video's own title and its channel's typical upload. Not tuned (0.3 and 0.7 measure the same). */
export const CHANNEL_WEIGHT = 0.5;
/** Fewer other uploads than this is not enough to call anything "typical" for a channel. */
export const CHANNEL_MIN_UPLOADS = 5;

const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();

/** The shipping lexicon lookup: exact name, else the nearest name at ≥ LEXICON_MIN_SIM. */
function lexiconTerms(phrase) {
  const name = clean(phrase).toLowerCase();
  const exact = LEXICON.find((e) => e.names.some((n) => n.toLowerCase() === name));
  if (exact) return { terms: exact.terms, source: 'lexicon' };
  let best = { sim: -1, terms: [] };
  for (const entry of LEXICON) for (const n of entry.names) {
    const sim = dot(E(phrase), E(n));
    if (sim > best.sim) best = { sim, terms: entry.terms };
  }
  return best.sim >= LEXICON_MIN_SIM ? { terms: best.terms, source: 'lexicon' } : null;
}

/** Fix 1: the KB topic the phrase names (max cosine over name + aliases), if it reaches KB_MIN_SIM. */
export function kbTerms(phrase, kb) {
  const v = E(phrase);
  let best = { sim: -1, topic: null };
  for (const topic of kb) for (const alias of [topic.name, ...topic.aliases]) {
    const sim = dot(v, E(alias));
    if (sim > best.sim) best = { sim, topic };
  }
  if (best.sim < KB_MIN_SIM) return null;
  return { terms: best.topic.terms.filter((t) => t.toLowerCase() !== clean(phrase).toLowerCase()), source: `kb:${best.topic.name}` };
}

/** Ablation switches; the defaults are the recommendation. */
export const DEFAULT_OPTIONS = { kbFallback: true, channelPrior: true, uploadText: 'title+description', quantile: 0.5, channelWeight: CHANNEL_WEIGHT };

export const makeScorerWith = (options = {}) => async function makeScorer({ videos, phrases, tier, channels, kb }) {
  const o = { ...DEFAULT_OPTIONS, ...options };
  const seen = new Map(videos.map((v) => {
    const f = fieldsFor(v, tier, channels);
    // The channel's other recent uploads (absent on tiers without them). Each upload is read the way the shipping
    // scorer reads a watch page: "title — channel" and "title. description[0..300]" (the feed has no tags).
    const recent = (o.channelPrior ? f.channelRecent ?? [] : []).map((r) => baselineTexts({ title: r.title, channel: f.channel, description: o.uploadText === 'title+description' ? r.description : '' }));
    return [v.videoId, { texts: baselineTexts(f), recent }];
  }));
  await embedAll([
    ...REFERENCE_CORPUS, ...phrases,
    ...LEXICON.flatMap((e) => [...e.names, ...e.terms]),
    ...kb.flatMap((k) => [k.name, ...k.aliases, ...k.terms]),
    ...[...seen.values()].flatMap((s) => [...s.texts, ...s.recent.flat()]),
  ]);
  const reference = REFERENCE_CORPUS.map((t) => E(t));

  const models = new Map(phrases.map((phrase) => {
    const related = lexiconTerms(phrase) ?? (o.kbFallback ? kbTerms(phrase, kb) : null) ?? { terms: [], source: 'none' };
    const model = calibratedAnchors([{ text: phrase, kind: 'name' }, ...related.terms.map((t) => ({ text: t, kind: 'term' }))], reference);
    return [phrase, { ...model, source: related.source }];
  }));

  const channelMemo = new Map();
  /** Fix 2: the median score of the channel's other recent uploads for this topic (null when unknown). */
  function channelTypical(recent, phrase) {
    if (recent.length < CHANNEL_MIN_UPLOADS) return null;
    const key = `${recent.map((r) => r[0]).join('\u0001')}\u0000${phrase}`;
    if (!channelMemo.has(key)) {
      const scores = recent.map((texts) => Math.max(...texts.map((t) => scoreAgainst(E(t), models.get(phrase))))).sort((a, b) => a - b);
      channelMemo.set(key, scores[Math.min(scores.length - 1, Math.floor(scores.length * o.quantile))]);
    }
    return channelMemo.get(key);
  }

  const score = (video, phrase) => {
    const { texts, recent } = seen.get(video.videoId);
    const model = models.get(phrase);
    const own = Math.max(...texts.map((t) => scoreAgainst(E(t), model)));
    const typical = channelTypical(recent, phrase);
    return typical === null ? own : Math.max(own, (1 - o.channelWeight) * own + o.channelWeight * typical);
  };

  /** Debug label, e.g. "matched eating shows via fire noodles (kb:mukbang)" or "… lifted by channel (typical 4.1)". */
  score.explain = (video, phrase) => {
    const { texts, recent } = seen.get(video.videoId);
    const model = models.get(phrase);
    let best = { score: -Infinity, via: null };
    for (const t of texts) {
      const s = scoreAgainst(E(t), model);
      if (s <= best.score) continue;
      const nameOnly = scoreAgainst(E(t), { ...model, anchors: model.anchors.filter((a) => a.kind === 'name') });
      let via = null;
      if (s > nameOnly) { let top = -Infinity; for (const a of model.anchors) if (a.kind === 'term') { const z = (dot(E(t), a.vector) - a.mean) / a.std; if (z > top) { top = z; via = a.text; } } }
      best = { score: s, via };
    }
    const typical = channelTypical(recent, phrase);
    const final = typical === null ? best.score : Math.max(best.score, (1 - o.channelWeight) * best.score + o.channelWeight * typical);
    return { score: final, own: best.score, via: best.via, source: model.source, channelTypical: typical, label: `matched ${phrase}${best.via ? ` via ${best.via}` : ''}${model.source.startsWith('kb:') ? ` (${model.source})` : ''}${final > best.score ? `, lifted by channel (typical ${typical.toFixed(1)})` : ''}` };
  };
  score.models = models;
  return score;
};

export const makeScorer = makeScorerWith();

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const results = await report('errors/best: shipping scorer + KB fallback terms + channel prior', makeScorer, { tiers: ['card', 'card+channel', 'watch', 'watch+channel'] });
  if (process.argv.includes('--per-topic')) for (const r of results) printPerTopic(r);
}
