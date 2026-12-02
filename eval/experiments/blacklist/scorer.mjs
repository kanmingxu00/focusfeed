/**
 * A second scorer used only to check that the resolution rule is not an artefact of the baseline's
 * weaknesses (the baseline barely detects "tech news" and "mukbang", the two hardest block topics).
 *
 * It is the baseline with knowledge-base anchors: when the typed phrase matches a KB entry (exact name or
 * alias, else nearest name/alias with cosine >= KB_MATCH), the entry's terms and example titles become extra
 * 'term' anchors next to the lexicon terms. Everything else (z-score against background titles, contrast
 * penalty, max(name, 0.6*bestTerm + 0.4*name)) is unchanged, so scores stay on the baseline's scale.
 */
import { LEXICON } from '../../../src/engine/lexicon.ts';
import { REFERENCE_CORPUS } from '../../../src/engine/reference-corpus.ts';
import { baselineTexts, calibratedAnchors, scoreAgainst } from '../../lib/baseline.mjs';
import { fieldsFor } from '../../lib/data.mjs';
import { fileURLToPath } from 'node:url';
import { E, dot, embedAll } from '../../lib/embed.mjs';

const KB_MATCH = 0.8; // cosine between the typed phrase and a KB name/alias to accept a non-exact match
const norm = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim();

function lexiconTerms(phrase) {
  const name = norm(phrase);
  const exact = LEXICON.find((e) => e.names.some((n) => n.toLowerCase() === name));
  if (exact) return exact.terms;
  let best = { sim: -1, terms: [] };
  for (const entry of LEXICON) for (const n of entry.names) {
    const sim = dot(E(phrase), E(n));
    if (sim > best.sim) best = { sim, terms: entry.terms };
  }
  return best.sim >= 0.85 ? best.terms : [];
}

export function kbEntryFor(phrase, kb) {
  const name = norm(phrase);
  const exact = kb.find((k) => [k.name, ...k.aliases].some((n) => norm(n) === name));
  if (exact) return { entry: exact, sim: 1 };
  let best = { sim: -1, entry: null };
  for (const k of kb) for (const n of [k.name, ...k.aliases]) {
    const sim = dot(E(phrase), E(n));
    if (sim > best.sim) best = { sim, entry: k };
  }
  return best.sim >= KB_MATCH ? best : { entry: null, sim: best.sim };
}

export async function makeScorer({ videos, phrases, tier, channels, kb }) {
  const textsOf = new Map(videos.map((v) => [v.videoId, baselineTexts(fieldsFor(v, tier, channels))]));
  await embedAll([...REFERENCE_CORPUS, ...phrases, ...LEXICON.flatMap((e) => [...e.names, ...e.terms]), ...kb.flatMap((k) => [k.name, ...k.aliases]), ...[...textsOf.values()].flat()]);
  const entries = new Map(phrases.map((p) => [p, kbEntryFor(p, kb).entry]));
  await embedAll([...entries.values()].filter(Boolean).flatMap((k) => [...k.terms, ...k.examples]));
  const reference = REFERENCE_CORPUS.map((t) => E(t));
  const models = new Map(phrases.map((p) => {
    const k = entries.get(p);
    const terms = [...new Set([...lexiconTerms(p), ...(k ? [...k.terms, ...k.examples] : [])])];
    return [p, calibratedAnchors([{ text: p, kind: 'name' }, ...terms.map((t) => ({ text: t, kind: 'term' }))], reference)];
  }));
  return (video, phrase) => Math.max(...textsOf.get(video.videoId).map((t) => scoreAgainst(E(t), models.get(phrase))));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { report, printPerTopic, loadKB } = await import('../../lib/run.mjs');
  const results = await report('baseline + KB anchors (robustness scorer)', makeScorer, { tiers: ['card', 'watch'] });
  for (const r of results) printPerTopic(r);
  const kb = loadKB();
  const { loadTopics } = await import('../../lib/data.mjs');
  for (const t of loadTopics('dev')) for (const p of t.phrasings) { const m = kbEntryFor(p, kb); console.log(`  ${p.padEnd(28)} -> ${m.entry ? m.entry.name : '(no KB entry)'} ${m.sim.toFixed(2)}`); }
}
