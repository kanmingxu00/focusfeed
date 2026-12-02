// Experiment 10: hard cut-off versus confidence-weighted term evidence, on the knowledge-base benchmark.
// A rule is better if it gains more in "known" for the same loss in "unknown".
import { kbBenchRow } from './kbbench.mjs';
const T = { nTerms: 12 };
const R = ['known', 'unknown'];
await kbBenchRow('name only', { match: null }, R);
for (const sig of ['cc', 'centroid']) {
  for (const c of sig === 'cc' ? [0.54, 0.61, 0.66, 0.71] : [0.54, 0.62, 0.68, 0.74]) await kbBenchRow(`${sig} hard cut-off ${c}, top-1`, { match: { signal: sig, cutoff: c, topK: 1 }, anchors: T }, R);
  for (const [lo, hi] of [[0.5, 0.7], [0.5, 0.8], [0.55, 0.75], [0.6, 0.8], [0.55, 0.85]]) await kbBenchRow(`${sig} soft ${lo}-${hi}, top-1`, { match: { signal: sig, cutoff: lo, topK: 1 }, anchors: T, confidence: { lo, hi } }, R);
  for (const [lo, hi] of [[0.5, 0.7], [0.55, 0.75]]) await kbBenchRow(`${sig} soft ${lo}-${hi}, top-3 .05`, { match: { signal: sig, cutoff: lo, topK: 3, delta: 0.05 }, anchors: T, confidence: { lo, hi } }, R);
}
