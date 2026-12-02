// Step 9: the candidate rule in threshold-free form, through the standard harness, with sensitivity to its
// two constants and a paired bootstrap over videos.
//   C  = mean of the 3 best comment scores (first 20 comments; needs ≥ 3 comments)
//   S' = S_watch                              if C < FLOOR
//   S' = max(S_watch, min(C, S_watch + CAP))  otherwise
// Thresholding S' at τ is identical to "if τ − CAP ≤ S_watch < τ, fetch comments and show iff C ≥ max(τ, FLOOR)".
// Run: node eval/experiments/comments/09-candidate.mjs [--bootstrap]
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { AGG, prepare, select } from './common.mjs';
import { HEADER, cvDecisions, fixBreak, personaErrors, pct, row, run } from './evalkit.mjs';
import { pairedBootstrap } from './taukit.mjs';

export const rescueScorer = ({ floor = 3.5, cap = 1.5, agg = 'top3', sel = {}, minComments = 3 } = {}) => async (args) => {
  const ctx = await prepare(args);
  return (v, p) => {
    const s = ctx.base(v, p);
    const cs = select(ctx.comments(v), sel);
    if (cs.length < minComments) return s;
    const c = AGG[agg](ctx, cs, p);
    return c >= floor ? Math.max(s, Math.min(c, s + cap)) : s;
  };
};

const base = await run(makeBaselineScorer, 'watch');
const baseDec = cvDecisions(base.score), baseErr = personaErrors(base);
const halfAcc = (r) => ['A', 'B'].map((h) => { const rows = r.personas.perPersona.filter((p) => p.half === h); return pct(rows.reduce((a, p) => a + p.accuracy, 0) / rows.length); }).join(' / ');
const halfHidden = (r) => ['A', 'B'].map((h) => { const rows = r.personas.perPersona.filter((p) => p.half === h && p.shouldShow > 0); return pct(rows.reduce((a, p) => a + p.wronglyHidden, 0) / rows.length); }).join(' / ');
const extra = (r) => {
  const fb = fixBreak(baseDec, cvDecisions(r.score)), err = personaErrors(r);
  return `| pAcc A/B ${halfAcc(r)} hidden A/B ${halfHidden(r)} | cv topic fix ${fb.fixed} break ${fb.broken} | persona fix ${[...baseErr].filter((e) => !err.has(e)).length} break ${[...err].filter((e) => !baseErr.has(e)).length}`;
};
console.log(HEADER);
console.log(row('baseline watch', base, `| pAcc A/B ${halfAcc(base)} hidden A/B ${halfHidden(base)}`));
const grid = [[3.5, 1.5], [3.0, 1.5], [4.0, 1.5], [3.5, 1.0], [3.5, 2.0], [3.5, Infinity], [3.0, 1.0], [4.0, 2.0]];
const results = new Map();
for (const [floor, cap] of grid) {
  const r = await run(rescueScorer({ floor, cap }));
  results.set(`${floor}|${cap}`, r);
  console.log(row(`rescue top3 floor ${floor} cap ${cap}`, r, extra(r)));
}
for (const [label, o] of [['likeTop3', { agg: 'likeTop3' }], ['top3 ≥8 words', { sel: { minWords: 8 } }], ['top3 first 12', { sel: { take: 12 } }], ['max (floor 4.5)', { agg: 'max', floor: 4.5 }], ['centroid (floor 4)', { agg: 'centroid', floor: 4 }], ['top5 (floor 3)', { agg: 'top5', floor: 3 }]]) {
  const r = await run(rescueScorer(o));
  console.log(row(`rescue ${label}`, r, extra(r)));
}
if (process.argv.includes('--bootstrap')) {
  const cand = results.get('3.5|1.5');
  const b = pairedBootstrap((v, p) => base.score(v, p), (v, p) => cand.score(v, p), { reps: 300 });
  const f = (s) => `${(100 * s.mean).toFixed(1)} pts (90% interval ${(100 * s.lo).toFixed(1)} … ${(100 * s.hi).toFixed(1)}; positive in ${(100 * s.pPositive).toFixed(0)}% of resamples)`;
  console.log(`\npaired bootstrap over videos, candidate − baseline:\n  macroF1 at each one's best threshold: ${f(b.f1)}\n  cvMacroF1: ${f(b.cv)}`);
}
