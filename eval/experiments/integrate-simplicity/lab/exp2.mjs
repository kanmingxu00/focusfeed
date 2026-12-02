// F1 and persona accuracy as a function of a FIXED threshold, per tier (base scorer; no channel, no transcript).
import { mean, p1, personaEval, resolveMargin, scorerFor, tasksOf } from './kit.mjs';
import { prf } from '../../../lib/metrics.mjs';
const taus = [2.8, 3.0, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 4.0, 4.2];
const f1At = (tasks, tau) => { const keys = [...new Set(tasks.map((t) => t.topic))]; return mean(keys.map((k) => mean(tasks.filter((t) => t.topic === k).map((t) => prf(t.scores, t.labels, tau).f1)))); };
console.log('tau'.padEnd(26), taus.map((t) => t.toFixed(1).padStart(6)).join(''));
for (const [name, tier, co] of [['card', 'card', {}], ['watch h0', 'watch', { handicap: 0 }], ['watch h.25', 'watch', { handicap: 0.25 }], ['watch h.5', 'watch', { handicap: 0.5 }], ['watch h.75', 'watch', { handicap: 0.75 }]]) {
  const sc = await scorerFor(tier, {}, { ...co, channel: false, transcript: false });
  const tasks = tasksOf(sc);
  console.log(`${name} F1`.padEnd(26), taus.map((t) => p1(f1At(tasks, t), 6)).join(''));
  console.log(`${name} persona acc`.padEnd(26), taus.map((t) => p1(personaEval(sc, resolveMargin, { tau: t }).accuracy, 6)).join(''));
  console.log(`${name} shown`.padEnd(26), taus.map((t) => p1(personaEval(sc, resolveMargin, { tau: t }).wronglyShown, 6)).join(''));
  console.log(`${name} hidden`.padEnd(26), taus.map((t) => p1(personaEval(sc, resolveMargin, { tau: t }).wronglyHidden, 6)).join(''));
}
