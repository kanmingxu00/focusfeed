// Lab 1: base scorer structure (calibration × topic lookup) on cards and watch pages, each at its own best threshold.
import { makeBaselineScorer, resolve as shipResolve } from '../../lib/baseline.mjs';
import { buildParts, combine, resolve } from './core.mjs';
import { HEADER, ctxFor, measure, memoize, row, summarize, tasksOf } from './evalkit.mjs';

const OFF = { channel: { on: false }, transcript: { on: false }, comments: { on: false } };
async function run(name, tier, structure, P) {
  const parts = await buildParts(ctxFor(tier), structure);
  const score = memoize((v, p) => combine(parts(v, p), { tau: 0, handicap: 0, ...OFF, ...P }).score);
  const tau = summarize(tasksOf(score)).tau;
  const m = measure(score, resolve, { tau, margin: 0 });
  console.log(row(`${tier.padEnd(6)} ${name}`, m));
  return m;
}
console.log(HEADER);
for (const tier of ['card', 'watch']) {
  const base = memoize(await makeBaselineScorer(ctxFor(tier)));
  const tau = summarize(tasksOf(base)).tau;
  console.log(row(`${tier.padEnd(6)} baseline (shipping), margin 0.5`, measure(base, shipResolve, { tau, margin: 0.5 })));
}
for (const tier of ['card', 'watch']) {
  const h = tier === 'watch' ? [0, 0.25, 0.5, 0.75] : [0];
  for (const handicap of h) {
    const tag = tier === 'watch' ? ` h=${handicap}` : '';
    await run(`cos name-only${tag}`, tier, { calibration: 'cos', useLexicon: false, useKb: false }, { handicap });
    await run(`csls name-only${tag}`, tier, { useLexicon: false, useKb: false }, { handicap });
    await run(`csls lexicon${tag}`, tier, { useKb: false }, { handicap });
    await run(`csls lexicon+kb ctx${tag}`, tier, {}, { handicap });
    await run(`csls lexicon+kb plain${tag}`, tier, { ctxTerms: false }, { handicap });
    await run(`csls kb ctx only${tag}`, tier, { useLexicon: false }, { handicap });
  }
}
