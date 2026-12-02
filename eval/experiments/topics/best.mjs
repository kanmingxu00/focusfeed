/**
 * Track "topics": how a typed topic is represented with the knowledge base. Recommended scorer.
 *
 *   node eval/experiments/topics/best.mjs            (prints the report() table for card and watch)
 *
 * What changes relative to the shipping baseline (eval/lib/baseline.mjs) is ONLY where a topic's anchors come from
 * and one weight. Video texts, the z-score calibration against the reference titles and the contrast penalty are
 * the baseline's own functions, so differences are attributable to the topic representation.
 *
 *   1. RESOLVE the typed phrase to at most one knowledge-base entry
 *        a. exact: the phrase equals an entry's name or alias (case-insensitive, plural-folded), else
 *        b. nearest: the entry whose signature is most similar to the phrase, if that similarity ≥ CUTOFF.
 *           signature(entry) = ½·centroid(name, aliases) + ½·centroid(name, aliases, terms, examples)
 *           (one precomputed vector per entry, ~590 KB for the whole knowledge base at 8 bits per dimension)
 *        c. otherwise nothing: the topic is scored by its name alone.
 *   2. ANCHORS  name anchor = the typed phrase. Term anchors = the entry's first TERMS terms, each embedded in the
 *        context of the phrase as "<phrase>: <term>" (13 embeddings per topic, prepared once).
 *   3. SCORE    every anchor is z-scored as in the baseline; topic score = max(name, W·bestTerm + (1−W)·name).
 *
 * See NOTES.md for the experiments behind each constant.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { baselineTexts, calibratedAnchors, scoreAgainst } from '../../lib/baseline.mjs';
import { fieldsFor, loadTopics } from '../../lib/data.mjs';
import { E, centroid, dot, embedAll } from '../../lib/embed.mjs';
import { evaluateScorer, pct } from '../../lib/metrics.mjs';
import { printPerTopic, report } from '../../lib/run.mjs';

/** Verbatim copy of src/engine/reference-corpus.ts, the background titles the baseline calibrates against. */
const REFERENCE = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'reference-corpus.json'), 'utf8'));

export const TOPIC_PARAMS = {
  /** Minimum signature similarity for a non-exact match. Default 0.58: on knowledge-base self-retrieval the right
   *  entry is found for 84.6% of hidden aliases here (the ceiling is 85.3%); lower adds only wrong entries, higher
   *  loses right ones faster than it avoids wrong ones. 0.66 is the conservative alternative (see NOTES.md). */
  cutoff: 0.58,
  /** Terms taken from the matched entry, in knowledge-base order. Default 12 (all of them for most entries);
   *  4 already give most of the gain, more than 12 is not available. */
  terms: 12,
  /** Weight of the best term against the name in max(name, W·term + (1−W)·name). Default 0.7 (baseline 0.6):
   *  dev is flat from 0.5 to 0.8, the knowledge-base benchmark improves steadily with W, and 0.9 starts to cost. */
  termWeight: 0.7,
  /** Unchanged from the baseline. */
  contrastWeight: 0.5,
};

const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
/** The normalisation kb/build.mjs uses for names and aliases. */
const norm = (s) => clean(s).toLowerCase().replace(/[’']/g, "'").replace(/&/g, 'and');
/** norm() plus a plural fold: one trailing "s" is dropped per word unless the word ends in "ss" ("eating shows" = "eating show"). */
const fold = (s) => norm(s).split(' ').map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)).join(' ');

/** Precomputable once and shippable: per entry its label keys and one signature vector. */
export async function buildTopicIndex(kb) {
  await embedAll(kb.flatMap((e) => [e.name, ...e.aliases, ...e.terms, ...e.examples]));
  const exact = new Map();
  const entries = kb.map((e, id) => {
    const labels = [e.name, ...e.aliases];
    for (const l of labels) if (!exact.has(norm(l))) exact.set(norm(l), id);
    const labelCentroid = centroid(labels.map((l) => E(l)));
    const entryCentroid = centroid([...labels, ...e.terms, ...e.examples].map((t) => E(t)));
    const signature = labelCentroid.map((x, i) => 0.5 * x + 0.5 * entryCentroid[i]);
    return { id, name: e.name, terms: e.terms, labels, signature };
  });
  // folded keys never override a true name/alias match
  const folded = new Map();
  for (const entry of entries) for (const l of entry.labels) if (!folded.has(fold(l))) folded.set(fold(l), entry.id);
  return { entries, exact, folded };
}

/**
 * phrase → { entry, how: 'exact' | 'nearest', similarity } or null.
 * `absent` (a Set of entry ids) simulates a knowledge base without those entries.
 */
export function resolveTopic(phrase, index, { cutoff = TOPIC_PARAMS.cutoff, absent = null } = {}) {
  const id = index.exact.get(norm(phrase)) ?? index.folded.get(fold(phrase));
  if (id !== undefined && !absent?.has(id)) return { entry: index.entries[id], how: 'exact', similarity: 1 };
  const v = E(phrase);
  let best = null;
  for (const entry of index.entries) {
    if (absent?.has(entry.id)) continue;
    const similarity = dot(v, entry.signature);
    if (!best || similarity > best.similarity) best = { entry, how: 'nearest', similarity };
  }
  return best && best.similarity >= cutoff ? best : null;
}

/** The anchor texts of a topic: the phrase itself plus the matched entry's terms, each in the context of the phrase. */
export function topicAnchors(phrase, match, { terms = TOPIC_PARAMS.terms } = {}) {
  const anchors = [{ text: phrase, kind: 'name', label: phrase }];
  const seen = new Set([norm(phrase)]);
  for (const term of match?.entry.terms.slice(0, terms) ?? []) {
    if (seen.has(norm(term))) continue;
    seen.add(norm(term));
    anchors.push({ text: `${phrase}: ${term}`, kind: 'term', label: term });
  }
  return anchors;
}

/**
 * The harness contract. Options (all optional) are for ablations and the unknown-topic simulation:
 *   params        overrides for TOPIC_PARAMS
 *   unknown       (phrase) => boolean: for these phrases the entry they resolve to is treated as absent from the
 *                 knowledge base, and the phrase is resolved again (it may then inherit from a sibling entry)
 */
export function makeScorerWith({ params = {}, unknown = null } = {}) {
  const P = { ...TOPIC_PARAMS, ...params };
  return async function makeScorer({ videos, phrases, tier, channels, kb }) {
    const textsOf = new Map(videos.map((v) => [v.videoId, baselineTexts(fieldsFor(v, tier, channels))]));
    await embedAll([...REFERENCE, ...phrases, ...[...textsOf.values()].flat()]);
    const index = await buildTopicIndex(kb);
    const reference = REFERENCE.map((t) => E(t));
    const topics = new Map();
    for (const phrase of phrases) {
      let match = resolveTopic(phrase, index, P);
      if (match && unknown?.(phrase)) match = resolveTopic(phrase, index, { ...P, absent: new Set([match.entry.id]) });
      const anchors = topicAnchors(phrase, match, P);
      await embedAll(anchors.map((a) => a.text));
      const model = calibratedAnchors(anchors, reference);
      model.anchors.forEach((a, i) => { a.label = anchors[i].label; });
      topics.set(phrase, { match, model });
    }
    const options = { contrastWeight: P.contrastWeight, hintWeight: P.termWeight };
    const score = (video, phrase) => Math.max(...textsOf.get(video.videoId).map((t) => scoreAgainst(E(t), topics.get(phrase).model, options)));

    /** Debug label, e.g. "matched system design via load balancing (entry: system design, exact)". */
    score.explain = (video, phrase) => {
      const { match, model } = topics.get(phrase);
      let best = { z: -Infinity, anchor: null };
      for (const text of textsOf.get(video.videoId)) {
        const vector = E(text);
        let nearest = -1;
        for (const b of model.background) nearest = Math.max(nearest, dot(vector, b));
        for (const a of model.anchors) {
          const sim = dot(vector, a.vector);
          const z = (sim - a.mean) / a.std - (P.contrastWeight * Math.max(0, nearest - sim)) / a.std;
          if (z > best.z) best = { z, anchor: a };
        }
      }
      const via = best.anchor.kind === 'term' ? ` via ${best.anchor.label}` : '';
      const entry = match ? ` (entry: ${match.entry.name}, ${match.how}${match.how === 'nearest' ? ` ${match.similarity.toFixed(2)}` : ''})` : ' (no entry)';
      return { score: score(video, phrase), label: `matched ${phrase}${via}${entry}` };
    };
    score.topics = topics;
    return score;
  };
}

export const makeScorer = makeScorerWith();

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const results = await report('topics: knowledge-base entry (exact, else nearest signature ≥ 0.58) + 12 contextualised terms, w 0.7', makeScorer, { tiers: ['card', 'watch'] });
  for (const r of results) printPerTopic(r);
  // robustness across the three phrasings of each topic
  const topics = loadTopics('dev');
  for (const r of results) {
    const cells = [0, 1, 2].map((i) => {
      const rows = r.scorer.perTopic.filter((row) => topics.some((t) => t.key === row.topic && t.phrasings[i] === row.phrase));
      const m = (f) => rows.reduce((a, x) => a + f(x), 0) / rows.length;
      return `phrasing ${i}: mAP ${pct(m((x) => x.ap))}, F1 at the global threshold ${pct(m((x) => x.f1))}`;
    });
    console.log(`  ${r.tier.padEnd(6)} ${cells.join(' | ')}`);
  }
}
