// Experiment 12: anchor ablations on dev around the recommended matcher (exact with plural fold, else
// mean(label centroid, entry centroid) >= 0.66, top-1), contextualised terms, baseline blend.
import { averageRows, phrasesOfTopics, printRows, runVariant } from './lab.mjs';
const M = { signal: 'cc', cutoff: 0.66, topK: 1, plural: true };
const A = { nTerms: 12, template: 'ctx' };
const rows = [
  ['recommended: 12 ctx terms', { match: M, anchors: A }],
  ['4 ctx terms (first)', { match: M, anchors: { ...A, nTerms: 4 } }],
  ['8 ctx terms (first)', { match: M, anchors: { ...A, nTerms: 8 } }],
  ['6 ctx terms nearest the phrase', { match: M, anchors: { ...A, nTerms: 6, select: 'near' } }],
  ['6 ctx terms farthest from the phrase', { match: M, anchors: { ...A, nTerms: 6, select: 'far' } }],
  ['12 ctx terms + 8 plain examples', { match: M, anchors: { ...A, nExamples: 8 } }],
  ['12 ctx terms + 8 ctx examples', { match: M, anchors: { ...A, nExamples: 8, exampleTemplate: 'ctx' } }],
  ['8 plain examples only', { match: M, anchors: { nTerms: 0, nExamples: 8 } }],
  ['8 ctx examples only', { match: M, anchors: { nTerms: 0, nExamples: 8, exampleTemplate: 'ctx' } }],
  ['12 ctx terms + aliases as terms', { match: M, anchors: { ...A, aliasKind: 'term' } }],
  ['12 ctx terms + aliases as names', { match: M, anchors: { ...A, aliasKind: 'name' } }],
  ['12 ctx terms, entry name unused', { match: M, anchors: { ...A, entryNameKind: null } }],
  ['12 ctx terms, blend 0.4', { match: M, anchors: A, hintWeight: 0.4 }],
  ['12 ctx terms, blend 0.5', { match: M, anchors: A, hintWeight: 0.5 }],
  ['12 ctx terms, blend 0.8', { match: M, anchors: A, hintWeight: 0.8 }],
  ['12 ctx terms, top-2 mean', { match: M, anchors: A, termAgg: 'top2' }],
  ['12 ctx terms, max recalibrated', { match: M, anchors: A, recal: true }],
  ['12 ctx terms, centroid prototype', { match: M, anchors: A, prototype: 'terms' }],
  ['12 ctx terms, no contrast penalty', { match: M, anchors: A, contrastWeight: 0 }],
];
const only = process.argv[2];
let first = true;
for (const [name, cfg] of rows) {
  if (only && !name.includes(only)) continue;
  const known = await runVariant(name, cfg);
  const half = process.argv.includes('--half') ? averageRows(`  half unknown`, [await runVariant('', { ...cfg, unknown: phrasesOfTopics(0) }), await runVariant('', { ...cfg, unknown: phrasesOfTopics(1) })]) : [];
  printRows([...known, ...half], { header: first }); first = false;
}
