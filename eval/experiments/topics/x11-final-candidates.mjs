// Experiment 11: head-to-head of the final candidates on dev, in the three regimes, both tiers.
import { averageRows, describeResolved, phrasesOfTopics, printRows, runVariant } from './lab.mjs';
const sel = process.argv[2];
const cands = [];
for (const [sig, cuts] of [['centroid', [0.62, 0.68, 0.74]], ['cc', [0.61, 0.66]]]) for (const c of cuts) for (const K of [1, 3]) for (const tpl of ['plain', 'ctx'])
  cands.push([`${sig}>=${c} top-${K} ${tpl}`, { match: { signal: sig, cutoff: c, topK: K, delta: 0.05, plural: true }, anchors: { nTerms: 12, template: tpl } }]);
let first = true;
for (const [name, cfg] of cands) {
  if (sel && !name.includes(sel)) continue;
  const known = await runVariant(name, cfg);
  if (process.argv.includes('--resolved')) console.log(describeResolved());
  const half = averageRows(`  half unknown`, [await runVariant('', { ...cfg, unknown: phrasesOfTopics(0) }), await runVariant('', { ...cfg, unknown: phrasesOfTopics(1) })]);
  const all = await runVariant(`  all unknown`, { ...cfg, unknown: 'all' });
  printRows([...known, ...half, ...all], { header: first }); first = false;
}
