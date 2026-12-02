// Lab 5: term-branch penalties (lexicon, kb) on dev.
import { buildParts, combine, resolve } from './core.mjs';
import { HEADER, ctxFor, f1, f1Curve, measure, memoize, row, summarize, tasksOf } from './evalkit.mjs';

const OFF = { channel: { on: false }, transcript: { on: false }, comments: { on: false } };
const TAUS = []; for (let t = 2.8; t <= 4.21; t += 0.1) TAUS.push(+t.toFixed(2));
console.log(HEADER);
const keep = [];
for (const tier of ['card', 'watch']) for (const [lp, kp] of [[0, 0], [0, 0.02], [0, 0.03], [0, 0.04], [0.02, 0.02], [0.02, 0.04], [0.03, 0.04], [0.04, 0.04], [0.02, 0.06], [0, 0.06]]) {
  const parts = await buildParts(ctxFor(tier), { lexiconTermPenalty: lp, kbTermPenalty: kp });
  const score = memoize((v, p) => combine(parts(v, p), { tau: 0, handicap: tier === 'watch' ? 0.25 : 0, ...OFF }).score);
  const tasks = tasksOf(score);
  const tau = summarize(tasks).tau;
  console.log(row(`${tier.padEnd(6)} lexPen ${lp} kbPen ${kp}`, measure(score, resolve, { tau, margin: 0 })));
  keep.push({ tier, name: `lex ${lp} kb ${kp}`, tasks, parts });
}
console.log('\n' + 'tau'.padEnd(40) + TAUS.map((t) => t.toFixed(1).padStart(5)).join(' '));
for (const { tier, name, tasks, parts } of keep) {
  const group = (t) => { const s = parts.models.get(t.phrase).source; return s === 'name' ? 'name' : s.startsWith('kb') ? 'kb' : 'lexicon'; };
  for (const g of ['name', 'lexicon', 'kb', 'all']) console.log(`${tier} ${name} ${g}`.padEnd(40) + f1Curve(tasks.filter((t) => g === 'all' || group(t) === g), TAUS).map((x) => f1(x)).join(' '));
}
