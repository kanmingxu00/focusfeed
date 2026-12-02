// Step 4: inside the "close call" band around the threshold, can comments tell positives from negatives at all?
// AUC = probability that a random in-band positive outranks a random in-band negative (0.5 = coin flip).
// The threshold for each topic comes from the baseline on the OTHER half of the topics (no peeking).
// Run: node eval/experiments/comments/04-band-diagnostic.mjs
import { evaluateScorer } from '../../lib/metrics.mjs';
import { AGG, prepare, select } from './common.mjs';
import { data } from './evalkit.mjs';

const { videos, topics, channels } = data;
const phrases = [...new Set(topics.flatMap((t) => t.phrasings))];
const ctx = await prepare({ videos, phrases, tier: 'watch+comments', channels });
const A = topics.filter((_, i) => i % 2 === 0), B = topics.filter((_, i) => i % 2 === 1);
const tauOf = new Map();
for (const [train, test] of [[A, B], [B, A]]) { const tau = evaluateScorer(ctx.base, { videos, topics: train }).tau; for (const t of test) tauOf.set(t.key, tau); }
console.log('baseline thresholds per half:', [...new Set(tauOf.values())].map((x) => x.toFixed(2)).join(', '));

function auc(pos, neg) {
  if (!pos.length || !neg.length) return NaN;
  let s = 0;
  for (const p of pos) for (const n of neg) s += p > n ? 1 : p === n ? 0.5 : 0;
  return s / (pos.length * neg.length);
}
// AUC is computed inside each half of the topics (one threshold per half) and pair-weighted, so a
// difference between the two halves' thresholds cannot masquerade as discrimination.
const halfOf = new Map([...A.map((t) => [t.key, 'A']), ...B.map((t) => [t.key, 'B'])]);
const feats = {
  watch: (v, p) => ctx.base(v, p),
  top3: (v, p) => AGG.top3(ctx, select(ctx.comments(v)), p),
  'top3 ≥8w': (v, p) => AGG.top3(ctx, select(ctx.comments(v), { minWords: 8 }), p),
  max: (v, p) => AGG.max(ctx, select(ctx.comments(v)), p),
  mean: (v, p) => AGG.mean(ctx, select(ctx.comments(v)), p),
  centroid: (v, p) => AGG.centroid(ctx, select(ctx.comments(v)), p),
  likeTop3: (v, p) => AGG.likeTop3(ctx, select(ctx.comments(v)), p),
  'watch+top3': (v, p) => { const c = AGG.top3(ctx, select(ctx.comments(v)), p); return c === null ? null : (ctx.base(v, p) + c) / 2; },
};
for (const [lo, hi, label] of [[-0.5, 0.5, '|s-τ| ≤ 0.5'], [-1, 1, '|s-τ| ≤ 1.0'], [-1.5, 1.5, '|s-τ| ≤ 1.5'], [-1, 0, 'just below: τ-1 ≤ s < τ'], [-2, 0, 'below: τ-2 ≤ s < τ'], [0, 1, 'just above: τ ≤ s ≤ τ+1'], [-1e9, 1e9, 'everything']]) {
  const rows = [];
  let withComments = 0;
  const perTopic = new Map();
  for (const t of topics) for (const p of t.phrasings) for (const v of videos) {
    const l = v.labels?.[t.key] ?? 'no'; if (l === 'borderline') continue;
    const d = ctx.base(v, p) - tauOf.get(t.key);
    if (d < lo || d > hi || (lo < 0 && hi === 0 && d === 0)) continue;
    rows.push({ v, p, pos: l === 'yes', topic: t.key });
    if (ctx.comments(v).length) withComments++;
    const c = perTopic.get(t.key) ?? [0, 0]; c[l === 'yes' ? 0 : 1]++; perTopic.set(t.key, c);
  }
  const nPos = rows.filter((r) => r.pos).length;
  console.log(`\n${label}: ${rows.length} decisions (${(100 * rows.length / (videos.length * 36)).toFixed(1)}% of all), ${nPos} positive / ${rows.length - nPos} negative; ${withComments} have comments`);
  console.log('   by topic (pos/neg): ' + [...perTopic].map(([k, [a, b]]) => `${k} ${a}/${b}`).join(', '));
  const usable = rows.filter((r) => ctx.comments(r.v).length);
  console.log('   AUC within band: ' + Object.entries(feats).map(([name, f]) => {
    let num = 0, den = 0;
    for (const h of ['A', 'B']) {
      const u = usable.filter((r) => halfOf.get(r.topic) === h);
      const pos = u.filter((r) => r.pos).map((r) => f(r.v, r.p)), neg = u.filter((r) => !r.pos).map((r) => f(r.v, r.p));
      if (pos.length && neg.length) { num += auc(pos, neg) * pos.length * neg.length; den += pos.length * neg.length; }
    }
    return `${name} ${(num / den).toFixed(3)}`;
  }).join(' | '));
}
