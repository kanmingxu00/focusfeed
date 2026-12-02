/** Verifier's measurement kit: own metric code on top of eval/lib, final.mjs used only as the scorer under test. */
import { averagePrecision, evaluatePersonas, prf } from '../../../lib/metrics.mjs';
import { loadKB, loadSplit } from '../../../lib/run.mjs';
import { PARAMS, makeScorerWith, resolve } from '../final.mjs';

export const data = loadSplit('dev');
export const KB = loadKB();
export const PHRASES = [...new Set(data.topics.flatMap((t) => t.phrasings))];
export const TIERS4 = ['card', 'card+channel', 'watch', 'watch+transcript'];
export const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
export const p1 = (x) => (Number.isFinite(x) ? (100 * x).toFixed(1) : ' n/a').padStart(5);

/** Builds a scorer (memoised per video-phrase). `over` may replace videos, channels, kb or phrases. */
export async function build(cfg = {}, tier = 'card', over = {}) {
  const videos = over.videos ?? data.videos;
  const raw = await makeScorerWith(cfg)({ videos, phrases: over.phrases ?? PHRASES, tier, channels: over.channels ?? data.channels, kb: over.kb ?? KB });
  const memo = new Map();
  const score = (v, p) => { const k = `${v.videoId}\u0000${p}`; let s = memo.get(k); if (s === undefined) { s = raw(v, p); memo.set(k, s); } return s; };
  score.raw = raw;
  return score;
}

/** One task per topic × phrasing index (borderline labels ignored), as the harness does. */
export function tasksOf(score, videos = data.videos, topics = data.topics) {
  const tasks = [];
  for (const topic of topics) {
    const usable = videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
    if (!labels.some(Boolean)) continue;
    topic.phrasings.forEach((phrase, i) => tasks.push({ topic: topic.key, phrasing: i, phrase, usable, labels, scores: usable.map((v) => score(v, phrase)) }));
  }
  return tasks;
}
export const f1At = (tasks, tau) => mean(tasks.map((t) => prf(t.scores, t.labels, tau).f1));
export const mapOf = (tasks) => mean(tasks.map((t) => averagePrecision(t.scores, t.labels)));
export function bestTau(tasks, lo = 0, hi = 6, step = 0.01) { let best = { f1: -1, tau: 0 }; for (let t = lo; t <= hi; t += step) { const f = f1At(tasks, t); if (f > best.f1) best = { f1: f, tau: t }; } return best; }

export function personas(score, params = PARAMS, videos = data.videos, rule = resolve) {
  const decide = (video, persona) => rule({ allow: persona.allowPhrases.map((p) => score(video, p)), block: persona.blockPhrases.map((p) => score(video, p)) }, params);
  return evaluatePersonas(decide, { videos, topics: data.topics, personas: data.personas });
}
export function sliceOf(rows, f = () => true) {
  const r = rows.filter(f);
  return { acc: mean(r.map((x) => x.accuracy)), shown: mean(r.map((x) => x.wronglyShown)), hidden: mean(r.filter((x) => x.shouldShow > 0).map((x) => x.wronglyHidden)) };
}

/** Summary at the fixed constants: mAP, F1 at tau, weakest phrasing F1, persona accuracy / shown / hidden, weakest persona slice. */
export function summary(score, videos = data.videos, params = PARAMS) {
  const tasks = tasksOf(score, videos);
  const pr = personas(score, params, videos);
  const ph = [0, 1, 2].map((i) => ({ f1: f1At(tasks.filter((t) => t.phrasing === i), params.tau), ...sliceOf(pr.perPersona, (x) => x.phrasing === i) }));
  const hv = ['A', 'B'].map((h) => sliceOf(pr.perPersona, (x) => x.half === h));
  return { tasks, pr, mAP: mapOf(tasks), f1: f1At(tasks, params.tau), ph, hv, worstPh: Math.min(...ph.map((x) => x.f1)), acc: pr.accuracy, shown: pr.wronglyShown, hidden: pr.wronglyHidden, worstAcc: Math.min(...ph.map((x) => x.acc), ...hv.map((x) => x.acc)) };
}
export const fmt = (s) => `mAP ${p1(s.mAP)}  F1@tau ${p1(s.f1)}  worstPh ${p1(s.worstPh)} | acc ${p1(s.acc)}  shown ${p1(s.shown)}  hidden ${p1(s.hidden)}  worst slice ${p1(s.worstAcc)}`;

export function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export { PARAMS, makeScorerWith, resolve };
