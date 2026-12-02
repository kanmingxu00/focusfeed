// Experiment 5: how to map a phrase to entries (anchors fixed: 12 contextualised terms per entry, baseline blend).
import { printRows, runVariant } from './lab.mjs';
const A = { nTerms: 12, template: 'ctx' };
const variants = [
  ['exact only', { match: { cutoff: 2 }, anchors: A }],
  ['alias max >=0.9, top-1', { match: { signal: 'alias', cutoff: 0.9, topK: 1 }, anchors: A }],
  ['alias max >=0.8, top-1', { match: { signal: 'alias', cutoff: 0.8, topK: 1 }, anchors: A }],
  ['alias max >=0.7, top-1', { match: { signal: 'alias', cutoff: 0.7, topK: 1 }, anchors: A }],
  ['alias max >=0.7, top-3 within .05', { match: { signal: 'alias', cutoff: 0.7, topK: 3, delta: 0.05 }, anchors: A }],
  ['label centroid >=0.75, top-1', { match: { signal: 'centroid', cutoff: 0.75, topK: 1 }, anchors: A }],
  ['label centroid >=0.65, top-1', { match: { signal: 'centroid', cutoff: 0.65, topK: 1 }, anchors: A }],
  ['label centroid >=0.65, top-3 within .05', { match: { signal: 'centroid', cutoff: 0.65, topK: 3, delta: 0.05 }, anchors: A }],
  ['entry centroid >=0.70, top-1', { match: { signal: 'full', cutoff: 0.7, topK: 1 }, anchors: A }],
  ['entry centroid >=0.65, top-1', { match: { signal: 'full', cutoff: 0.65, topK: 1 }, anchors: A }],
  ['entry centroid >=0.55, top-1', { match: { signal: 'full', cutoff: 0.55, topK: 1 }, anchors: A }],
  ['entry centroid >=0.65, top-3 within .05', { match: { signal: 'full', cutoff: 0.65, topK: 3, delta: 0.05 }, anchors: A }],
  ['entry centroid >=0.55, top-3 within .05', { match: { signal: 'full', cutoff: 0.55, topK: 3, delta: 0.05 }, anchors: A }],
  ['entry centroid >=0.55, top-3 within .10', { match: { signal: 'full', cutoff: 0.55, topK: 3, delta: 0.1 }, anchors: A }],
  ['entry centroid >=0.55, top-3 .05, soft .55-.75', { match: { signal: 'full', cutoff: 0.55, topK: 3, delta: 0.05 }, anchors: A, confidence: { lo: 0.45, hi: 0.7 } }],
  ['entry centroid >=0.55 top-3 .05 +expand exact', { match: { signal: 'full', cutoff: 0.55, topK: 3, delta: 0.05, expandExact: true }, anchors: A }],
];
let first = true;
const only = process.argv[2];
for (const [name, cfg] of variants) { if (only && !name.includes(only)) continue; printRows(await runVariant(name, cfg), { header: first }); first = false; }
