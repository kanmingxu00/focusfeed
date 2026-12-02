/**
 * Calibration track — recommended scorer: two-sided local scaling (CSLS) instead of the z-score + contrast penalty.
 *
 * The topic representation is the baseline's, unchanged: the phrase ("name" anchor) plus the shipping lexicon's
 * starter terms ("term" anchors), and the same texts per video. Only the normalisation differs:
 *
 *   s           = cosine(video text, anchor)
 *   ceiling(a)  = mean of the K largest cosines between anchor a and a fixed set of background TITLES
 *                 ("how high does a title that is about this anchor score?"); computed once per anchor
 *   crowd(t)    = mean of the K largest cosines between video text t and a fixed cohort of TOPIC NAMES
 *                 ("how strongly does this text match its own best topics?"); computed once per text
 *   anchor      = s − W·ceiling(a)
 *   topic(t)    = max(name, 0.6·bestTerm + 0.4·name) − W·crowd(t)          (baseline's combine, unchanged)
 *   score       = OFFSET + max over the video's texts of topic(t) / UNIT
 *
 * Static (cold start, the default export): background titles = one example title per knowledge-base topic,
 * cohort = the knowledge-base topic names. Both are precomputed vectors shipped with the extension.
 *
 * Online (explicitly named, optional): ceiling(a) additionally looks at the cosines between a and the titles the
 * user has recently been shown (the unlabeled feed). Same formula; with an empty feed it IS the static scorer.
 *
 * Run: node eval/experiments/calibration/best.mjs            (prints the report() table for both)
 */
import { fileURLToPath } from 'node:url';
import { baselineTexts } from '../../lib/baseline.mjs';
import { fieldsFor } from '../../lib/data.mjs';
import { E, dot, embedAll } from '../../lib/embed.mjs';
import { printPerTopic, report } from '../../lib/run.mjs';
import { LEXICON, lexiconTerms } from './common.mjs';

export const PARAMS = {
  /** Neighbourhood size on both sides. CSLS's standard value; 5–30 is a plateau here (see NOTES.md). */
  K: 10,
  /** Weight of each local-scale term. 0.5 + 0.5 is CSLS (2s − r_topic − r_video, halved); not tuned. */
  W: 0.5,
  /** Baseline's corroboration weight for related terms, held fixed. */
  HINT_WEIGHT: 0.6,
  /** Display scale only (no effect on any metric): one unit = 0.1 cosine, about one background standard deviation. */
  UNIT: 0.1,
  /** Display offset only: a typical unrelated video lands near 0 and the tuned threshold near today's (~2.9). */
  OFFSET: 4,
};

/** Mean of the k largest values. */
export function topMean(values, k) {
  const sorted = Float32Array.from(values).sort();
  const n = Math.min(k, sorted.length);
  let sum = 0;
  for (let i = 1; i <= n; i++) sum += sorted[sorted.length - i];
  return n ? sum / n : 0;
}

/**
 * Builds the scorer.
 *   feedSimsOf(anchorVector) → number[]   optional: cosines between the anchor and titles the user has seen (online only)
 */
async function build({ videos, phrases, tier, channels, kb }, { feed = null } = {}) {
  const { K, W, HINT_WEIGHT, UNIT, OFFSET } = PARAMS;
  const textsOf = new Map(videos.map((v) => [v.videoId, baselineTexts(fieldsFor(v, tier, channels))]));
  const usable = kb.filter((e) => e.name && e.examples?.[0]);
  await embedAll([...phrases, ...LEXICON.flatMap((e) => [...e.names, ...e.terms]), ...[...textsOf.values()].flat(), ...usable.flatMap((e) => [e.name, e.examples[0]])]);

  const cohortNames = usable.map((e) => E(e.name)); // video side: KB topic names
  const backgroundTitles = usable.map((e) => E(e.examples[0])); // topic side: one example title per KB topic

  // per text, once: how strongly it matches its own best topics
  const crowdCache = new Map();
  const crowd = (text) => {
    if (!crowdCache.has(text)) crowdCache.set(text, topMean(cohortNames.map((n) => dot(E(text), n)), K));
    return crowdCache.get(text);
  };

  // online only: one cosine per feed video (its best text), per anchor
  const feedTexts = feed ? feed.map((v) => textsOf.get(v.videoId)) : [];

  // per anchor, once: how high an on-topic title scores
  const models = new Map(phrases.map((phrase) => {
    const anchors = [phrase, ...lexiconTerms(phrase)].map((text, i) => {
      const vector = E(text);
      const sims = backgroundTitles.map((b) => dot(vector, b));
      for (const texts of feedTexts) sims.push(Math.max(...texts.map((t) => dot(vector, E(t)))));
      return { kind: i === 0 ? 'name' : 'term', text, vector, ceiling: topMean(sims, K) };
    });
    return [phrase, anchors];
  }));

  /** Score of one text against one topic, plus what matched (for the debug label). */
  const scoreText = (text, anchors) => {
    const vector = E(text);
    let name = -Infinity, term = -Infinity, via = null;
    for (const a of anchors) {
      const local = dot(vector, a.vector) - W * a.ceiling;
      if (a.kind === 'name') name = Math.max(name, local);
      else if (local > term) { term = local; via = a.text; }
    }
    const blended = HINT_WEIGHT * term + (1 - HINT_WEIGHT) * name;
    const useTerm = Number.isFinite(term) && blended > name;
    return { value: OFFSET + ((useTerm ? blended : name) - W * crowd(text)) / UNIT, via: useTerm ? via : null };
  };

  const explain = (video, phrase) => {
    let best = { value: -Infinity, via: null };
    for (const text of textsOf.get(video.videoId)) { const r = scoreText(text, models.get(phrase)); if (r.value > best.value) best = r; }
    return { score: best.value, label: `${best.value.toFixed(2)} ${phrase}${best.via ? ` via ${best.via}` : ''}` };
  };
  const score = (video, phrase) => explain(video, phrase).score;
  score.explain = explain;
  return score;
}

/** Harness contract. Static: uses only shipped data, works on a cold start. */
export const makeScorer = (args) => build(args);

/**
 * ONLINE variant (uses the unlabeled evaluation videos as "titles the user has seen"; never their labels).
 * Product equivalent: per anchor, remember the cosine of the last ~256 distinct videos scored and take the top K
 * over those together with the static background titles.
 */
export const makeOnlineScorer = (args) => build(args, { feed: args.videos });

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const tiers = ['card', 'watch'];
  const results = await report('calibration: CSLS local scaling, static (recommended default)', makeScorer, { tiers });
  if (process.argv.includes('--per-topic')) results.forEach(printPerTopic);
  const online = await report('calibration: CSLS local scaling, ONLINE ceiling (feed titles ∪ static titles)', makeOnlineScorer, { tiers });
  if (process.argv.includes('--per-topic')) online.forEach(printPerTopic);
}
