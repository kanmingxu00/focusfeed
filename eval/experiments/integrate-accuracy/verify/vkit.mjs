// Verifier's own measurement helpers (labels are read here only).
import { prf, averagePrecision, evaluatePersonas } from '../../../lib/metrics.mjs';
import { loadSplit, loadKB } from '../../../lib/run.mjs';

export const data = loadSplit('dev');
export const kb = loadKB();
export const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
export const ctx = (tier, over = {}) => ({ videos: data.videos, phrases, tier, channels: data.channels, kb, ...over });
export const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
export const p1 = (x, w = 5) => (Number.isFinite(x) ? (x * 100).toFixed(1) : 'n/a').padStart(w);

export function tasksOf(score, videos = data.videos, topics = data.topics) {
  const tasks = [];
  for (const topic of topics) {
    const usable = videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
    if (!labels.some(Boolean)) continue;
    topic.phrasings.forEach((phrase, idx) => tasks.push({ topic: topic.key, phrase, idx, labels, videos: usable, scores: usable.map((v) => score(v, phrase)) }));
  }
  return tasks;
}
const GRID = []; for (let t = 0; t <= 9.0001; t += 0.02) GRID.push(+t.toFixed(2));
/** per-topic F1 (mean over phrasings) on a fixed threshold grid 0..9 step 0.02 (different from the harness's quantile grid) */
function curves(tasks, grid = GRID) {
  const keys = [...new Set(tasks.map((t) => t.topic))];
  return { keys, F: keys.map((k) => grid.map((tau) => mean(tasks.filter((t) => t.topic === k).map((t) => prf(t.scores, t.labels, tau).f1)))) };
}
export function f1At(tasks, tau) { const keys = [...new Set(tasks.map((t) => t.topic))]; return mean(keys.map((k) => mean(tasks.filter((t) => t.topic === k).map((t) => prf(t.scores, t.labels, tau).f1)))); }
export function perTopicAt(tasks, tau) { const keys = [...new Set(tasks.map((t) => t.topic))]; return Object.fromEntries(keys.map((k) => { const rows = tasks.filter((t) => t.topic === k).map((t) => prf(t.scores, t.labels, tau)); return [k, { f1: mean(rows.map((r) => r.f1)), p: mean(rows.map((r) => r.precision)), r: mean(rows.map((r) => r.recall)), fp: rows.reduce((a, r) => a + r.fp, 0), fn: rows.reduce((a, r) => a + r.fn, 0) }]; })); }
/** all balanced halvings: threshold chosen on one half of the topics, F1 on the other; also best global tau and leave-one-topic-out */
export function cv(tasks, shift = 0) {
  const grid = GRID.map((g) => g + shift);
  const { keys, F } = curves(tasks, grid);
  const n = keys.length, half = n >> 1, out = [], chosen = [];
  for (let mask = 0; mask < 1 << n; mask++) {
    let bits = 0; for (let i = 0; i < n; i++) bits += (mask >> i) & 1;
    if (bits !== half) continue;
    let best = -1, bj = 0;
    for (let j = 0; j < grid.length; j++) { let s = 0; for (let i = 0; i < n; i++) if ((mask >> i) & 1) s += F[i][j]; if (s > best + 1e-12) { best = s; bj = j; } }
    let test = 0; for (let i = 0; i < n; i++) if (!((mask >> i) & 1)) test += F[i][bj];
    out.push(test / (n - half)); chosen.push(grid[bj]);
  }
  let g = -1, gj = 0; for (let j = 0; j < grid.length; j++) { const s = mean(F.map((f) => f[j])); if (s > g + 1e-12) { g = s; gj = j; } }
  // leave one topic out
  const loo = [], looTau = [];
  for (let k = 0; k < n; k++) { let best = -1, bj = 0; for (let j = 0; j < grid.length; j++) { let s = 0; for (let i = 0; i < n; i++) if (i !== k) s += F[i][j]; if (s > best + 1e-12) { best = s; bj = j; } } loo.push(F[k][bj]); looTau.push(grid[bj]); }
  chosen.sort((a, b) => a - b);
  return { cvAll: mean(out), bestTau: grid[gj], bestF1: g, loo: mean(loo), looTau, tauP10: chosen[Math.floor(chosen.length * 0.1)], tauP50: chosen[chosen.length >> 1], tauP90: chosen[Math.floor(chosen.length * 0.9)], mAP: mean(tasks.map((t) => averagePrecision(t.scores, t.labels))) };
}
export function personas(score, rule, params, subset = data.personas, videos = data.videos) {
  const decide = (video, persona) => rule({ allow: persona.allowPhrases.map((p) => score(video, p)), block: persona.blockPhrases.map((p) => score(video, p)) }, params);
  const r = evaluatePersonas(decide, { videos, topics: data.topics, personas: subset });
  const agg = (rows) => ({ acc: mean(rows.map((x) => x.accuracy)), shown: mean(rows.map((x) => x.wronglyShown)), hidden: mean(rows.filter((x) => x.shouldShow > 0).map((x) => x.wronglyHidden)), errs: rows.reduce((a, x) => a + x.errors.length, 0), fp: rows.reduce((a, x) => a + x.errors.filter((e) => e.kind === 'wrongly shown').length, 0), fn: rows.reduce((a, x) => a + x.errors.filter((e) => e.kind === 'wrongly hidden').length, 0) });
  const group = (f) => { const m = {}; for (const row of r.perPersona) (m[f(row)] ??= []).push(row); return Object.fromEntries(Object.entries(m).map(([k, rows]) => [k, agg(rows)])); };
  return { ...agg(r.perPersona), half: group((x) => x.half), phr: group((x) => x.phrasing), byName: group((x) => x.persona), rows: r.perPersona };
}
export function memo(score) { const m = new Map(); return (v, p) => { const k = `${v.videoId}\u0000${p}`; if (!m.has(k)) m.set(k, score(v, p)); return m.get(k); }; }
