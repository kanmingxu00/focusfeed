// Paired comparison per carve-out persona variant (same tau, same scorer): how many variants does each rule win?
// Usage: node eval/experiments/blacklist/paired.mjs
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { makeScorer as makeKb } from './scorer.mjs';
import { scoreTier, runPersonas, kindOf } from './common.mjs';
import { RULES } from './rules.mjs';

const REC = [RULES.difference, { margin: 0.25 }];
const OTHERS = [
  ['no block list', RULES.none, {}],
  ['absolute veto (b >= tau)', RULES.veto, { db: 0 }],
  ['veto, block threshold tau+1', RULES.veto, { db: 1 }],
  ['shipping (b >= tau, margin 0.5)', RULES.comparative, { db: 0, margin: 0.5 }],
  ['difference margin 0', RULES.difference, { margin: 0 }],
  ['difference margin 0.5', RULES.difference, { margin: 0.5 }],
  ['difference margin 1', RULES.difference, { margin: 1 }],
  ['ratio 0.9', RULES.ratio, { rho: 0.9 }],
];
const tally = new Map(OTHERS.map(([n]) => [n, { win: 0, lose: 0, tie: 0, dErr: 0 }]));
for (const [which, mk] of [['baseline', makeBaselineScorer], ['kb', makeKb]]) for (const tier of ['card', 'watch']) {
  const T = await scoreTier(mk, tier);
  const personas = T.personas.filter((p) => kindOf(p) === 'carve');
  for (const dTau of [-0.4, 0, 0.4]) {
    const tau = T.scorer.tau + dTau;
    const rec = runPersonas(T, REC[0], { tau, ...REC[1] }, personas).perPersona;
    for (const [name, rule, params] of OTHERS) {
      const other = runPersonas(T, rule, { tau, ...params }, personas).perPersona;
      const t = tally.get(name);
      rec.forEach((r, i) => {
        const d = other[i].errors.length - r.errors.length; // > 0: recommended makes fewer errors
        if (d > 0) t.win++; else if (d < 0) t.lose++; else t.tie++;
        t.dErr += d;
      });
    }
  }
}
console.log('difference(margin 0.25) versus each alternative, over 2 scorers x 2 tiers x 3 slider positions (tau-0.4, tau, tau+0.4) x 15 carve-out persona variants = 180 paired comparisons');
console.log('alternative                          recommended better / worse / tied   total errors saved by recommended');
for (const [name, t] of tally) console.log(`  ${name.padEnd(34)} ${String(t.win).padStart(6)} / ${String(t.lose).padStart(4)} / ${String(t.tie).padStart(4)}   ${String(t.dErr).padStart(6)}`);
