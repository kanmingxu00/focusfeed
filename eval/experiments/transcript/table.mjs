/**
 * Precomputed (video, phrase) → { w, t, parts } tables so that fusion rules, gates and controls can be
 * compared with plain arithmetic instead of re-running the embedding model.
 *   w      shipping watch-tier score (max over the two baseline texts)
 *   parts  the individual baseline text scores [title — channel, title. tags. description]
 *   t      transcript score for one representation (null when the video has no usable transcript)
 */
import { baselineTexts } from '../../lib/baseline.mjs';
import { evaluateScorer, prf } from '../../lib/metrics.mjs';
import { evaluateTier, loadSplit } from '../../lib/run.mjs';
import { buildBase, pool, transcriptTexts } from './common.mjs';

export const data = loadSplit('dev');
export const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
const key = (video, phrase) => `${video.videoId}\u0000${phrase}`;

export async function loadTable(rep, baseOptions = {}) {
  const base = await buildBase({ ...data, phrases, tier: 'watch+transcript' }, (f) => transcriptTexts(f, rep), baseOptions);
  const table = new Map();
  for (const v of data.videos) for (const phrase of phrases) {
    const texts = base.extra(v);
    const chunkScores = texts.map((x) => base.text(x, phrase));
    const t = rep.pool === 'centroid' ? base.extraCentroid(v, phrase) : pool(chunkScores, rep.pool ?? 'max');
    const parts = baselineTexts(base.fields(v)).map((x) => base.text(x, phrase));
    table.set(key(v, phrase), { w: Math.max(...parts), parts, t, chunkScores, chunks: texts });
  }
  return table;
}

/** A harness scorer from a table and a rule ({ w, t, parts }) → number. */
export const scoreFrom = (table, rule) => (video, phrase) => rule(table.get(key(video, phrase)));

export async function evaluate(table, rule, options = {}) {
  return evaluateTier(async () => scoreFrom(table, rule), 'watch+transcript', data, options);
}

const meanOf = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Per (topic, phrasing) score/label arrays, exactly as evaluateScorer builds them. */
export function tasksFor(table, rule, videos = data.videos) {
  const score = scoreFrom(table, rule);
  const tasks = [];
  for (const topic of data.topics) {
    const usable = videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
    if (!labels.some(Boolean)) continue;
    for (const phrase of topic.phrasings) tasks.push({ topic: topic.key, phrase, videos: usable, scores: usable.map((v) => score(v, phrase)), labels });
  }
  return tasks;
}

export function bestTau(tasks) {
  const all = tasks.flatMap((t) => t.scores).sort((a, b) => a - b);
  const taus = new Set();
  for (let q = 0.5; q <= 0.999; q += 0.0025) taus.add(all[Math.min(all.length - 1, Math.floor(q * all.length))]);
  let best = { tau: 0, macroF1: -1 };
  for (const tau of taus) {
    const macroF1 = meanOf(tasks.map((t) => prf(t.scores, t.labels, tau).f1));
    if (macroF1 > best.macroF1) best = { tau, macroF1 };
  }
  return best;
}

export const macroF1At = (tasks, tau) => meanOf(tasks.map((t) => prf(t.scores, t.labels, tau).f1));

/**
 * Honest estimate when a rule has its own parameter: choose (parameter, threshold) on one half of the
 * topics, test on the other half, both ways (same topic halves as the harness's cvMacroF1).
 */
export function jointCV(table, rulesByParam) {
  const built = Object.entries(rulesByParam).map(([param, rule]) => ({ param, tasks: tasksFor(table, rule) }));
  const keys = [...new Set(built[0].tasks.map((t) => t.topic))];
  const halfA = new Set(keys.filter((_, i) => i % 2 === 0));
  const folds = [true, false].map((trainIsA) => {
    let best = null;
    for (const b of built) {
      const train = b.tasks.filter((t) => halfA.has(t.topic) === trainIsA);
      const fit = bestTau(train);
      if (!best || fit.macroF1 > best.fit.macroF1) best = { b, fit };
    }
    const test = best.b.tasks.filter((t) => halfA.has(t.topic) !== trainIsA);
    return { chosen: best.b.param, tau: best.fit.tau, testF1: macroF1At(test, best.fit.tau) };
  });
  return { cvMacroF1: meanOf(folds.map((f) => f.testF1)), folds };
}

/** Paired bootstrap over videos: distribution of macroF1(best global tau) differences between two rules. */
export function bootstrapDiff(table, ruleA, ruleB, { rounds = 300, seed = 7 } = {}) {
  let s = seed;
  const rand = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
  const diffs = [];
  for (let r = 0; r < rounds; r++) {
    const sample = data.videos.map(() => data.videos[Math.floor(rand() * data.videos.length)]);
    const a = bestTau(tasksFor(table, ruleA, sample)).macroF1;
    const b = bestTau(tasksFor(table, ruleB, sample)).macroF1;
    if (Number.isFinite(a) && Number.isFinite(b)) diffs.push(b - a);
  }
  diffs.sort((x, y) => x - y);
  return { mean: meanOf(diffs), lo: diffs[Math.floor(0.05 * diffs.length)], hi: diffs[Math.floor(0.95 * diffs.length)], pPositive: diffs.filter((d) => d > 0).length / diffs.length };
}

export { evaluateScorer };
