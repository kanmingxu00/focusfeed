// Compares resolve rules on the carve-out personas (allow + block) with the harness's persona metric.
// Usage: node eval/experiments/blacklist/compare.mjs [baseline|kb]
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { scoreTier, cv, runPersonas, kindOf, expected, withPhrasings, p1 } from './common.mjs';
import { RULES, gridFor } from './rules.mjs';

const which = process.argv[2] ?? 'baseline';
const makeScorer = which === 'baseline' ? makeBaselineScorer : (await import('./scorer.mjs')).makeScorer;
const carve = (p) => kindOf(p) === 'carve';
const strip = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'dOnly' && k !== 'tau').map(([k, v]) => [k, v]));

for (const tier of ['card', 'watch']) {
  const T = await scoreTier(makeScorer, tier);
  const tau = T.scorer.tau;
  console.log(`\n##### ${which} / ${tier}: scorer tau=${tau.toFixed(2)} cvMacroF1=${p1(T.scorer.cvMacroF1)}  — carve-out personas only (5 personas x 3 phrasings), CV across halves A<->B`);
  for (const [label, dTaus] of [['tau fixed at scorer tau', [0]], ['tau tuned jointly', [-0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6]]]) {
    for (const objective of ['accuracy', 'balanced']) {
      console.log(`  -- ${label}; tuned for ${objective}`);
      console.log('     rule                 acc    shown!  hidden!  balErr | params chosen (test A <- tuned on B ; test B <- tuned on A)');
      for (const name of Object.keys(RULES)) {
        const grid = gridFor(name, tau, dTaus).filter((g) => (g.dOnly ?? 0) === 0);
        const r = cv(T, RULES[name], grid, { filter: carve, objective });
        const ps = r.folds.map((f) => JSON.stringify({ ...(dTaus.length > 1 ? { dTau: +(f.params.tau - tau).toFixed(2) } : {}), ...strip(f.params) })).join(' ; ');
        console.log(`     ${name.padEnd(20)} ${p1(r.accuracy)}  ${p1(r.wronglyShown).padStart(5)}  ${p1(r.wronglyHidden).padStart(6)}  ${p1(1 - r.balanced).padStart(6)} | ${ps}`);
      }
    }
  }
}
