/**
 * The first version's (v1) scoring, ported to the experiment harness so every
 * experiment has the same reference point.
 *
 *   texts per video   "title — channel", plus (watch tiers) "title. tags. description[0..300]"
 *   topic anchors     the phrase itself, plus starter terms when it matches the built-in lexicon
 *   anchor score      z-score against generic background titles, minus a contrast penalty
 *   topic score       max(name, 0.6·bestTerm + 0.4·name)
 */
import { LEXICON } from '../../src/engine/lexicon.ts';
import { REFERENCE_CORPUS } from '../../src/engine/reference-corpus.ts';
import { fieldsFor } from './data.mjs';
import { E, dot, embedAll, mean, stddev } from './embed.mjs';

const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();

export function baselineTexts(fields) {
  const title = clean(fields.title);
  const texts = [fields.channel ? `${title} — ${clean(fields.channel)}` : title];
  const tags = (fields.tags ?? []).map(clean).filter(Boolean).slice(0, 12).join(', ');
  const description = clean(fields.description).slice(0, 300);
  const extra = [tags, description].filter(Boolean).join('. ');
  if (extra) texts.push(`${title}. ${extra}`);
  return texts;
}

function lexiconTerms(phrase) {
  const name = clean(phrase).toLowerCase();
  const exact = LEXICON.find((e) => e.names.some((n) => n.toLowerCase() === name));
  if (exact) return exact.terms;
  let best = { sim: -1, terms: [] };
  for (const entry of LEXICON) for (const n of entry.names) {
    const sim = dot(E(phrase), E(n));
    if (sim > best.sim) best = { sim, terms: entry.terms };
  }
  return best.sim >= 0.85 ? best.terms : [];
}

/** Builds anchors (with calibration statistics) and the off-topic background for one topic phrase. */
export function calibratedAnchors(phrasesWithKind, reference) {
  const onTopic = new Array(reference.length).fill(false);
  const anchors = phrasesWithKind.map(({ text, kind }) => {
    const vector = E(text);
    const sims = reference.map((r) => dot(vector, r));
    const mu = mean(sims);
    const sigma = Math.max(stddev(sims, mu), 0.03);
    sims.forEach((s, i) => { if ((s - mu) / sigma >= 2) onTopic[i] = true; });
    return { kind, text, vector, mean: mu, std: sigma };
  });
  return { anchors, background: reference.filter((_, i) => !onTopic[i]) };
}

export function scoreAgainst(vector, model, { contrastWeight = 0.5, hintWeight = 0.6 } = {}) {
  let nearest = -1;
  for (const b of model.background) { const s = dot(vector, b); if (s > nearest) nearest = s; }
  let name = -Infinity, term = -Infinity;
  for (const a of model.anchors) {
    const sim = dot(vector, a.vector);
    const score = (sim - a.mean) / a.std - (contrastWeight * Math.max(0, nearest - sim)) / a.std;
    if (a.kind === 'name') name = Math.max(name, score);
    else term = Math.max(term, score);
  }
  return Number.isFinite(term) ? Math.max(name, hintWeight * term + (1 - hintWeight) * name) : name;
}

export async function makeBaselineScorer({ videos, phrases, tier, channels }) {
  const textsOf = new Map(videos.map((v) => [v.videoId, baselineTexts(fieldsFor(v, tier, channels))]));
  await embedAll([...REFERENCE_CORPUS, ...phrases, ...LEXICON.flatMap((e) => [...e.names, ...e.terms]), ...[...textsOf.values()].flat()]);
  const reference = REFERENCE_CORPUS.map((t) => E(t));
  const models = new Map(phrases.map((p) => [p, calibratedAnchors([{ text: p, kind: 'name' }, ...lexiconTerms(p).map((t) => ({ text: t, kind: 'term' }))], reference)]));
  return (video, phrase) => Math.max(...textsOf.get(video.videoId).map((t) => scoreAgainst(E(t), models.get(phrase))));
}

/**
 * Default whitelist/blacklist resolution used by the harness:
 *   blocklist-only (no allow topics): hide iff the best block score reaches tauBlock
 *   otherwise: show iff best allow score ≥ tau, unless a block topic reaches tauBlock AND is at least
 *   as strong as the best allow score minus `margin` (the blacklist wins ties and near-ties).
 */
export function resolve({ allow, block }, { tau, tauBlock = tau, margin = 0 }) {
  const a = allow.length ? Math.max(...allow) : null;
  const b = block.length ? Math.max(...block) : -Infinity;
  if (a === null) return !(b >= tauBlock);
  if (a < tau) return false;
  return !(b >= tauBlock && b >= a - margin);
}
