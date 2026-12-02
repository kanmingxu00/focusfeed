/**
 * Feed scenarios: what the simulated user has seen. These builders read labels to SHAPE the feed
 * (experiment design); the scorers that adapt on the result never see a label.
 */
import { rng, shuffled } from './protocol.mjs';

const has = (v, key) => (v.labels?.[key] ?? 'no') !== 'no';
const topicOf = (topics) => { const m = new Map(); for (const t of topics) for (const p of t.phrasings) m.set(p, t.key); return m; };

/** The adaptation half as it is: every development topic at ~7% of the feed. */
export const natural = (adapt) => adapt;

/** Only the first n observed videos (cold start). */
export const firstN = (n) => (adapt) => adapt.slice(0, n);

/** For each topic, a feed with nothing on that topic (yes and borderline removed). */
export const topicAbsent = (adapt, { topics }) => { const key = topicOf(topics); return (phrase) => adapt.filter((v) => !has(v, key.get(phrase))); };

/** For each topic, a feed where the topic is `share` of everything seen (all its positives + random others). */
export const topicHeavy = (share) => (adapt, { topics, seed }) => {
  const key = topicOf(topics);
  return (phrase) => {
    const k = key.get(phrase);
    const pos = adapt.filter((v) => v.labels?.[k] === 'yes');
    const rest = shuffled(adapt.filter((v) => !has(v, k)), seed + 77).slice(0, Math.round((pos.length * (1 - share)) / share));
    return [...pos, ...rest];
  };
};

/** One feed for all topics, in which a random half of the topics never appears and the others are natural. */
export const halfTopicsAbsent = (adapt, { topics, seed }) => {
  const gone = new Set(shuffled(topics.map((t) => t.key), seed + 13).slice(0, Math.floor(topics.length / 2)));
  return adapt.filter((v) => ![...gone].some((k) => has(v, k)));
};

/** One feed for all topics with uneven interest: each topic keeps 0%, 33% or 100% of its videos. */
export const unevenFeed = (adapt, { topics, seed }) => {
  const r = rng(seed + 29);
  const keep = new Map(shuffled(topics.map((t) => t.key), seed + 31).map((k, i) => [k, [0, 1 / 3, 1][i % 3]]));
  return adapt.filter((v) => {
    const keys = topics.map((t) => t.key).filter((k) => has(v, k));
    if (!keys.length) return true;
    return r() < Math.min(...keys.map((k) => keep.get(k)));
  });
};

/** A feed with none of the user's topics at all: only videos that carry no development label. */
export const offTopicOnly = (adapt) => adapt.filter((v) => Object.keys(v.labels ?? {}).length === 0);
