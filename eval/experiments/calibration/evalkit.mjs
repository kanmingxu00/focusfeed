/**
 * Evaluation helpers for the calibration sweep. Uses the harness metrics unchanged and adds:
 *   gap        oracleF1 − macroF1 (the miscalibration this track is about)
 *   splitF1    mean cvMacroF1 over ALL 924 ways to split the 12 topics 6/6 (the harness uses one split;
 *              this is the same quantity with far less split noise), and its standard deviation over splits
 *   persona    accuracy with the harness's cross-validation, on a grid scaled to the scorer's own units
 *              (the default grid assumes z-score units), plus accuracy per persona half.
 */
import { resolve } from '../../lib/baseline.mjs';
import { evaluatePersonas, evaluateScorer, prf } from '../../lib/metrics.mjs';
import { loadKB, loadSplit } from '../../lib/run.mjs';

export const data = loadSplit('dev');
export const kb = loadKB();
const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
export const makeArgs = (tier) => ({ videos: data.videos, phrases, tier, channels: data.channels, kb });

const meanOf = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sdOf = (xs) => { const m = meanOf(xs); return Math.sqrt(meanOf(xs.map((x) => (x - m) ** 2))); };

function tasksOf(score) {
  const tasks = [];
  for (const topic of data.topics) {
    const usable = data.videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
    for (const phrase of topic.phrasings) tasks.push({ topic: topic.key, phrase, labels, scores: usable.map((v) => score(v, phrase)) });
  }
  return tasks;
}

/** cvMacroF1 averaged over every 6/6 split of the topics. */
function allSplits(tasks) {
  const all = tasks.flatMap((t) => t.scores).filter(Number.isFinite).sort((a, b) => a - b);
  const taus = [...new Set(Array.from({ length: 200 }, (_, i) => all[Math.min(all.length - 1, Math.floor((0.5 + (i * 0.499) / 199) * all.length))]))];
  const keys = [...new Set(tasks.map((t) => t.topic))];
  // F[topic][tauIndex] = mean F1 of the topic's phrasings at that threshold
  const F = keys.map((k) => taus.map((tau) => meanOf(tasks.filter((t) => t.topic === k).map((t) => prf(t.scores, t.labels, tau).f1))));
  const n = keys.length, half = n >> 1, out = [];
  for (let mask = 0; mask < 1 << n; mask++) {
    let bits = 0;
    for (let i = 0; i < n; i++) bits += (mask >> i) & 1;
    if (bits !== half) continue;
    let best = -1, bestJ = 0;
    for (let j = 0; j < taus.length; j++) { let s = 0; for (let i = 0; i < n; i++) if ((mask >> i) & 1) s += F[i][j]; if (s > best) { best = s; bestJ = j; } }
    let test = 0;
    for (let i = 0; i < n; i++) if (!((mask >> i) & 1)) test += F[i][bestJ];
    out.push(test / (n - half));
  }
  return { mean: meanOf(out), sd: sdOf(out), values: out };
}

export function scaledGrid(tau, unit) {
  const grid = [];
  for (const dt of [-0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6]) for (const margin of [0, 0.5, 1, 2, 1e9]) for (const db of [0, 0.5, 1]) {
    grid.push({ tau: tau + dt * unit, tauBlock: tau + (dt + db) * unit, margin: margin * unit });
  }
  return grid;
}

function personas(cached, tau, unit, resolver = resolve) {
  const { videos, topics, personas: all } = data;
  const grid = scaledGrid(tau, unit);
  const decideWith = (params) => (video, persona) => resolver({ allow: persona.allowPhrases.map((p) => cached(video, p)), block: persona.blockPhrases.map((p) => cached(video, p)) }, params);
  const run = (subset, params) => evaluatePersonas(decideWith(params), { videos, topics, personas: subset });
  const tune = (subset) => grid.map((params) => ({ params, accuracy: run(subset, params).accuracy })).sort((a, b) => b.accuracy - a.accuracy)[0].params;
  const folds = ['A', 'B'].map((h) => ({ half: h, result: run(all.filter((p) => p.half === h), tune(all.filter((p) => p.half !== h))) }));
  const avg = (f) => meanOf(folds.map((x) => f(x.result)));
  return { accuracy: avg((r) => r.accuracy), wronglyShown: avg((r) => r.wronglyShown), wronglyHidden: avg((r) => r.wronglyHidden), accA: folds[0].result.accuracy, accB: folds[1].result.accuracy };
}

/** Evaluates one scorer (video, phrase) → number on the development split. */
export function evaluate(score, { withPersonas = true } = {}) {
  const memo = new Map();
  const cached = (video, phrase) => {
    const key = `${video.videoId}\u0000${phrase}`;
    if (!memo.has(key)) memo.set(key, score(video, phrase));
    return memo.get(key);
  };
  const s = evaluateScorer(cached, { videos: data.videos, topics: data.topics });
  const tasks = tasksOf(cached);
  const split = allSplits(tasks);
  const all = tasks.flatMap((t) => t.scores).sort((a, b) => a - b);
  const median = all[all.length >> 1];
  const unit = Math.max(1e-9, (s.tau - median) / 2.7); // ≈ 1 for the baseline's z-scores, so its grid is the harness default
  const p = withPersonas ? personas(cached, s.tau, unit) : null;
  return { ...s, gap: s.oracleMacroF1 - s.macroF1, splitF1: split.mean, splitSd: split.sd, splitValues: split.values, unit, personas: p, score: cached, tasks };
}

const f = (x) => (x * 100).toFixed(1).padStart(5);
export const HEADER = 'variant                                              mAP  macroF1  cvF1  oracle   gap | splitF1 ±sd  | persona  shown  hidden  accA  accB';
export function row(name, r) {
  const p = r.personas;
  return `${name.padEnd(50)} ${f(r.mAP)}   ${f(r.macroF1)} ${f(r.cvMacroF1)}   ${f(r.oracleMacroF1)} ${f(r.gap)} |  ${f(r.splitF1)} ${f(r.splitSd)} |${p ? `   ${f(p.accuracy)}  ${f(p.wronglyShown)}   ${f(p.wronglyHidden)} ${f(p.accA)} ${f(p.accB)}` : ''}`;
}

/** Per-topic F1 at the global threshold next to the topic's own best F1 and best threshold. */
export function perTopic(r) {
  const out = [];
  for (const key of [...new Set(r.tasks.map((t) => t.topic))]) {
    const ts = r.tasks.filter((t) => t.topic === key);
    const rows = ts.map((t) => {
      const cands = [...new Set(t.scores)].sort((a, b) => a - b);
      let best = { f1: -1, tau: 0 };
      for (const tau of cands) { const x = prf(t.scores, t.labels, tau).f1; if (x > best.f1) best = { f1: x, tau }; }
      return { phrase: t.phrase, f1: prf(t.scores, t.labels, r.tau).f1, oracle: best.f1, oracleTau: best.tau };
    });
    out.push({ topic: key, rows });
  }
  return out;
}

/** Paired comparison over the 924 topic splits: mean difference in held-out macroF1 and the share of splits where `a` is at least as good as `b`. */
export function paired(a, b) {
  const d = a.splitValues.map((x, i) => x - b.splitValues[i]);
  return { diff: meanOf(d), winShare: d.filter((x) => x > 0).length / d.length, sd: sdOf(d) };
}
