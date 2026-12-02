// Experiment 8: matching rules on the knowledge-base benchmark (≈300 topics, sibling titles as hard negatives).
import { kbBenchRow } from './kbbench.mjs';
const A = { nTerms: 12, template: 'ctx' };
console.log('columns per regime: mAP, cross-validated macro-F1 at one global threshold, share of phrases matched to the RIGHT entry, to ANY entry, share of sibling titles shown at the global threshold');
await kbBenchRow('name only', { match: null });
await kbBenchRow('plain terms, exact only', { match: { cutoff: 2 }, anchors: { nTerms: 12 } }, ['exact']);
await kbBenchRow('ctx terms, exact only', { match: { cutoff: 2 }, anchors: A }, ['exact']);
for (const [label, signal, cuts] of [['alias max', 'alias', [0.59, 0.68, 0.73, 0.79]], ['label centroid', 'centroid', [0.54, 0.62, 0.68, 0.74]], ['entry centroid', 'full', [0.54, 0.60, 0.65, 0.69]], ['mean(alias max, entry c.)', 'mixfull', [0.56, 0.63, 0.68, 0.72]], ['mean(label c., entry c.)', 'cc', [0.54, 0.61, 0.66, 0.71]]]) {
  for (const c of cuts) for (const K of [1, 3]) await kbBenchRow(`${label} >=${c} top-${K}`, { match: { signal, cutoff: c, topK: K, delta: 0.05 }, anchors: A }, ['known', 'unknown']);
}
