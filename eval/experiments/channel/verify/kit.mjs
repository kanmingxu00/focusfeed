/**
 * Verifier's own, independent re-implementation of the "channel lift" plus measurement helpers.
 * Labels / sourceKind are used for MEASUREMENT only, never inside a scorer.
 * Videos are read only through fieldsFor(video, tier, channels).
 */
import { makeBaselineScorer } from '../../../lib/baseline.mjs';
import { fieldsFor } from '../../../lib/data.mjs';
import { averagePrecision, prf } from '../../../lib/metrics.mjs';

export const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
export const meanOf = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
export const pc = (x) => (Number.isFinite(x) ? (x * 100).toFixed(1).padStart(5) : '  n/a');

/** Raw material: b(v,p) and the per-upload title scores u(v,p) (most recent first, the video itself excluded). */
export async function build({ videos, phrases, tier, channels }) {
  const fields = new Map(videos.map((v) => [v.videoId, fieldsFor(v, tier, channels)]));
  const base = await makeBaselineScorer({ videos, phrases, tier, channels });
  const titles = new Set();
  for (const f of fields.values()) for (const r of f.channelRecent ?? []) if (clean(r.title)) titles.add(clean(r.title));
  const pseudo = new Map([...titles].map((t) => [t, { videoId: `text:${t}`, title: t, channel: '' }]));
  const textBase = await makeBaselineScorer({ videos: [...pseudo.values()], phrases, tier: 'card', channels: {} });
  const memoT = new Map();
  const textScore = (t, p) => { const k = `${t}\u0000${p}`; if (!memoT.has(k)) memoT.set(k, textBase(pseudo.get(t), p)); return memoT.get(k); };
  const memoB = new Map();
  const b = (v, p) => { const k = `${v.videoId}\u0000${p}`; if (!memoB.has(k)) memoB.set(k, base(v, p)); return memoB.get(k); };
  const uploadTitles = (v) => (fields.get(v.videoId).channelRecent ?? []).map((r) => clean(r.title)).filter(Boolean);
  const u = (v, p, titlesOverride) => (titlesOverride ?? uploadTitles(v)).map((t) => ({ title: t, score: textScore(t, p) }));
  return { fields, b, u, uploadTitles, textScore };
}

export const topKMean = (xs, k) => { if (!xs.length) return null; const s = [...xs].sort((a, c) => c - a).slice(0, k); return meanOf(s); };

/** s = max(b, b + w (c − b)), c = mean of the k best of the first n upload scores. */
export function liftScorer(F, { k = 3, w = 0.5, n = 15, titlesOf = null, gate = null } = {}) {
  const memo = new Map();
  return (v, p) => {
    const key = `${v.videoId}\u0000${p}`;
    if (memo.has(key)) return memo.get(key);
    const b = F.b(v, p);
    let s = b;
    if (!gate || (b >= gate.tau - gate.delta && b < gate.tau)) {
      const ups = F.u(v, p, titlesOf ? titlesOf(v) : undefined).slice(0, n).map((x) => x.score);
      const c = topKMean(ups, k);
      if (c !== null) s = Math.max(b, b + w * (c - b));
    }
    memo.set(key, s);
    return s;
  };
}

export function tasksOf(score, { videos, topics }, phrasings = [0, 1, 2]) {
  const tasks = [];
  for (const topic of topics) {
    const usable = videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
    if (!labels.some(Boolean)) continue;
    for (const i of phrasings) {
      const phrase = topic.phrasings[i % topic.phrasings.length];
      const scores = usable.map((v) => score(v, phrase));
      tasks.push({ topic: topic.key, phrase, videos: usable, scores, labels, ap: averagePrecision(scores, labels) });
    }
  }
  return tasks;
}

export function candidateTaus(tasks) {
  const all = tasks.flatMap((t) => t.scores).filter(Number.isFinite).sort((a, b) => a - b);
  const taus = new Set();
  for (let q = 0.5; q <= 0.999; q += 0.0025) taus.add(all[Math.min(all.length - 1, Math.floor(q * all.length))]);
  return [...taus];
}

export function bestTau(tasks, taus = candidateTaus(tasks)) {
  let best = { tau: 0, macroF1: -1 };
  for (const tau of taus) { const m = meanOf(tasks.map((t) => prf(t.scores, t.labels, tau).f1)); if (m > best.macroF1) best = { tau, macroF1: m }; }
  return best;
}

export const f1At = (tasks, tau) => meanOf(tasks.map((t) => prf(t.scores, t.labels, tau).f1));

/** Leave-one-topic-out: threshold from the other 11 topics, F1 on the held-out topic. Also returns the chosen taus. */
export function loto(tasks) {
  const keys = [...new Set(tasks.map((t) => t.topic))];
  const taus = candidateTaus(tasks);
  const rows = keys.map((k) => {
    const { tau } = bestTau(tasks.filter((t) => t.topic !== k), taus);
    return { topic: k, tau, f1: f1At(tasks.filter((t) => t.topic === k), tau) };
  });
  return { f1: meanOf(rows.map((r) => r.f1)), rows };
}

function combinations(items, k) {
  const out = [];
  const rec = (start, picked) => { if (picked.length === k) { out.push([...picked]); return; } for (let i = start; i < items.length; i++) { picked.push(items[i]); rec(i + 1, picked); picked.pop(); } };
  rec(0, []);
  return out;
}

/** Threshold from one half of the topics applied to the other half, over all balanced splits. */
export function cvAll(tasks) {
  const taus = candidateTaus(tasks);
  const keys = [...new Set(tasks.map((t) => t.topic))];
  const f1 = new Map(keys.map((k) => [k, taus.map((tau) => f1At(tasks.filter((t) => t.topic === k), tau))]));
  const total = [];
  for (const A of combinations(keys, Math.floor(keys.length / 2))) {
    const B = keys.filter((k) => !A.includes(k));
    let bi = 0, bv = -1;
    taus.forEach((_, i) => { const m = meanOf(A.map((k) => f1.get(k)[i])); if (m > bv) { bv = m; bi = i; } });
    total.push(meanOf(B.map((k) => f1.get(k)[bi])));
  }
  return meanOf(total);
}

export function evenOddCv(tasks) {
  const keys = [...new Set(tasks.map((t) => t.topic))];
  const halfA = new Set(keys.filter((_, i) => i % 2 === 0));
  const A = tasks.filter((t) => halfA.has(t.topic)), B = tasks.filter((t) => !halfA.has(t.topic));
  const cross = (train, test) => f1At(test, bestTau(train).tau);
  return (cross(A, B) + cross(B, A)) / 2;
}

export function summary(score, data, phrasings = [0, 1, 2]) {
  const tasks = tasksOf(score, data, phrasings);
  const g = bestTau(tasks);
  return { tasks, mAP: meanOf(tasks.map((t) => t.ap)), macroF1: g.macroF1, tau: g.tau, cv: evenOddCv(tasks), cvAll: cvAll(tasks), loto: loto(tasks).f1 };
}

export const line = (name, r) => `${name.padEnd(46)} mAP ${pc(r.mAP)}  macroF1 ${pc(r.macroF1)}  cv ${pc(r.cv)}  cvAll ${pc(r.cvAll)}  loto ${pc(r.loto)}  tau ${r.tau.toFixed(2)}`;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
