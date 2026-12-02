// Harness-style CV (all personas, tune on one half, test on the other) where ONLY tau is tuned and the rule's own
// constants are fixed — the fair way to compare rules without letting the tuner hide a rule's weakness behind tau.
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { makeScorer as makeKb } from './scorer.mjs';
import { scoreTier, cv, kindOf, p1 } from './common.mjs';
import { RULES } from './rules.mjs';
const DT = [-0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6];
const VARIANTS = [
  ['no block list', RULES.none, {}],
  ['absolute veto', RULES.veto, { db: 0 }],
  ['shipping (b>=tau, m=0.5)', RULES.comparative, { db: 0, margin: 0.5 }],
  ['difference m=0', RULES.difference, { margin: 0 }],
  ['difference m=0.25', RULES.difference, { margin: 0.25 }],
  ['difference m=0.5', RULES.difference, { margin: 0.5 }],
];
const g = (rows, kind, f) => { const xs = rows.filter((r) => kindOf(r) === kind).map(f).filter(Number.isFinite); return xs.reduce((a, b) => a + b, 0) / xs.length; };
for (const [which, mk] of [['baseline', makeBaselineScorer], ['kb anchors', makeKb]]) for (const tier of ['card', 'watch']) {
  const T = await scoreTier(mk, tier);
  console.log(`\n${which} / ${tier}: all personas acc, shown!, hidden! | carve-outs acc, shown!, hidden! | dTau per fold`);
  for (const [name, rule, params] of VARIANTS) {
    const r = cv(T, rule, DT.map((d) => ({ tau: T.scorer.tau + d, dOnly: 0, ...params })));
    console.log(`  ${name.padEnd(26)} ${p1(r.accuracy)} ${p1(r.wronglyShown).padStart(5)} ${p1(r.wronglyHidden).padStart(5)} | ${p1(g(r.perPersona, 'carve', (x) => x.accuracy))} ${p1(g(r.perPersona, 'carve', (x) => x.wronglyShown)).padStart(4)} ${p1(g(r.perPersona, 'carve', (x) => x.wronglyHidden)).padStart(5)} | ${r.folds.map((f) => (f.params.tau - T.scorer.tau).toFixed(1)).join(' ; ')}`);
  }
}
