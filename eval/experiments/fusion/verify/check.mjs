// 1. Does my re-implementation (from the report's text) give the same scores as their best.mjs?
// 2. Do the null constants reproduce from their stated recipe (cohort A × dev videos), and how do they move
//    with a different cohort / a different half of the videos?
import { makeScorer } from '../best.mjs';
import { makeBaselineScorer } from '../../../lib/baseline.mjs';
import { data, evalPhrases, scorer, baselineScore, REPORTED, nullStats, EV, summarize, tasksFor, p1 } from './vlib.mjs';

for (const tier of ['watch', 'watch+all']) {
  const theirs = await makeScorer({ videos: data.videos, phrases: evalPhrases, tier, channels: data.channels });
  const mine = scorer(REPORTED, tier);
  let worst = 0, n = 0, big = 0;
  for (const v of data.videos) for (const p of evalPhrases) { const d = Math.abs(theirs(v, p) - mine(v, p)); worst = Math.max(worst, d); n++; if (d > 1e-3) big++; }
  console.log(`${tier}: max |their score − mine| = ${worst.toExponential(2)} over ${n} pairs (${big} above 1e-3)`);
  const base = await makeBaselineScorer({ videos: data.videos, phrases: evalPhrases, tier, channels: data.channels });
  const mb = baselineScore(tier);
  let wb = 0; for (const v of data.videos) for (const p of evalPhrases) wb = Math.max(wb, Math.abs(base(v, p) - mb(v, p)));
  console.log(`${tier}: max |baseline − my baseline from pieces| = ${wb.toExponential(2)}`);
}

const fmt = (n) => Object.entries(n).map(([f, [m, s]]) => `${f} ${m.toFixed(2)}/${s.toFixed(2)}`).join('  ');
console.log('\nreported   :', fmt({ ...REPORTED.nulls, title: [-2.1, 1.78] }));
console.log('cohort A   :', fmt(nullStats(REPORTED.sources, EV.cohortA)));
console.log('cohort B   :', fmt(nullStats(REPORTED.sources, EV.cohortB)));
const even = data.videos.filter((_, i) => i % 2 === 0), odd = data.videos.filter((_, i) => i % 2 === 1);
console.log('A, even vid:', fmt(nullStats(REPORTED.sources, EV.cohortA, even)));
console.log('A, odd vid :', fmt(nullStats(REPORTED.sources, EV.cohortA, odd)));
console.log(`cohort sizes: A ${EV.cohortA.length}, B ${EV.cohortB.length}`);

for (const tier of ['watch', 'watch+all']) {
  const s = summarize(tasksFor(scorer(REPORTED, tier)));
  const b = summarize(tasksFor(baselineScore(tier)));
  console.log(`${tier.padEnd(10)} recommended mAP ${p1(s.mAP)} macroF1 ${p1(s.macroF1)} cvAll ${p1(s.cvAll)} tau ${s.tau.toFixed(2)} | baseline mAP ${p1(b.mAP)} macroF1 ${p1(b.macroF1)} cvAll ${p1(b.cvAll)} tau ${b.tau.toFixed(2)}`);
}
