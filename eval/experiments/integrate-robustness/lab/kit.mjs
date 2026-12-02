/**
 * Measurement helpers (labels are used here and only here).
 */
import { evaluatePersonas, averagePrecision, prf } from '../../../lib/metrics.mjs';
import { loadKB, loadSplit } from '../../../lib/run.mjs';

export const data = loadSplit('dev');
export const KB = loadKB();
export const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
export const ctx = (tier, extra = {}) => ({ videos: data.videos, phrases, tier, channels: data.channels, kb: KB, ...extra });

export const meanOf = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
export const p1 = (x) => (Number.isFinite(x) ? (x * 100).toFixed(1) : ' n/a').padStart(5);

export function memo(score) {
  const m = new Map();
  const f = (video, phrase) => { const key = `${video.videoId}\u0000${phrase}`; let s = m.get(key); if (s === undefined) { s = score(video, phrase); m.set(key, s); } return s; };
  Object.assign(f, score);
  return f;
}
export async function build(make, tier, extra) { return memo(await make(ctx(tier, extra))); }

export function tasksOf(score, { phrasings = [0, 1, 2], topics = data.topics, videos = data.videos } = {}) {
  const tasks = [];
  for (const topic of topics) {
    const usable = videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
    if (!labels.some(Boolean)) continue;
    for (const i of phrasings) { const phrase = topic.phrasings[i]; const scores = usable.map((v) => score(v, phrase)); tasks.push({ topic: topic.key, phrasing: i, phrase, labels, scores, videos: usable }); }
  }
  return tasks;
}
function tauGrid(tasks) {
  const all = tasks.flatMap((t) => t.scores).filter(Number.isFinite).sort((a, b) => a - b);
  const set = new Set();
  for (let q = 0.5; q <= 0.999; q += 0.0025) set.add(all[Math.min(all.length - 1, Math.floor(q * all.length))]);
  return [...set].sort((a, b) => a - b);
}
export const f1At = (tasks, tau) => meanOf(tasks.map((t) => prf(t.scores, t.labels, tau).f1));

/** Everything about a scorer at topic level. `tau0` = the fixed product threshold to report F1 at. */
export function summarize(tasks, tau0 = null) {
  const T = tauGrid(tasks);
  const keys = [...new Set(tasks.map((t) => t.topic))];
  const F = keys.map((k) => T.map((tau) => meanOf(tasks.filter((t) => t.topic === k).map((t) => prf(t.scores, t.labels, tau).f1))));
  const n = keys.length, half = n >> 1, splits = [], splitTaus = [];
  for (let mask = 0; mask < 1 << n; mask++) {
    let bits = 0; for (let i = 0; i < n; i++) bits += (mask >> i) & 1;
    if (bits !== half) continue;
    let best = -1, bj = 0;
    for (let j = 0; j < T.length; j++) { let s = 0; for (let i = 0; i < n; i++) if ((mask >> i) & 1) s += F[i][j]; if (s > best) { best = s; bj = j; } }
    let test = 0; for (let i = 0; i < n; i++) if (!((mask >> i) & 1)) test += F[i][bj];
    splits.push(test / (n - half)); splitTaus.push(T[bj]);
  }
  const harness = (() => {
    const one = (trainEven) => { let best = -1, bj = 0; for (let j = 0; j < T.length; j++) { let s = 0; for (let i = 0; i < n; i++) if ((i % 2 === 0) === trainEven) s += F[i][j]; if (s > best) { best = s; bj = j; } } let test = 0, c = 0; for (let i = 0; i < n; i++) if ((i % 2 === 0) !== trainEven) { test += F[i][bj]; c++; } return test / c; };
    return (one(true) + one(false)) / 2;
  })();
  const lotoTaus = [];
  const loto = keys.map((_, o) => { let best = -1, bj = 0; for (let j = 0; j < T.length; j++) { let s = 0; for (let i = 0; i < n; i++) if (i !== o) s += F[i][j]; if (s > best) { best = s; bj = j; } } lotoTaus.push(T[bj]); return F[o][bj]; });
  let g = -1, gj = 0; for (let j = 0; j < T.length; j++) { const s = meanOf(F.map((f) => f[j])); if (s > g) { g = s; gj = j; } }
  const sortedSplitTaus = [...splitTaus].sort((a, b) => a - b);
  return {
    mAP: meanOf(tasks.map((t) => averagePrecision(t.scores, t.labels))), macroF1: g, tau: T[gj], cv: harness, splitF1: meanOf(splits), splits, loto: meanOf(loto),
    lotoTauRange: [Math.min(...lotoTaus), Math.max(...lotoTaus)], splitTauQ: [sortedSplitTaus[Math.floor(0.1 * sortedSplitTaus.length)], sortedSplitTaus[Math.floor(0.5 * sortedSplitTaus.length)], sortedSplitTaus[Math.floor(0.9 * sortedSplitTaus.length)]],
    fixedF1: tau0 === null ? NaN : f1At(tasks, tau0),
    worstTopicF1: tau0 === null ? NaN : Math.min(...keys.map((k) => f1At(tasks.filter((t) => t.topic === k), tau0))),
    perTopic: Object.fromEntries(keys.map((k) => [k, { f1: tau0 === null ? F[keys.indexOf(k)][gj] : f1At(tasks.filter((t) => t.topic === k), tau0), ap: meanOf(tasks.filter((t) => t.topic === k).map((t) => averagePrecision(t.scores, t.labels))) }])),
    curve: (taus) => taus.map((tau) => f1At(tasks, tau)),
  };
}

/** blacklist rule: whitelist mode show iff a ≥ tau and a − b > margin; blocklist-only hide iff b ≥ tau. */
export function resolve({ allow, block }, { tau, margin = 0 }) {
  const b = block.length ? Math.max(...block) : -Infinity;
  if (!allow.length) return !(b >= tau);
  const a = Math.max(...allow);
  return a >= tau && a - b > margin;
}

export function personas(score, params, { phrasings = [0, 1, 2], resolver = resolve, subset = data.personas } = {}) {
  const decide = (video, persona) => resolver({ allow: persona.allowPhrases.map((p) => score(video, p)), block: persona.blockPhrases.map((p) => score(video, p)) }, params);
  const r = evaluatePersonas(decide, { videos: data.videos, topics: data.topics, personas: subset, phrasings });
  const by = (f) => { const rows = r.perPersona.filter(f); return { acc: meanOf(rows.map((x) => x.accuracy)), shown: meanOf(rows.map((x) => x.wronglyShown)), hidden: meanOf(rows.filter((x) => x.shouldShow > 0).map((x) => x.wronglyHidden)), n: rows.length }; };
  return { acc: r.accuracy, shown: r.wronglyShown, hidden: r.wronglyHidden, A: by((x) => x.half === 'A'), B: by((x) => x.half === 'B'), ph: [0, 1, 2].map((i) => by((x) => x.phrasing === i)), perPersona: r.perPersona, by };
}

/** One compact line: topic-level at fixed tau and tuned, persona-level at fixed params, worst slices. */
export function row(name, score, params, { phr = true } = {}) {
  const tasks = tasksOf(score);
  const s = summarize(tasks, params.tau);
  const P = personas(score, params);
  const ph = [0, 1, 2].map((i) => f1At(tasks.filter((t) => t.phrasing === i), params.tau));
  const worst = Math.min(P.A.acc, P.B.acc, ...P.ph.map((x) => x.acc));
  return {
    name, s, P, ph, worst,
    text: `${name.slice(0, 44).padEnd(44)} mAP ${p1(s.mAP)} F1* ${p1(s.macroF1)}@${s.tau.toFixed(2)} cvAll ${p1(s.splitF1)} | F1@tau ${p1(s.fixedF1)} [${ph.map(p1).join(' ')}] wT ${p1(s.worstTopicF1)} | acc ${p1(P.acc)} sh ${p1(P.shown)} hid ${p1(P.hidden)} | A ${p1(P.A.acc)} B ${p1(P.B.acc)} ph ${P.ph.map((x) => p1(x.acc)).join(' ')} | worst ${p1(worst)}`,
  };
}
export const HEADER = `${'variant'.padEnd(44)} topic level: mAP, best F1@tau*, all-split cv | F1 at the fixed tau [per phrasing] worst topic | persona at fixed params | halves, phrasings | worst slice`;
