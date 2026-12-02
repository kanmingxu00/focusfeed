// Lab 18: where would a label-tuned threshold land? Per tier: best global tau, and the tau chosen on each half of the topics
// over all 924 balanced halvings (median, 10–90%). Bands stay centred on the fixed 3.5.
import { makeScorer, PARAMS } from './final.mjs';
import { ctxFor, f1, f1Curve, memoize, summarize, tasksOf } from './evalkit.mjs';
const TAUS = [3.0, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 4.0];
console.log('tier'.padEnd(18) + 'best tau  median(10%–90%) over halvings   F1 at tau: ' + TAUS.map((t) => t.toFixed(1).padStart(5)).join(' '));
for (const tier of ['card', 'card+channel', 'watch', 'watch+transcript']) {
  const tasks = tasksOf(memoize(await makeScorer(ctxFor(tier))));
  const s = summarize(tasks, PARAMS.tau);
  console.log(`${tier.padEnd(18)} ${s.tau.toFixed(2)}      ${s.tauMedian.toFixed(2)} (${s.tauLo.toFixed(2)}–${s.tauHi.toFixed(2)})`.padEnd(64) + f1Curve(tasks, TAUS).map((x) => f1(x)).join(' '));
}
