// Channel lift on the new scale, band-gated around a FIXED tau. F1 and persona accuracy at that tau.
import { HEADER, mean, p1, personaEval, printRow, resolveMargin, row, scorerFor, tasksOf } from './kit.mjs';
import { prf } from '../../../lib/metrics.mjs';
const f1At = (tasks, tau) => { const keys = [...new Set(tasks.map((t) => t.topic))]; return mean(keys.map((k) => mean(tasks.filter((t) => t.topic === k).map((t) => prf(t.scores, t.labels, tau).f1)))); };
const taus = [3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 4.0];
const line = async (name, co, fo = {}) => {
  const f = [], a = [];
  for (const tau of taus) { const sc = await scorerFor('card+channel', fo, { ...co, tau, transcript: false }); f.push(f1At(tasksOf(sc), tau)); a.push(personaEval(sc, resolveMargin, { tau }).accuracy); }
  console.log(name.padEnd(44), f.map((x) => p1(x, 6)).join(''), ' |', a.map((x) => p1(x, 6)).join(''));
};
console.log('F1@tau | persona acc@tau'.padEnd(44), taus.map((t) => t.toFixed(1).padStart(6)).join(''), ' |', taus.map((t) => t.toFixed(1).padStart(6)).join(''));
await line('no channel', { channel: false });
for (const off of [0, 0.4, 0.8, 1.2]) for (const below of [1, 1.5, 2.5, 99]) await line(`lift top3 w.5 off ${off} below ${below}`, { chOffset: off, chBelow: below });
await line('lift top3 w.5 off .4 below 2.5 above 1', { chOffset: 0.4, chBelow: 2.5, chAbove: 1 });
await line('lift top3 w.5 off .4 below 2.5 above 99', { chOffset: 0.4, chBelow: 99, chAbove: 99 });
await line('lift top1 w.5 off .8 below 2.5', { chOffset: 0.8, chBelow: 2.5, chTopK: 1 });
await line('lift top5 w.5 off .2 below 2.5', { chOffset: 0.2, chBelow: 2.5, chTopK: 5 });
await line('lift top3 w.3 off .4 below 2.5', { chOffset: 0.4, chBelow: 2.5, chWeight: 0.3 });
await line('lift top3 w.7 off .4 below 2.5', { chOffset: 0.4, chBelow: 2.5, chWeight: 0.7 });
await line('lift top3 w.7 off .8 below 2.5', { chOffset: 0.8, chBelow: 2.5, chWeight: 0.7 });
await line('lift top3 w1 off 1.2 below 2.5', { chOffset: 1.2, chBelow: 2.5, chWeight: 1 });
