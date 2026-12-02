// Transcript second opinion on the new scale, band-gated around a FIXED tau.
import { mean, p1, personaEval, resolveMargin, scorerFor, tasksOf } from './kit.mjs';
import { prf } from '../../../lib/metrics.mjs';
const f1At = (tasks, tau) => { const keys = [...new Set(tasks.map((t) => t.topic))]; return mean(keys.map((k) => mean(tasks.filter((t) => t.topic === k).map((t) => prf(t.scores, t.labels, tau).f1)))); };
const taus = [3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 4.0];
const H = Number(process.argv[2] ?? 0.25);
const line = async (name, co, fo = {}) => {
  const f = [], a = [];
  for (const tau of taus) { const c = typeof co === 'function' ? co(tau) : co; const sc = await scorerFor('watch+transcript', fo, { handicap: H, ...c, tau, channel: false }); f.push(f1At(tasksOf(sc), tau)); a.push(personaEval(sc, resolveMargin, { tau }).accuracy); }
  console.log(name.padEnd(44), f.map((x) => p1(x, 6)).join(''), ' |', a.map((x) => p1(x, 6)).join(''));
};
console.log(`handicap ${H}; F1@tau | persona acc@tau`.padEnd(44), taus.map((t) => t.toFixed(1).padStart(6)).join(''), ' |', taus.map((t) => t.toFixed(1).padStart(6)).join(''));
await line('no transcript', { transcript: false });
for (const d of [0, 0.4, 0.8, 1.2]) await line(`neutral tau-${d}, beta .5, band 1`, (tau) => ({ trNeutral: tau - d }));
for (const m of [2.6, 2.8, 3.0, 3.2, 3.4]) await line(`neutral fixed ${m}, beta .5, band 1`, { trNeutral: m });
await line('tied (w+t)/2, band 1', { trTied: true });
await line('tied (w+t)/2, band .5', { trTied: true, trBand: 0.5 });
await line('tied (w+t)/2, band 1.5', { trTied: true, trBand: 1.5 });
await line('tied (w+t)/2, band 99', { trTied: true, trBand: 99 });
for (const b of [0.5, 0.75, 1.5, 99]) await line(`neutral tau-.4, band ${b}`, (tau) => ({ trNeutral: tau - 0.4, trBand: b }));
for (const beta of [0.25, 0.35, 0.75, 1]) await line(`neutral tau-.4, beta ${beta}`, (tau) => ({ trNeutral: tau - 0.4, trBeta: beta }));
await line('neutral tau-.4, 1800 chars', (tau) => ({ trNeutral: tau - 0.4 }), { trChars: 1800 });
await line('neutral tau-.4, 600 chars (1 embedding)', (tau) => ({ trNeutral: tau - 0.4 }), { trChars: 600 });
