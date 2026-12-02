// Final choice of representation under the final rule  s = w + 0.5·(t − 2)  when |w − 2.8| < 1.
// One text (one embedding) versus the centroid / pooled scores of 600-character chunks.
import { pct } from '../../lib/metrics.mjs';
import { auc } from './band.mjs';
import { bootstrapDiff, data, evaluate, loadTable, macroF1At, tasksFor } from './table.mjs';

const D = { minDistinct: 50 };
const reps = {
  'one text, first 600': { chars: 600, chunk: 0, ...D },
  'one text, first 1000': { chars: 1000, chunk: 0, ...D },
  'one text, first 1200': { chars: 1200, chunk: 0, ...D },
  'one text, first 1800': { chars: 1800, chunk: 0, ...D },
  'one text, first 2600 (harness limit)': { chars: 2600, chunk: 0, ...D },
  '2x600 centroid': { chars: 1200, chunk: 600, pool: 'centroid', ...D },
  '3x600 centroid': { chars: 1800, chunk: 600, pool: 'centroid', ...D },
  '3x600 mean of scores': { chars: 1800, chunk: 600, pool: 'mean', ...D },
  '3x600 top-2 mean': { chars: 1800, chunk: 600, pool: 'top2', ...D },
  '3x600 max': { chars: 1800, chunk: 600, pool: 'max', ...D },
  '5x600 centroid': { chars: 3000, chunk: 600, pool: 'centroid', ...D },
  '10x600 centroid': { chars: 6000, chunk: 600, pool: 'centroid', ...D },
  'title + one text, first 1200': { chars: 1200, chunk: 0, prefix: 'title', ...D },
  'title + 3x600 centroid': { chars: 1800, chunk: 600, pool: 'centroid', prefix: 'title', ...D },
};
const rule = (x) => (x.t === null || Math.abs(x.w - 2.8) >= 1 ? x.w : x.w + 0.5 * (x.t - 2));
const merged = new Map();
console.log(`${'representation'.padEnd(38)} ${'mAP'.padStart(6)} ${'macF1'.padStart(6)} ${'cvF1'.padStart(6)} ${'orcF1'.padStart(6)} | ${'p.acc'.padStart(6)} ${'shown'.padStart(6)} ${'hidden'.padStart(6)} | F1@2.8  close-call AUC (w 75.x → w+0.5t)`);
for (const [name, rep] of Object.entries(reps)) {
  const table = await loadTable(rep);
  for (const [k, x] of table) { const m = merged.get(k) ?? { w: x.w, t: {} }; m.t[name] = x.t; merged.set(k, m); }
  const res = await evaluate(table, rule);
  const pairs = [];
  for (const topic of data.topics) for (const phrase of topic.phrasings) for (const v of data.videos) {
    const label = v.labels?.[topic.key] ?? 'no';
    if (label === 'borderline') continue;
    const x = table.get(`${v.videoId}\u0000${phrase}`);
    if (x.t !== null && Math.abs(x.w - 2.8) < 1) pairs.push({ y: label === 'yes', ...x });
  }
  console.log(`${name.padEnd(38)} ${pct(res.scorer.mAP).padStart(6)} ${pct(res.scorer.macroF1).padStart(6)} ${pct(res.scorer.cvMacroF1).padStart(6)} ${pct(res.scorer.oracleMacroF1).padStart(6)} | ${pct(res.personas.accuracy).padStart(6)} ${pct(res.personas.wronglyShown).padStart(6)} ${pct(res.personas.wronglyHidden).padStart(6)} | ${pct(macroF1At(tasksFor(table, rule), 2.8)).padStart(6)}  ${pct(auc(pairs, (p) => p.w))} → ${pct(auc(pairs, (p) => p.w + 0.5 * p.t))}`);
}
const r = (name) => (x) => (x.t[name] === null || Math.abs(x.w - 2.8) >= 1 ? x.w : x.w + 0.5 * (x.t[name] - 2));
const show = (label, b) => console.log(`  ${label.padEnd(58)} mean ${(b.mean * 100).toFixed(1).padStart(5)} pts   90% interval [${(b.lo * 100).toFixed(1)}, ${(b.hi * 100).toFixed(1)}]   better in ${(b.pPositive * 100).toFixed(0)}% of resamples`);
console.log('paired bootstrap, macroF1 at the best global threshold');
show('watch -> one text 1200', bootstrapDiff(merged, (x) => x.w, r('one text, first 1200')));
show('watch -> 3x600 centroid', bootstrapDiff(merged, (x) => x.w, r('3x600 centroid')));
show('one text 1200 -> 3x600 centroid', bootstrapDiff(merged, r('one text, first 1200'), r('3x600 centroid')));
show('one text 1200 -> 2x600 centroid', bootstrapDiff(merged, r('one text, first 1200'), r('2x600 centroid')));
show('one text 600 -> one text 1200', bootstrapDiff(merged, r('one text, first 600'), r('one text, first 1200')));
show('3x600 centroid -> 3x600 max', bootstrapDiff(merged, r('3x600 centroid'), r('3x600 max')));
show('3x600 centroid -> 10x600 centroid', bootstrapDiff(merged, r('3x600 centroid'), r('10x600 centroid')));
show('one text 1200 -> title + one text 1200', bootstrapDiff(merged, r('one text, first 1200'), r('title + one text, first 1200')));
