// Lab 6: same phrases with and without their terms — where does the best threshold move?
import { buildParts, combine } from './core.mjs';
import { ctxFor, f1, f1Curve, memoize, tasksOf } from './evalkit.mjs';
const OFF = { channel: { on: false }, transcript: { on: false }, comments: { on: false } };
const TAUS = []; for (let t = 2.6; t <= 4.41; t += 0.1) TAUS.push(+t.toFixed(2));
console.log('tau'.padEnd(40) + TAUS.map((t) => t.toFixed(1).padStart(5)).join(' '));
for (const tier of ['card', 'watch']) {
  const full = await buildParts(ctxFor(tier), {});
  const group = (t) => { const s = full.models.get(t.phrase).source; return s === 'name' ? 'name' : s.startsWith('kb') ? 'kb' : 'lexicon'; };
  for (const [name, st] of [['with terms', {}], ['name only', { useLexicon: false, useKb: false }], ['kb pen .03', { kbTermPenalty: 0.03 }], ['kb 6 terms', { maxTerms: 6 }], ['kb plain', { ctxTerms: false }]]) {
    const parts = await buildParts(ctxFor(tier), st);
    const score = memoize((v, p) => combine(parts(v, p), { tau: 0, handicap: tier === 'watch' ? 0.3 : 0, ...OFF }).score);
    const tasks = tasksOf(score);
    for (const g of ['lexicon', 'kb']) { if (g === 'lexicon' && name.startsWith('kb')) continue; console.log(`${tier} ${g}-phrases, ${name}`.padEnd(40) + f1Curve(tasks.filter((t) => group(t) === g), TAUS).map((x) => f1(x)).join(' ')); }
  }
}
