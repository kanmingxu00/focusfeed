// Step 14: the band diagnostic says comments separate positives from negatives just ABOVE the threshold
// (AUC 0.78). Can a plain veto use that?  Hide a video that passed (τ ≤ S_w ≤ τ + 1) when its comment
// evidence is below θ. Fixed thresholds; counts are fixed false alarms / new misses (distinct video × topic).
// Run: node eval/experiments/comments/14-veto.mjs
import { prf } from '../../lib/metrics.mjs';
import { AGG, prepare, select } from './common.mjs';
import { data, pct } from './evalkit.mjs';
import { tasksFor } from './taukit.mjs';

const { videos, topics, channels } = data;
const ctx = await prepare({ videos, phrases: [...new Set(topics.flatMap((t) => t.phrasings))], tier: 'watch+comments', channels });
const tasks = tasksFor();
const TAUS = [2.0, 2.5, 3.0, 3.5];
console.log(''.padEnd(34) + TAUS.map((t) => `τ=${t.toFixed(1)}`.padEnd(26)).join(''));
console.log('baseline watch'.padEnd(34) + TAUS.map((tau) => pct(tasks.reduce((a, t) => a + prf(t.usable.map((v) => ctx.base(v, t.phrase)), t.labels, tau).f1, 0) / tasks.length).padEnd(26)).join(''));
for (const [agg, take] of [['top3', 12], ['top3', 20], ['centroid', 20], ['mean', 20]]) for (const theta of [0.5, 1, 1.5, 2, 2.5]) {
  const perTopic = new Map();
  const cells = TAUS.map((tau) => {
    let fix = 0, brk = 0; const pf = new Set(), pb = new Set();
    const f1 = tasks.reduce((a, t) => a + prf(t.usable.map((v, i) => {
      const s = ctx.base(v, t.phrase);
      if (s < tau) return 0;
      if (s - tau > 1) return 1;
      const cs = select(ctx.comments(v), { take });
      if (cs.length < 3 || AGG[agg](ctx, cs, t.phrase) >= theta) return 1;
      if (t.labels[i]) { brk++; pb.add(v.videoId + t.topic); } else { fix++; pf.add(v.videoId + t.topic); }
      if (tau === 3.0) { const r = perTopic.get(t.topic) ?? [0, 0]; r[t.labels[i] ? 1 : 0]++; perTopic.set(t.topic, r); }
      return 0;
    }), t.labels, 0.5).f1, 0) / tasks.length;
    return `${pct(f1)} ${fix}/${brk} (${pf.size}/${pb.size})`.padEnd(26);
  });
  console.log(`veto ${agg} of ${take} < ${theta}`.padEnd(34) + cells.join('') + (agg === 'top3' && take === 20 && theta === 2 ? '\n      at τ=3 by topic (fixed/broken): ' + [...perTopic].map(([k, [a, b]]) => `${k} ${a}/${b}`).join(', ') : ''));
}
