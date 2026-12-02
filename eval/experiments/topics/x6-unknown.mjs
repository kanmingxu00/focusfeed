// Experiment 6: what happens when the typed topic is NOT in the knowledge base (its matched entries removed).
import { describeResolved, printRows, unknownProtocol, runVariant } from './lab.mjs';
const A = { nTerms: 12, template: 'ctx' };
const variants = [
  ['exact only', { match: { cutoff: 2 }, anchors: A }],
  ['alias max >=0.8, top-1', { match: { signal: 'alias', cutoff: 0.8, topK: 1 }, anchors: A }],
  ['entry centroid >=0.65, top-3 .05', { match: { signal: 'full', cutoff: 0.65, topK: 3, delta: 0.05 }, anchors: A }],
  ['entry centroid >=0.55, top-3 .05', { match: { signal: 'full', cutoff: 0.55, topK: 3, delta: 0.05 }, anchors: A }],
  ['entry centroid >=0.55, top-1', { match: { signal: 'full', cutoff: 0.55, topK: 1 }, anchors: A }],
  ['entry centroid >=0.45, top-3 .05', { match: { signal: 'full', cutoff: 0.45, topK: 3, delta: 0.05 }, anchors: A }],
];
let first = true;
printRows(await runVariant('name only (no knowledge base)', { match: null }), { header: true });
for (const [name, cfg] of variants) {
  const r = await unknownProtocol(name, cfg);
  printRows([...r.known, ...r.half, ...r.all], { header: false });
  if (process.argv.includes('--resolved')) console.log(describeResolved());
}
