// Step 13: the recommended rule (best.mjs) measured every way used in NOTES.md.
// Run: node eval/experiments/comments/13-final.mjs [--bootstrap]
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { makeScorer, needsComments } from './best.mjs';
import { HEADER, cvDecisions, data, fixBreak, personaErrors, pct, row, run } from './evalkit.mjs';
import { evaluateAt, pairedBootstrap } from './taukit.mjs';

const base = await run(makeBaselineScorer, 'watch'), best = await run(makeScorer, 'watch+comments');
const perHalf = (r) => ['A', 'B'].map((h) => {
  const rows = r.personas.perPersona.filter((p) => p.half === h), m = (f, rs = rows) => pct(rs.reduce((a, p) => a + f(p), 0) / rs.length);
  return `half ${h}: accuracy ${m((p) => p.accuracy)}, wrongly shown ${m((p) => p.wronglyShown)}, wrongly hidden ${m((p) => p.wronglyHidden, rows.filter((p) => p.shouldShow > 0))}`;
}).join(' | ');
console.log(HEADER);
console.log(row('baseline watch', base)); console.log('   ' + perHalf(base));
console.log(row('watch + comments (best.mjs)', best)); console.log('   ' + perHalf(best));

const fb = fixBreak(cvDecisions(base.score), cvDecisions(best.score));
console.log(`\nharness protocol (each side uses its own cross-validated threshold): topic decisions fixed ${fb.fixed} (misses ${fb.fixedFN}, false alarms ${fb.fixedFP}), broken ${fb.broken} (new misses ${fb.brokeTP}, new false alarms ${fb.brokeTN})`);
const e0 = personaErrors(base), e1 = personaErrors(best);
const diff = (a, b, kind) => [...a].filter((e) => !b.has(e) && e.endsWith(kind)).length;
console.log(`persona decisions (48 persona variants × 215 videos): errors fixed ${diff(e0, e1, 'hidden') + diff(e0, e1, 'shown')} (wrongly hidden ${diff(e0, e1, 'hidden')}, wrongly shown ${diff(e0, e1, 'shown')}); new errors ${diff(e1, e0, 'hidden') + diff(e1, e0, 'shown')} (wrongly hidden ${diff(e1, e0, 'hidden')}, wrongly shown ${diff(e1, e0, 'shown')})`);

// Per-persona view and the cost: how many watch pages would trigger the comment request?
const t = evaluateAt((v, p) => best.score(v, p), { fetched: (v, p, tau) => needsComments(base.score(v, p), tau) });
const t0 = evaluateAt((v, p) => base.score(v, p));
console.log(`\nthreshold on the slider grid: baseline macroF1 ${pct(t0.macroF1)} @${t0.tau}, cvMacroF1 ${pct(t0.cvMacroF1)}; with comments ${pct(t.macroF1)} @${t.tau}, cvMacroF1 ${pct(t.cvMacroF1)}`);
console.log(`comment requests: ${pct(t.personas.fetchRate)} of persona × video pairs at the tuned thresholds (${t.personas.folds.map((f) => `τ=${f.params.tau}`).join(', ')}); this corpus is far more on-topic than a real feed`);
const byPersona = new Map();
for (const [label, r] of [['base', base], ['best', best]]) for (const p of r.personas.perPersona) {
  const row = byPersona.get(p.persona) ?? { base: [], best: [] };
  row[label].push(p); byPersona.set(p.persona, row);
}
console.log('\npersona                    accuracy            wrongly shown       wrongly hidden   (baseline → with comments, mean of 3 phrasings)');
const m = (rows, f) => pct(rows.reduce((a, p) => a + f(p), 0) / rows.length);
for (const [name, r] of byPersona) console.log(`  ${name.padEnd(24)} ${m(r.base, (p) => p.accuracy)} → ${m(r.best, (p) => p.accuracy)}     ${m(r.base, (p) => p.wronglyShown)} → ${m(r.best, (p) => p.wronglyShown)}      ${m(r.base, (p) => p.wronglyHidden)} → ${m(r.best, (p) => p.wronglyHidden)}`);

if (process.argv.includes('--bootstrap')) {
  const b = pairedBootstrap((v, p) => base.score(v, p), (v, p) => best.score(v, p), { reps: 300 });
  const f = (s) => `${(100 * s.mean).toFixed(1)} pts (90% interval ${(100 * s.lo).toFixed(1)} … ${(100 * s.hi).toFixed(1)}; positive in ${(100 * s.pPositive).toFixed(0)}% of resamples)`;
  console.log(`\npaired bootstrap over videos (300 resamples), with comments − baseline:\n  macroF1 at each side's best threshold: ${f(b.f1)}\n  cvMacroF1: ${f(b.cv)}\n  (optimistic: the rule's constants were chosen on these same videos)`);
}
