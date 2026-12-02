/**
 * Shared plumbing for the blacklist experiments: scores every (video, phrase) once per tier,
 * then lets any resolve rule be evaluated on any subset of personas with the harness's own
 * persona metric (evaluatePersonas) and the harness's own cross-validation scheme
 * (tune on one persona half, test on the other, both ways).
 */
import { loadSplit, loadKB } from '../../lib/run.mjs';
import { evaluatePersonas, evaluateScorer } from '../../lib/metrics.mjs';
import { expected, withPhrasings } from '../../lib/personas.mjs';

export const CARVE = new Set(['backend engineer', 'coder, no drama', 'investor, no crypto', 'home cook, no mukbang', 'mixed B']);
export const BLOCK_ONLY = new Set(['blocklist only A', 'blocklist only B']);
export const kindOf = (p) => (BLOCK_ONLY.has(p.name ?? p.persona) ? 'blockOnly' : CARVE.has(p.name ?? p.persona) ? 'carve' : 'allowOnly');

export async function scoreTier(makeScorer, tier) {
  const data = loadSplit('dev');
  const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
  const score = await makeScorer({ videos: data.videos, phrases, tier, channels: data.channels, kb: loadKB() });
  const memo = new Map();
  const cached = (video, phrase) => {
    const key = `${video.videoId}\u0000${phrase}`;
    if (!memo.has(key)) memo.set(key, score(video, phrase));
    return memo.get(key);
  };
  const scorer = evaluateScorer(cached, { videos: data.videos, topics: data.topics });
  return { ...data, tier, score: cached, scorer };
}

/** Balanced error = mean of the two error rates the user feels (ignores class imbalance). */
export const objectives = {
  accuracy: (r) => r.accuracy,
  balanced: (r) => 1 - (r.wronglyShown + (Number.isFinite(r.wronglyHidden) ? r.wronglyHidden : 0)) / 2,
};

export function runPersonas(T, resolver, params, personas) {
  const decide = (video, persona) =>
    resolver({ allow: persona.allowPhrases.map((p) => T.score(video, p)), block: persona.blockPhrases.map((p) => T.score(video, p)) }, params);
  return evaluatePersonas(decide, { videos: T.videos, topics: T.topics, personas });
}

/** Tune on one half, test on the other, both ways. `filter` restricts which personas count (tuning and testing). */
export function cv(T, resolver, grid, { filter = () => true, objective = 'accuracy' } = {}) {
  const personas = T.personas.filter(filter);
  const obj = objectives[objective];
  const halves = ['A', 'B'];
  const folds = halves.map((h) => {
    const train = personas.filter((p) => p.half !== h), test = personas.filter((p) => p.half === h);
    let best = null;
    for (const params of grid) { const v = obj(runPersonas(T, resolver, params, train)); if (!best || v > best.v + 1e-12) best = { v, params }; }
    return { half: h, params: best.params, result: runPersonas(T, resolver, best.params, test) };
  });
  const avg = (f) => folds.reduce((a, x) => a + f(x.result), 0) / folds.length;
  return { accuracy: avg((r) => r.accuracy), wronglyShown: avg((r) => r.wronglyShown), wronglyHidden: avg((r) => r.wronglyHidden), balanced: avg(objectives.balanced), folds, perPersona: folds.flatMap((f) => f.result.perPersona) };
}

export { expected, withPhrasings };
export const p1 = (x) => (Number.isFinite(x) ? (x * 100).toFixed(1) : ' n/a');
