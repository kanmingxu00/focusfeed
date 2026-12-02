// Lab 4: does a topic-level ceiling remove the "more term anchors → higher scores" gap?
import { buildParts, combine, resolve } from './core.mjs';
import { HEADER, ctxFor, f1, f1Curve, measure, memoize, row, summarize, tasksOf } from './evalkit.mjs';

const OFF = { channel: { on: false }, transcript: { on: false }, comments: { on: false } };
const TAUS = []; for (let t = 2.2; t <= 4.41; t += 0.1) TAUS.push(+t.toFixed(2));
const variants = {
  'A anchor ceiling': {},
  'B topic ceiling': { ceilingMode: 'topic' },
  'C drift 0.5': { ceilingMode: 'drift', driftWeight: 0.5 },
  'C drift 1.0': { ceilingMode: 'drift', driftWeight: 1 },
  'C drift 1.5': { ceilingMode: 'drift', driftWeight: 1.5 },
};
console.log(HEADER);
const keep = [];
for (const tier of ['card', 'watch']) for (const [name, st] of Object.entries(variants)) {
  const parts = await buildParts(ctxFor(tier), st);
  const score = memoize((v, p) => combine(parts(v, p), { tau: 0, handicap: tier === 'watch' ? 0.25 : 0, ...OFF }).score);
  const tasks = tasksOf(score);
  const tau = summarize(tasks).tau;
  console.log(row(`${tier.padEnd(6)} ${name}`, measure(score, resolve, { tau, margin: 0 })));
  keep.push({ tier, name, tasks, parts });
}
console.log('\n' + 'tau'.padEnd(40) + TAUS.map((t) => t.toFixed(1).padStart(5)).join(' '));
for (const { tier, name, tasks, parts } of keep) {
  const group = (t) => { const s = parts.models.get(t.phrase).source; return s === 'name' ? 'name' : s.startsWith('kb') ? 'kb' : 'lexicon'; };
  for (const g of ['name', 'lexicon', 'kb']) console.log(`${tier} ${name} ${g}`.padEnd(40) + f1Curve(tasks.filter((t) => group(t) === g), TAUS).map((x) => f1(x)).join(' '));
}
