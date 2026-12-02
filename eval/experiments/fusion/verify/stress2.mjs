// Null-constant provenance, done consistently (the title's null is taken from the same cohort as the sources'),
// and what happens at fixed thresholds across tiers.
import { E, dot, embedAll } from '../../../lib/embed.mjs';
import { data, EV, REPORTED, scorer, baselineScore, tasksFor, summarize, f1At, nullStats, p1, avg } from './vlib.mjs';

const src = REPORTED.sources;
const cfgFrom = (n) => ({ ...REPORTED, nulls: Object.fromEntries(Object.keys(src).map((f) => [f, n[f]])), title: { mean: n.title[0], sd: n.title[1] } });
await embedAll([...EV.cohortA, ...EV.cohortB, ...EV.evalPhrases]);
const near = (name) => Math.max(...EV.evalPhrases.map((p) => dot(E(name), E(p))));
const both = [...EV.cohortA, ...EV.cohortB];
const even = data.videos.filter((_, i) => i % 2 === 0), odd = data.videos.filter((_, i) => i % 2 === 1);
const isEven = new Set(even.map((v) => v.videoId));
const nE = cfgFrom(nullStats(src, EV.cohortA, even)), nO = cfgFrom(nullStats(src, EV.cohortA, odd));
const MK = {
  'recommended (cohort A constants)': (t) => scorer(REPORTED, t),
  'constants from cohort B': (t) => scorer(cfgFrom(nullStats(src, EV.cohortB)), t),
  'constants from A∪B, cos<0.3 to eval topics (42)': (t) => scorer(cfgFrom(nullStats(src, both.filter((n) => near(n) < 0.3))), t),
  'constants from A∪B, cos<0.4 to eval topics': (t) => scorer(cfgFrom(nullStats(src, both.filter((n) => near(n) < 0.4))), t),
  'cross-fitted (other half of videos)': (t) => { const a = scorer(nO, t), b = scorer(nE, t); return (v, p) => (isEven.has(v.videoId) ? a(v, p) : b(v, p)); },
  'raw K=3 (no constants)': (t) => scorer({ ...REPORTED, nulls: null }, t),
  'baseline': (t) => baselineScore(t),
};
console.log(`cos<0.4 keeps ${both.filter((n) => near(n) < 0.4).length} of ${both.length}`);
const ALLT = ['card', 'watch', 'watch+comments', 'watch+channel', 'watch+transcript', 'watch+all'];
const FIX = [2.67, 2.8, 2.93, 3.05];
for (const [name, mk] of Object.entries(MK)) {
  const tasks = Object.fromEntries(ALLT.map((t) => [t, tasksFor(mk(t))]));
  const own = Object.fromEntries(ALLT.map((t) => [t, summarize(tasks[t])]));
  console.log(`\n${name}`);
  console.log(`  tier              mAP  macroF1 cvAll  ownτ | F1 at fixed τ = ${FIX.join(', ')}`);
  for (const t of ALLT) console.log(`  ${t.padEnd(16)} ${p1(own[t].mAP)}  ${p1(own[t].macroF1)}  ${p1(own[t].cvAll)}  ${own[t].tau.toFixed(2)} | ${FIX.map((tau) => p1(f1At(tasks[t], tau))).join('  ')}`);
  // threshold fitted on card only (the tier that makes most decisions), applied everywhere
  const cardTau = own.card.tau;
  console.log(`  card-fitted τ ${cardTau.toFixed(2)} applied: ${ALLT.map((t) => `${t} ${p1(f1At(tasks[t], cardTau))}`).join(' | ')}`);
}
