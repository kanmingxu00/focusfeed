// Independent verification kit for the comments track. Scoring pieces never read labels; labels are used
// only by the measuring code below (tasks / fix-break counts).
import { makeBaselineScorer, resolve } from '../../../lib/baseline.mjs';
import { fieldsFor } from '../../../lib/data.mjs';
import { loadSplit } from '../../../lib/run.mjs';
import { prf, averagePrecision } from '../../../lib/metrics.mjs';

export const data = loadSplit('dev');
export const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();

/** Prepares watch scores and per-comment scores (first 20 comments, YouTube order). `permute` = placebo: comments of another video. */
export async function prepare({ permute = null } = {}) {
  const { videos, channels } = data;
  const watch = await makeBaselineScorer({ videos, phrases, tier: 'watch', channels });
  const raw = videos.map((v) => (fieldsFor(v, 'watch+comments', channels).comments ?? []).map((c) => clean(c.text)).filter(Boolean));
  const commentsOf = new Map(videos.map((v, i) => [v.videoId, raw[permute ? permute[i] : i]]));
  const asCard = (text) => ({ videoId: `comment:${text}`, title: text, channel: '' });
  const cs = await makeBaselineScorer({ videos: [...new Set(raw.flat())].map(asCard), phrases, tier: 'card', channels: {} });
  const memo = new Map();
  const W = (v, p) => { const k = v.videoId + '\0' + p; let s = memo.get(k); if (s === undefined) { s = watch(v, p); memo.set(k, s); } return s; };
  const cmemo = new Map();
  const CS = (v, p) => { const k = v.videoId + '\0' + p; let s = cmemo.get(k); if (!s) { s = commentsOf.get(v.videoId).map((t) => cs(asCard(t), p)); cmemo.set(k, s); } return s; };
  return { W, CS, commentsOf };
}

export const DEFAULTS = { take: 12, top: 3, minC: 3, floor: 3.5, wmin: 2.0, cap: 1.5 };
export function evidence(ctx, v, p, { take, top, minC }) {
  const s = ctx.CS(v, p).slice(0, take);
  if (s.length < minC) return null;
  const r = [...s].sort((a, b) => b - a).slice(0, top);
  return r.reduce((a, b) => a + b, 0) / r.length;
}
export function rule(ctx, o = {}) {
  const q = { ...DEFAULTS, ...o };
  return (v, p) => {
    const w = ctx.W(v, p);
    if (w < q.wmin) return w;
    const c = evidence(ctx, v, p, q);
    if (c === null || c < q.floor) return w;
    return Math.max(w, Math.min(c, w + q.cap));
  };
}

/** Tasks: one per topic × phrasing index. */
export function tasks(phrasings = [0, 1, 2]) {
  const out = [];
  for (const topic of data.topics) {
    const usable = data.videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
    if (!labels.some(Boolean)) continue;
    for (const i of phrasings) out.push({ topic: topic.key, pi: i, phrase: topic.phrasings[i], usable, labels });
  }
  return out;
}
export const TAUS = []; for (let t = 1.0; t <= 4.5001; t += 0.05) TAUS.push(+t.toFixed(2));
/** Per task: F1 at every tau of the fixed grid, and AP. */
export function f1Table(score, ts) {
  return ts.map((t) => { const s = t.usable.map((v) => score(v, t.phrase)); return { topic: t.topic, pi: t.pi, f1: TAUS.map((tau) => prf(s, t.labels, tau).f1), ap: averagePrecision(s, t.labels) }; });
}
export const meanOf = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
export function bestIdx(rows) { let bi = 0, bf = -1; TAUS.forEach((_, i) => { const f = meanOf(rows.map((r) => r.f1[i])); if (f > bf) { bf = f; bi = i; } }); return { i: bi, f1: bf }; }
export function fixBreak(base, score, ts, tau) {
  let fix = 0, brk = 0; const pf = new Set(), pb = new Set();
  for (const t of ts) t.usable.forEach((v, i) => {
    const a = base(v, t.phrase) >= tau, b = score(v, t.phrase) >= tau;
    if (a !== b) { if (b === t.labels[i]) { fix++; pf.add(v.videoId + t.topic); } else { brk++; pb.add(v.videoId + t.topic); } }
  });
  return { fix, brk, dfix: pf.size, dbrk: pb.size };
}
export { resolve };
export const pc = (x) => (x * 100).toFixed(1);
