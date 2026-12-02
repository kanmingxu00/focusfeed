/**
 * A steadier evaluator for comparing fusion rules (measurement only; never used inside a scorer).
 *
 * The harness's cvMacroF1 uses ONE split of the 12 topics into halves, and the threshold it picks can
 * jump between plateaus on float noise (the same scores gave 74.9 and 76.2 in two runs of ours).
 * cvAll averages the same quantity over all 462 ways to split 12 topics into two halves of six.
 * The paired bootstrap resamples videos and reports how often rule A beats rule B.
 */
import { averagePrecision, prf } from '../../lib/metrics.mjs';
import { loadSplit } from '../../lib/run.mjs';
import { buildEvidence } from './lib.mjs';

export const data = loadSplit('dev');
export const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
const meanOf = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

export function tasksFor(score, videos = data.videos, topics = data.topics) {
  const tasks = [];
  for (const topic of topics) {
    const usable = videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
    if (!labels.some(Boolean)) continue;
    for (const phrase of topic.phrasings) tasks.push({ topic: topic.key, phrase, videos: usable, labels, scores: usable.map((v) => score(v, phrase)) });
  }
  return tasks;
}

function taus(tasks) {
  const all = tasks.flatMap((t) => t.scores).filter(Number.isFinite).sort((a, b) => a - b);
  const out = new Set();
  for (let q = 0.5; q <= 0.999; q += 0.0025) out.add(all[Math.min(all.length - 1, Math.floor(q * all.length))]);
  return [...out];
}

let SPLITS = null;
function halves(n) {
  if (SPLITS?.n === n) return SPLITS.list;
  const list = [];
  for (let mask = 0; mask < 1 << n; mask++) { let c = 0; for (let i = 0; i < n; i++) c += (mask >> i) & 1; if (c === Math.floor(n / 2) && (mask & 1)) list.push(mask); }
  SPLITS = { n, list };
  return list;
}

export function summarize(tasks) {
  const T = taus(tasks);
  const f1 = tasks.map((t) => T.map((tau) => prf(t.scores, t.labels, tau).f1)); // task × tau
  const keys = [...new Set(tasks.map((t) => t.topic))];
  const topicF1 = keys.map((k) => { const rows = f1.filter((_, i) => tasks[i].topic === k); return T.map((_, j) => meanOf(rows.map((r) => r[j]))); }); // topic × tau
  const best = (rows) => { let bj = 0, bv = -1; for (let j = 0; j < T.length; j++) { const v = meanOf(rows.map((r) => r[j])); if (v > bv) { bv = v; bj = j; } } return bj; };
  const gj = best(topicF1);
  let cv = 0, n = 0;
  for (const mask of halves(keys.length)) {
    const A = topicF1.filter((_, i) => (mask >> i) & 1), B = topicF1.filter((_, i) => !((mask >> i) & 1));
    const ja = best(A), jb = best(B);
    cv += (meanOf(B.map((r) => r[ja])) + meanOf(A.map((r) => r[jb]))) / 2; n++;
  }
  const aps = tasks.map((t) => averagePrecision(t.scores, t.labels));
  return {
    mAP: meanOf(aps), macroF1: meanOf(topicF1.map((r) => r[gj])), tau: T[gj], cvAll: cv / n,
    oracle: meanOf(topicF1.map((r) => Math.max(...r))),
    perTopic: Object.fromEntries(keys.map((k, i) => [k, { ap: meanOf(aps.filter((_, j) => tasks[j].topic === k)), f1: topicF1[i][gj] }])),
  };
}

/** Deterministic PRNG so every rule sees the same bootstrap resamples. */
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/**
 * Paired bootstrap over videos: returns mean and 90% interval of (A − B) for mAP and for macro-F1 at a threshold
 * transferred from the full-sample fit of each rule (so it measures ranking + calibration, not threshold luck).
 */
export function pairedBootstrap(scoreA, scoreB, { B = 300, seed = 7 } = {}) {
  const rand = rng(seed);
  const tauA = summarize(tasksFor(scoreA)).tau, tauB = summarize(tasksFor(scoreB)).tau;
  const dAP = [], dF1 = [];
  for (let b = 0; b < B; b++) {
    const sample = Array.from({ length: data.videos.length }, () => data.videos[Math.floor(rand() * data.videos.length)]);
    const ta = tasksFor(scoreA, sample), tb = tasksFor(scoreB, sample);
    dAP.push(meanOf(ta.map((t) => averagePrecision(t.scores, t.labels))) - meanOf(tb.map((t) => averagePrecision(t.scores, t.labels))));
    dF1.push(meanOf(ta.map((t) => prf(t.scores, t.labels, tauA).f1)) - meanOf(tb.map((t) => prf(t.scores, t.labels, tauB).f1)));
  }
  const q = (xs, p) => [...xs].sort((a, b) => a - b)[Math.floor(p * (xs.length - 1))];
  const pack = (xs) => ({ mean: meanOf(xs), lo: q(xs, 0.05), hi: q(xs, 0.95), pWin: xs.filter((x) => x > 0).length / xs.length });
  return { mAP: pack(dAP), f1: pack(dF1) };
}

export async function evidenceFor(tier) { return buildEvidence({ videos: data.videos, phrases, tier, channels: data.channels }); }
export const p1 = (x) => (x * 100).toFixed(1).padStart(5);
