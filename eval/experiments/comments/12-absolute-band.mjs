// Step 12: the capped rule is neutral-to-harmful at relaxed thresholds (τ ≤ 2.5), because few positives are
// left just below a low threshold. Does an ABSOLUTE lower bound on the watch score ("the page itself must
// already look related") make the rule safe at every strictness?
//   S' = max(S_w, min(C, S_w + cap))  if S_w ≥ wmin and C ≥ floor,  else S_w
// Run: node eval/experiments/comments/12-absolute-band.mjs
import { prf } from '../../lib/metrics.mjs';
import { AGG, prepare, select } from './common.mjs';
import { HEADER, data, pct, row, run } from './evalkit.mjs';
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { tasksFor } from './taukit.mjs';

const rule = ({ wmin = -Infinity, floor = 3.5, cap = Infinity, take = 12 }) => (ctx) => (v, p) => {
  const s = ctx.base(v, p);
  if (s < wmin) return s;
  const cs = select(ctx.comments(v), { take });
  if (cs.length < 3) return s;
  const c = AGG.top3(ctx, cs, p);
  return c >= floor ? Math.max(s, Math.min(c, s + cap)) : s;
};
const variants = [
  ['cap 1 (no absolute bound)', { cap: 1 }],
  ['watch ≥ 2.0, no cap', { wmin: 2 }],
  ['watch ≥ 2.0, cap 1', { wmin: 2, cap: 1 }],
  ['watch ≥ 2.0, cap 1.5', { wmin: 2, cap: 1.5 }],
  ['watch ≥ 1.5, cap 1', { wmin: 1.5, cap: 1 }],
  ['watch ≥ 2.5, cap 1', { wmin: 2.5, cap: 1 }],
  ['watch ≥ 2.0, cap 1, floor 3.0', { wmin: 2, cap: 1, floor: 3 }],
  ['watch ≥ 2.0, cap 1, floor 4.0', { wmin: 2, cap: 1, floor: 4 }],
  ['watch ≥ 2.0, cap 1, first 20', { wmin: 2, cap: 1, take: 20 }],
];
const { videos, topics, channels } = data;
const ctx = await prepare({ videos, phrases: [...new Set(topics.flatMap((t) => t.phrasings))], tier: 'watch+comments', channels });
const tasks = tasksFor();
const TAUS = [1.5, 2.0, 2.5, 3.0, 3.5];
console.log('fixed threshold: fixed/broken decisions (distinct video × topic), macro-F1');
console.log(''.padEnd(34) + TAUS.map((t) => `τ=${t.toFixed(1)}`.padEnd(26)).join(''));
console.log('baseline watch'.padEnd(34) + TAUS.map((tau) => pct(tasks.reduce((a, t) => a + prf(t.usable.map((v) => ctx.base(v, t.phrase)), t.labels, tau).f1, 0) / tasks.length).padEnd(26)).join(''));
for (const [name, o] of variants) {
  const score = rule(o)(ctx);
  console.log(name.padEnd(34) + TAUS.map((tau) => {
    let fix = 0, brk = 0; const pf = new Set(), pb = new Set();
    const f1 = tasks.reduce((a, t) => a + prf(t.usable.map((v, i) => {
      const s0 = ctx.base(v, t.phrase), s1 = score(v, t.phrase);
      if (s0 < tau && s1 >= tau) { if (t.labels[i]) { fix++; pf.add(v.videoId + t.topic); } else { brk++; pb.add(v.videoId + t.topic); } }
      return s1;
    }), t.labels, tau).f1, 0) / tasks.length;
    return `${pct(f1)} ${fix}/${brk} (${pf.size}/${pb.size})`.padEnd(26);
  }).join(''));
}
console.log('\n' + HEADER);
console.log(row('baseline watch', await run(makeBaselineScorer, 'watch')));
for (const [name, o] of variants) {
  const r = await run(async (args) => rule(o)(await prepare(args)));
  const half = ['A', 'B'].map((h) => { const rows = r.personas.perPersona.filter((p) => p.half === h); const m = (f, rs = rows) => pct(rs.reduce((a, p) => a + f(p), 0) / rs.length); return `${h}: ${m((p) => p.accuracy)} hidden ${m((p) => p.wronglyHidden, rows.filter((p) => p.shouldShow > 0))}`; }).join('  ');
  console.log(row(name, r, `| ${half}`));
}
