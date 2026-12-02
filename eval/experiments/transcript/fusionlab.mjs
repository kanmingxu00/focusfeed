// Fusion rules, controls and gates compared on precomputed tables.
// Usage: node eval/experiments/transcript/fusionlab.mjs [controls] [alpha] [gate] [boot]
import { pct } from '../../lib/metrics.mjs';
import { bootstrapDiff, evaluate, jointCV, loadTable } from './table.mjs';

const TAU0 = 2.8; // the baseline's global threshold on the watch tier: centre of the "close call" band
const want = (name) => process.argv.length <= 2 || process.argv.includes(name);
const head = () => console.log(`${'variant'.padEnd(62)} ${'mAP'.padStart(6)}  ${'macF1'.padStart(6)}  ${'cvF1'.padStart(6)}  ${'orcF1'.padStart(6)} | ${'p.acc'.padStart(6)}  ${'shown'.padStart(6)}  ${'hidden'.padStart(6)}`);
async function row(name, table, rule) {
  const r = await evaluate(table, rule);
  console.log(`${name.padEnd(62)} ${pct(r.scorer.mAP).padStart(6)}  ${pct(r.scorer.macroF1).padStart(6)}  ${pct(r.scorer.cvMacroF1).padStart(6)}  ${pct(r.scorer.oracleMacroF1).padStart(6)} | ${pct(r.personas.accuracy).padStart(6)}  ${pct(r.personas.wronglyShown).padStart(6)}  ${pct(r.personas.wronglyHidden).padStart(6)}  tau ${r.scorer.tau.toFixed(2)}`);
  return r;
}

const watch = (x) => x.w;
const mix = (alpha) => (x) => (x.t === null ? x.w : (1 - alpha) * x.w + alpha * x.t);
const gated = (alpha, band) => (x) => (x.t === null || Math.abs(x.w - TAU0) >= band ? x.w : (1 - alpha) * x.w + alpha * x.t);
const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

const REPS = {
  'chunks600 x5 centroid': { chars: 3000, chunk: 600, pool: 'centroid' },
  'chunks600 x5 top-2': { chars: 3000, chunk: 600, pool: 'top2' },
  'chunks600 x5 mean': { chars: 3000, chunk: 600, pool: 'mean' },
  'chunks600 x2 centroid': { chars: 1200, chunk: 600, pool: 'centroid' },
  'chunks600 x1': { chars: 600, chunk: 600 },
  'chunks600 x10 centroid': { chars: 6000, chunk: 600, pool: 'centroid' },
  'one text 1000': { chars: 1000, chunk: 0 },
};
const tables = {};
const tableOf = async (name) => (tables[name] ??= await loadTable(REPS[name]));

head();
const main = await tableOf('chunks600 x5 centroid');
await row('watch (no transcript)', main, watch);

if (want('controls')) {
  console.log('--- controls: is the gain just averaging? (no transcript used)');
  await row('mean of the two watch texts instead of max', main, (x) => avg(x.parts));
  await row('0.75·max + 0.25·mean of watch texts', main, (x) => 0.75 * x.w + 0.25 * avg(x.parts));
  await row('0.5·max + 0.5·mean of watch texts', main, (x) => 0.5 * x.w + 0.5 * avg(x.parts));
  await row('0.5·max + 0.5·min of watch texts', main, (x) => 0.5 * x.w + 0.5 * Math.min(...x.parts));
  console.log('--- transcript alone (replaces everything; videos without one keep the watch score)');
  await row('transcript only: chunks600 x5 centroid', main, mix(1));
}

if (want('alpha')) {
  console.log('--- mix weight alpha, always on; "joint CV" picks alpha AND threshold on the other half of the topics');
  for (const name of Object.keys(REPS)) {
    const table = await tableOf(name);
    for (const a of [0.25, 0.33, 0.5]) await row(`${name} | mix ${a}`, table, mix(a));
    const cv = jointCV(table, Object.fromEntries([0, 0.15, 0.25, 0.33, 0.4, 0.5, 0.6, 0.75].map((a) => [a, mix(a)])));
    console.log(`    joint CV macroF1 ${pct(cv.cvMacroF1)}  (alpha chosen per fold: ${cv.folds.map((f) => f.chosen).join(', ')})`);
  }
}

if (want('gate')) {
  console.log(`--- close calls only: use the transcript iff |w − ${TAU0}| < band`);
  for (const name of ['chunks600 x5 centroid', 'chunks600 x5 top-2', 'chunks600 x2 centroid']) {
    const table = await tableOf(name);
    for (const a of [0.33, 0.5]) for (const band of [0.5, 1, 1.5, 2, 3, Infinity]) {
      const share = [...table.values()].filter((x) => Math.abs(x.w - TAU0) < band).length / table.size;
      await row(`${name} | mix ${a} | band ${band} (${pct(share)} of pairs)`, table, gated(a, band));
    }
  }
}

if (want('boot')) {
  console.log('--- paired bootstrap over videos (300 resamples): macroF1 at the best global threshold, variant minus watch');
  for (const [name, rule] of [
    ['x5 centroid, mix 0.33, always', mix(0.33)],
    ['x5 centroid, mix 0.5, always', mix(0.5)],
    ['x5 centroid, mix 0.33, band 1.5', gated(0.33, 1.5)],
    ['x5 centroid, mix 0.5, band 1.5', gated(0.5, 1.5)],
    ['x5 centroid, plain max', (x) => (x.t === null ? x.w : Math.max(x.w, x.t))],
    ['control: 0.5·max + 0.5·mean of watch texts', (x) => 0.5 * x.w + 0.5 * avg(x.parts)],
  ]) {
    const b = bootstrapDiff(main, watch, rule);
    console.log(`${name.padEnd(46)} mean ${(b.mean * 100).toFixed(1).padStart(5)} pts   90% interval [${(b.lo * 100).toFixed(1)}, ${(b.hi * 100).toFixed(1)}]   better in ${(b.pPositive * 100).toFixed(0)}% of resamples`);
  }
}
