/**
 * Threshold-aware evaluation.
 *
 * A tie-breaker needs to know the threshold: "fetch comments only when the watch score is within δ of τ".
 * The harness scores a video without knowing τ, so this kit evaluates a decision function
 *
 *     scoreAt(video, phrase, τ) → number     (the video is shown for the topic iff the result ≥ τ)
 *
 * under the same protocol as the harness: macro-F1 over topic × phrasing, the threshold chosen on one half
 * of the topics and applied to the other, and personas tuned on one half and tested on the other.
 * Thresholds are searched on the product's own slider grid (0.05 steps). A scorer that ignores τ is an
 * ordinary harness scorer, so the baseline and "always" variants go through exactly the same code.
 */
import { resolve } from '../../lib/baseline.mjs';
import { evaluatePersonas, prf } from '../../lib/metrics.mjs';
import { data } from './evalkit.mjs';

const TAUS = Array.from({ length: 81 }, (_, i) => +(1 + i * 0.05).toFixed(2)); // 1.00 … 5.00
const meanOf = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

export function tasksFor(videos = data.videos, topics = data.topics) {
  const tasks = [];
  for (const topic of topics) {
    const usable = videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
    if (!labels.some(Boolean)) continue;
    for (const phrase of topic.phrasings) tasks.push({ topic: topic.key, phrase, usable, labels });
  }
  return tasks;
}

const f1At = (scoreAt, tasks, tau) => meanOf(tasks.map((t) => prf(t.usable.map((v) => scoreAt(v, t.phrase, tau)), t.labels, tau).f1));
function best(scoreAt, tasks) {
  let b = { tau: TAUS[0], f1: -1 };
  for (const tau of TAUS) { const f1 = f1At(scoreAt, tasks, tau); if (f1 > b.f1) b = { tau, f1 }; }
  return b;
}

export function evaluateAt(scoreAt, { videos = data.videos, topics = data.topics, personas = true, fetched = null, blockScoreAt = scoreAt } = {}) {
  const tasks = tasksFor(videos, topics);
  const keys = [...new Set(tasks.map((t) => t.topic))];
  const inA = new Set(keys.filter((_, i) => i % 2 === 0));
  const A = tasks.filter((t) => inA.has(t.topic)), B = tasks.filter((t) => !inA.has(t.topic));
  const g = best(scoreAt, tasks);
  const decisions = new Map();
  let cv = 0;
  const cvTaus = [];
  for (const [train, test] of [[A, B], [B, A]]) {
    const { tau } = best(scoreAt, train);
    cvTaus.push(tau);
    cv += f1At(scoreAt, test, tau) / 2;
    for (const t of test) t.usable.forEach((v, i) => decisions.set(`${v.videoId}|${t.topic}|${t.phrase}`, { shown: scoreAt(v, t.phrase, tau) >= tau, label: t.labels[i], video: v, topic: t.topic, phrase: t.phrase, tau }));
  }
  const out = { macroF1: g.f1, tau: g.tau, cvMacroF1: cv, cvTaus, decisions };
  if (personas) out.personas = personaCV(scoreAt, g.tau, fetched, blockScoreAt);
  return out;
}

function personaCV(scoreAt, tau0, fetched, blockScoreAt = scoreAt) {
  const { videos, topics, personas } = data;
  const grid = [];
  for (const dt of [-0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6]) for (const margin of [0, 0.5, 1, 2, 1e9]) for (const db of [0, 0.5, 1]) grid.push({ tau: +(tau0 + dt).toFixed(2), tauBlock: +(tau0 + dt + db).toFixed(2), margin });
  const decideWith = (params) => (video, persona) => resolve({
    allow: persona.allowPhrases.map((p) => scoreAt(video, p, params.tau)),
    block: persona.blockPhrases.map((p) => blockScoreAt(video, p, params.tauBlock)),
  }, params);
  const run = (subset, params) => evaluatePersonas(decideWith(params), { videos, topics, personas: subset });
  const folds = ['A', 'B'].map((h) => {
    const train = personas.filter((p) => p.half !== h), test = personas.filter((p) => p.half === h);
    const params = grid.map((params) => ({ params, accuracy: run(train, params).accuracy })).sort((a, b) => b.accuracy - a.accuracy)[0].params;
    const result = run(test, params);
    // how often would the extra request fire? (share of persona × video pairs with any listed topic in the band)
    let fetches = 0, pairs = 0;
    if (fetched) for (const p of result.perPersona) for (const v of videos) {
      pairs++;
      if (p.allow.some((ph) => fetched(v, ph, params.tau, 'allow')) || p.block.some((ph) => fetched(v, ph, params.tauBlock, 'block'))) fetches++;
    }
    return { half: h, params, result, fetchRate: pairs ? fetches / pairs : 0 };
  });
  const avg = (f) => meanOf(folds.map((x) => f(x.result)));
  const errors = new Set();
  for (const f of folds) for (const p of f.result.perPersona) for (const e of p.errors) errors.add(`${p.persona}|${p.phrasing}|${e.videoId}|${e.kind}`);
  return { accuracy: avg((r) => r.accuracy), wronglyShown: avg((r) => r.wronglyShown), wronglyHidden: avg((r) => r.wronglyHidden), errors, fetchRate: meanOf(folds.map((f) => f.fetchRate)), folds };
}

/** Paired bootstrap over videos: distribution of (variant − baseline) for cvMacroF1 and best-threshold macroF1. */
export function pairedBootstrap(baseAt, varAt, { reps = 200, seed = 7 } = {}) {
  let s = seed;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const dCv = [], dF1 = [];
  const { videos } = data;
  for (let r = 0; r < reps; r++) {
    const sample = videos.map(() => videos[Math.floor(rnd() * videos.length)]);
    const b = evaluateAt(baseAt, { videos: sample, personas: false }), v = evaluateAt(varAt, { videos: sample, personas: false });
    dCv.push(v.cvMacroF1 - b.cvMacroF1); dF1.push(v.macroF1 - b.macroF1);
  }
  const summary = (xs) => { const t = [...xs].sort((a, b) => a - b); return { mean: meanOf(xs), lo: t[Math.floor(0.05 * t.length)], hi: t[Math.floor(0.95 * t.length)], pPositive: xs.filter((x) => x > 0).length / xs.length }; };
  return { cv: summary(dCv), f1: summary(dF1) };
}
