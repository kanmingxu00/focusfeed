// Full-persona comparison with exactly the harness's cross-validation (all 16 personas x 3 phrasings; parameters
// tuned for accuracy on one persona half, tested on the other), plus the breakdown by persona group.
// Usage: node eval/experiments/blacklist/final.mjs [baseline|kb]
import { makeBaselineScorer, resolve as shipping } from '../../lib/baseline.mjs';
import { defaultGrid } from '../../lib/run.mjs';
import { scoreTier, cv, runPersonas, kindOf, p1 } from './common.mjs';
import { RULES, gridFor } from './rules.mjs';

const which = process.argv[2] ?? 'baseline';
const makeScorer = which === 'baseline' ? makeBaselineScorer : (await import('./scorer.mjs')).makeScorer;
const DT = [-0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6];
const groupMean = (rows, kind, f) => { const xs = rows.filter((r) => kindOf(r) === kind).map(f).filter(Number.isFinite); return xs.reduce((a, b) => a + b, 0) / xs.length; };
const line = (name, r, extra = '') => console.log(`  ${name.padEnd(34)} ${p1(r.accuracy)}  ${p1(r.wronglyShown).padStart(5)}  ${p1(r.wronglyHidden).padStart(5)} | carve ${p1(groupMean(r.perPersona, 'carve', (x) => x.accuracy))} ${p1(groupMean(r.perPersona, 'carve', (x) => x.wronglyShown)).padStart(4)} ${p1(groupMean(r.perPersona, 'carve', (x) => x.wronglyHidden)).padStart(5)} | blockOnly ${p1(groupMean(r.perPersona, 'blockOnly', (x) => x.accuracy))} ${p1(groupMean(r.perPersona, 'blockOnly', (x) => x.wronglyShown)).padStart(5)} ${p1(groupMean(r.perPersona, 'blockOnly', (x) => x.wronglyHidden)).padStart(4)} | allowOnly ${p1(groupMean(r.perPersona, 'allowOnly', (x) => x.accuracy))} ${extra}`);

for (const tier of ['card', 'watch']) {
  const T = await scoreTier(makeScorer, tier);
  const tau = T.scorer.tau;
  console.log(`\n##### ${which} / ${tier} (scorer tau ${tau.toFixed(2)}) — columns: acc, wrongly shown, wrongly hidden | per group: acc, shown!, hidden!`);
  console.log('  -- cross-validated across persona halves (tuned for accuracy, like report())');
  const fmt = (r) => r.folds.map((f) => JSON.stringify(Object.fromEntries(Object.entries(f.params).map(([k, v]) => [k === 'tau' ? 'dTau' : k, k === 'tau' ? +(v - tau).toFixed(2) : k === 'tauBlock' ? +(v - tau).toFixed(2) : v])))).join(' ; ');
  let r = cv(T, shipping, defaultGrid(tau)); line('shipping rule + default grid', r, fmt(r));
  for (const name of ['none', 'veto', 'veto+db', 'comparative(db=0)', 'comparative', 'difference', 'ratio', 'twoZone', 'penalty']) {
    const grid = gridFor(name, tau, DT).filter((g) => [undefined, -1, -0.5, 0, 0.5].includes(g.dOnly));
    r = cv(T, RULES[name], grid); line(name, r, fmt(r));
  }
  console.log('  -- fixed parameters at tau = scorer tau (no tuning of the rule)');
  const fixed = [
    ['no block list', RULES.none, {}],
    ['absolute veto', RULES.veto, { db: 0, dOnly: 0 }],
    ['shipping: comparative db=0 m=0.5', RULES.comparative, { db: 0, margin: 0.5, dOnly: 0 }],
    ['difference m=0', RULES.difference, { margin: 0, dOnly: 0 }],
    ['difference m=0.25  (recommended)', RULES.difference, { margin: 0.25, dOnly: 0 }],
    ['difference m=0.5', RULES.difference, { margin: 0.5, dOnly: 0 }],
    ['difference m=1', RULES.difference, { margin: 1, dOnly: 0 }],
    ['difference m=0.25, dOnly=-0.5', RULES.difference, { margin: 0.25, dOnly: -0.5 }],
  ];
  for (const [name, rule, params] of fixed) line(name, runPersonas(T, rule, { tau, ...params }, T.personas));
}
