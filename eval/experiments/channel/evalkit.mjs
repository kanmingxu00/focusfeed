/**
 * Measurement helpers for the channel track (labels are used here for MEASURING only, never in a scorer).
 *
 *  - quick(score)        harness metrics plus `cvAll`: the harness's cvMacroF1 idea averaged over ALL 462
 *                        balanced 6/6 splits of the 12 topics instead of the single even/odd split. The single
 *                        split moves by ±2 points when one threshold candidate changes; cvAll is the same
 *                        quantity with far less variance, so we select on it and report both.
 *  - pairedBootstrap     resamples videos; returns the distribution of (variant − reference) for mAP and macroF1.
 */
import { averagePrecision, evaluateScorer, prf } from '../../lib/metrics.mjs';

const meanOf = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);

export function tasksOf(score, { videos, topics }, phrasings = [0, 1, 2]) {
  const tasks = [];
  for (const topic of topics) {
    const usable = videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
    if (!labels.some(Boolean)) continue;
    for (const i of phrasings) {
      const phrase = topic.phrasings[i % topic.phrasings.length];
      tasks.push({ topic: topic.key, phrase, videos: usable, scores: usable.map((v) => score(v, phrase)), labels });
    }
  }
  return tasks;
}

function candidateTaus(tasks) {
  const all = tasks.flatMap((t) => t.scores).filter(Number.isFinite).sort((a, b) => a - b);
  const taus = new Set();
  for (let q = 0.5; q <= 0.999; q += 0.0025) taus.add(all[Math.min(all.length - 1, Math.floor(q * all.length))]);
  return [...taus];
}

function combinations(items, k) {
  const out = [];
  const rec = (start, picked) => {
    if (picked.length === k) { out.push([...picked]); return; }
    for (let i = start; i < items.length; i++) { picked.push(items[i]); rec(i + 1, picked); picked.pop(); }
  };
  rec(0, []);
  return out;
}

/** Mean transfer F1 over every balanced split of the topics (threshold picked on one half, applied to the other). */
export function cvAllSplits(tasks) {
  const taus = candidateTaus(tasks);
  const keys = [...new Set(tasks.map((t) => t.topic))];
  // per-topic mean F1 (over phrasings) at every tau
  const f1 = new Map(keys.map((k) => [k, taus.map((tau) => meanOf(tasks.filter((t) => t.topic === k).map((t) => prf(t.scores, t.labels, tau).f1)))]));
  const half = Math.floor(keys.length / 2);
  const total = [];
  for (const A of combinations(keys, half)) {
    const B = keys.filter((k) => !A.includes(k));
    const best = (group) => { let bi = 0, bv = -1; taus.forEach((_, i) => { const m = meanOf(group.map((k) => f1.get(k)[i])); if (m > bv) { bv = m; bi = i; } }); return bi; };
    const iA = best(A);
    total.push(meanOf(B.map((k) => f1.get(k)[iA])));
  }
  return meanOf(total);
}

export function quick(score, data) {
  const r = evaluateScorer(score, data);
  const tasks = tasksOf(score, data);
  return { ...r, cvAll: cvAllSplits(tasks), tasks };
}

export const pc = (x) => (Number.isFinite(x) ? (x * 100).toFixed(1).padStart(5) : '  n/a');

export function line(name, r) {
  return `${name.padEnd(48)} mAP ${pc(r.mAP)}  macroF1 ${pc(r.macroF1)}  cv ${pc(r.cvMacroF1)}  cvAll ${pc(r.cvAll)}  oracle ${pc(r.oracleMacroF1)}  tau ${r.tau.toFixed(2)}`;
}

export function perTopic(r) {
  const out = new Map();
  for (const row of r.perTopic) {
    const cur = out.get(row.topic) ?? { ap: [], f1: [], p: [], r: [] };
    cur.ap.push(row.ap); cur.f1.push(row.f1); cur.p.push(row.precision); cur.r.push(row.recall);
    out.set(row.topic, cur);
  }
  return new Map([...out].map(([k, v]) => [k, { ap: meanOf(v.ap), f1: meanOf(v.f1), precision: meanOf(v.p), recall: meanOf(v.r) }]));
}

/** Deterministic PRNG so bootstrap numbers are reproducible. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * Paired bootstrap over videos: for each resample, mAP and best-global-threshold macroF1 for both scorers.
 * Returns mean difference, the 5th/95th percentiles and the share of resamples where the variant wins.
 */
export function pairedBootstrap(scoreA, scoreB, data, { reps = 300, seed = 7 } = {}) {
  const rand = mulberry32(seed);
  const { videos, topics } = data;
  const stat = (score, sample) => {
    const tasks = [];
    for (const topic of topics) {
      const usable = sample.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
      const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
      if (!labels.some(Boolean)) continue;
      for (const phrase of topic.phrasings) tasks.push({ scores: usable.map((v) => score(v, phrase)), labels });
    }
    const taus = candidateTaus(tasks).filter((_, i) => i % 3 === 0);
    let best = -1;
    for (const tau of taus) best = Math.max(best, meanOf(tasks.map((t) => prf(t.scores, t.labels, tau).f1)));
    return { mAP: meanOf(tasks.map((t) => averagePrecision(t.scores, t.labels))), macroF1: best };
  };
  const dM = [], dF = [];
  for (let r = 0; r < reps; r++) {
    const sample = videos.map(() => videos[Math.floor(rand() * videos.length)]);
    const a = stat(scoreA, sample), b = stat(scoreB, sample);
    dM.push(b.mAP - a.mAP); dF.push(b.macroF1 - a.macroF1);
  }
  const summary = (d) => { const s = [...d].sort((x, y) => x - y); return { mean: meanOf(d), p5: s[Math.floor(0.05 * s.length)], p95: s[Math.floor(0.95 * s.length)], wins: d.filter((x) => x > 0).length / d.length }; };
  return { mAP: summary(dM), macroF1: summary(dF) };
}
