/**
 * One-call experiment runner.
 *
 *   import { report } from '../lib/run.mjs';
 *   await report('my idea', makeScorer, { tiers: ['card', 'watch'] });
 *
 * makeScorer({ videos, phrases, tier, channels, kb }) must return (possibly async-built) a
 * synchronous function (video, phrase) → number. It may only read a video through
 * fieldsFor(video, tier, channels).
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolve } from './baseline.mjs';
import { loadChannels, loadTopics, loadVideos } from './data.mjs';
import { ROOT } from './embed.mjs';
import { evaluatePersonas, evaluateScorer, pct } from './metrics.mjs';
import { DEV_PERSONAS, HOLDOUT_PERSONAS, withPhrasings } from './personas.mjs';

export function loadKB() {
  const path = join(ROOT, 'kb/kb.json');
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : [];
}

/** Loads one split: 'dev' (default) or, only when FOCUSFEED_HOLDOUT_DIR is set, 'holdout'. */
export function loadSplit(split = 'dev') {
  if (split === 'dev') {
    const topics = loadTopics('dev');
    return { split, videos: loadVideos('dev'), channels: loadChannels('dev'), topics, personas: DEV_PERSONAS };
  }
  // Holdout topics are judged against every video we have, which makes the negatives realistic.
  return { split, videos: loadVideos('all'), channels: loadChannels('all'), topics: loadTopics('holdout'), personas: HOLDOUT_PERSONAS };
}

const allPhrases = (topics) => [...new Set(topics.flatMap((t) => t.phrasings))];

/** Scores one tier. Returns scorer metrics plus persona metrics with thresholds cross-validated across persona halves. */
export async function evaluateTier(makeScorer, tier, data, options = {}) {
  const { videos, channels, topics, personas } = data;
  const score = await makeScorer({ videos, phrases: allPhrases(topics), tier, channels, kb: loadKB() });
  const memo = new Map();
  const cached = (video, phrase) => {
    const key = `${video.videoId}\u0000${phrase}`;
    if (!memo.has(key)) memo.set(key, score(video, phrase));
    return memo.get(key);
  };
  const scorer = evaluateScorer(cached, { videos, topics });

  const resolver = options.resolve ?? resolve;
  const grid = options.grid ?? defaultGrid(scorer.tau);
  const decideWith = (params) => (video, persona) =>
    resolver({ allow: persona.allowPhrases.map((p) => cached(video, p)), block: persona.blockPhrases.map((p) => cached(video, p)) }, params);
  const run = (subset, params) => evaluatePersonas(decideWith(params), { videos, topics, personas: subset });
  const tune = (subset) => grid.map((params) => ({ params, accuracy: run(subset, params).accuracy })).sort((a, b) => b.accuracy - a.accuracy)[0].params;

  const halves = [...new Set(personas.map((p) => p.half))];
  let personaResult;
  if (options.params) {
    personaResult = { ...run(personas, options.params), params: options.params, mode: 'fixed parameters' };
  } else if (halves.length >= 2) {
    // tune on one half of the personas, test on the other, both ways
    const folds = halves.map((h) => {
      const params = tune(personas.filter((p) => p.half !== h));
      return { half: h, params, result: run(personas.filter((p) => p.half === h), params) };
    });
    const avg = (f) => folds.reduce((a, x) => a + f(x.result), 0) / folds.length;
    personaResult = { accuracy: avg((r) => r.accuracy), wronglyShown: avg((r) => r.wronglyShown), wronglyHidden: avg((r) => r.wronglyHidden), perPersona: folds.flatMap((f) => f.result.perPersona), folds: folds.map((f) => ({ testedOn: f.half, params: f.params })), mode: 'cross-validated across persona halves' };
  } else {
    const params = tune(personas);
    personaResult = { ...run(personas, params), params, mode: 'tuned on the same personas (optimistic)' };
  }
  return { tier, scorer, personas: personaResult, score: cached };
}

export function defaultGrid(tau) {
  const grid = [];
  for (const dt of [-0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6]) for (const margin of [0, 0.5, 1, 2, 1e9]) for (const db of [0, 0.5, 1]) grid.push({ tau: tau + dt, tauBlock: tau + dt + db, margin });
  return grid;
}

export async function report(name, makeScorer, options = {}) {
  const data = loadSplit(options.split ?? 'dev');
  const tiers = options.tiers ?? ['card', 'card+channel', 'watch', 'watch+comments', 'watch+transcript', 'watch+all'];
  const out = [];
  console.log(`\n=== ${name} — ${data.split}: ${data.videos.length} videos, ${data.topics.length} topics, ${withPhrasings(data.personas, data.topics).length} persona variants ===`);
  console.log('tier             mAP     macroF1  cvMacroF1  oracleF1  | persona acc  wrongly shown  wrongly hidden');
  for (const tier of tiers) {
    const r = await evaluateTier(makeScorer, tier, data, options);
    out.push(r);
    console.log(`${tier.padEnd(16)} ${pct(r.scorer.mAP).padStart(6)}  ${pct(r.scorer.macroF1).padStart(7)}  ${pct(r.scorer.cvMacroF1).padStart(9)}  ${pct(r.scorer.oracleMacroF1).padStart(8)}  | ${pct(r.personas.accuracy).padStart(11)}  ${pct(r.personas.wronglyShown).padStart(13)}  ${pct(r.personas.wronglyHidden).padStart(14)}`);
  }
  return out;
}

/** Per-topic table for one tier result (from evaluateTier / report). */
export function printPerTopic(result) {
  const byTopic = new Map();
  for (const row of result.scorer.perTopic) {
    const cur = byTopic.get(row.topic) ?? { ap: [], f1: [], positives: row.positives };
    cur.ap.push(row.ap); cur.f1.push(row.f1);
    byTopic.set(row.topic, cur);
  }
  const m = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  console.log(`  per topic @ tau=${result.scorer.tau.toFixed(2)} (${result.tier})`);
  for (const [topic, v] of byTopic) console.log(`    ${topic.padEnd(20)} AP ${pct(m(v.ap)).padStart(6)}  F1 ${pct(m(v.f1)).padStart(6)}  positives ${v.positives}`);
}
