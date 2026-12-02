// Experiment 7: matching signals on dev at equal-risk cut-offs (from experiment 4c), known and half-unknown.
import { averageRows, describeResolved, phrasesOfTopics, printRows, runVariant } from './lab.mjs';
const A = { nTerms: 12, template: 'ctx' };
const grid = [
  ['alias max', 'alias', [0.59, 0.68, 0.73]],
  ['label centroid', 'centroid', [0.54, 0.62, 0.68]],
  ['entry centroid', 'full', [0.54, 0.60, 0.65]],
  ['mean(alias max, entry centroid)', 'mixfull', [0.56, 0.63, 0.68]],
  ['mean(label centroid, entry centroid)', 'cc', [0.54, 0.61, 0.66]],
];
let first = true;
for (const [label, signal, cuts] of grid) for (const [i, c] of cuts.entries()) for (const K of [1, 3]) {
  const cfg = { match: { signal, cutoff: c, topK: K, delta: 0.05 }, anchors: A };
  const name = `${label} risk${[75, 50, 30][i]} c=${c} top-${K}`;
  const known = await runVariant(name, cfg);
  if (process.argv.includes('--resolved')) console.log(describeResolved());
  const half = averageRows(`  half unknown`, [await runVariant('', { ...cfg, unknown: phrasesOfTopics(0) }), await runVariant('', { ...cfg, unknown: phrasesOfTopics(1) })]);
  const all = await runVariant(`  all unknown`, { ...cfg, unknown: 'all' });
  printRows([...known, ...half, ...all].filter((r) => r.tier === 'card' || process.argv.includes('--watch')), { header: first }); first = false;
}
