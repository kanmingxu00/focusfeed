// Experiment 9: anchors and combination rules on the knowledge-base benchmark (exact regime = the entry is known and
// matched; known regime = fuzzy match with mean(label centroid, entry centroid) >= 0.54, top-1).
import { kbBenchRow } from './kbbench.mjs';
const M = { signal: 'cc', cutoff: 0.54, topK: 1 };
const T = { nTerms: 12 };
const rows = [
  ['name only', { match: null }],
  ['12 plain terms, blend 0.6, max', { match: M, anchors: T }],
  ['12 ctx terms "phrase: term"', { match: M, anchors: { ...T, template: 'ctx' } }],
  ['12 ctx terms "term (phrase)"', { match: M, anchors: { ...T, template: 'ctxAfter' } }],
  ['plain, blend 0.4', { match: M, anchors: T, hintWeight: 0.4 }],
  ['plain, blend 0.8', { match: M, anchors: T, hintWeight: 0.8 }],
  ['plain, pure max (w=1)', { match: M, anchors: T, hintWeight: 1 }],
  ['plain, top-2 mean', { match: M, anchors: T, termAgg: 'top2' }],
  ['plain, top-3 mean', { match: M, anchors: T, termAgg: 'top3' }],
  ['plain, max + recalibrated', { match: M, anchors: T, recal: true }],
  ['plain, centroid of terms as one anchor', { match: M, anchors: T, prototype: 'terms' }],
  ['plain, terms + their centroid', { match: M, anchors: T, prototype: 'add' }],
  ['4 plain terms (first)', { match: M, anchors: { nTerms: 4 } }],
  ['8 plain terms (first)', { match: M, anchors: { nTerms: 8 } }],
  ['6 plain terms nearest to phrase', { match: M, anchors: { nTerms: 6, select: 'near' } }],
  ['6 plain terms farthest from phrase', { match: M, anchors: { nTerms: 6, select: 'far' } }],
  ['12 terms + aliases as terms', { match: M, anchors: { ...T, aliasKind: 'term' } }],
  ['12 terms + aliases as names', { match: M, anchors: { ...T, aliasKind: 'name' } }],
  ['aliases as names only', { match: M, anchors: { nTerms: 0, aliasKind: 'name' } }],
  ['12 terms, entry name not used', { match: M, anchors: { ...T, entryNameKind: null } }],
  ['12 terms, entry name as a name', { match: M, anchors: { ...T, entryNameKind: 'name' } }],
];
const only = process.argv[2];
for (const [name, cfg] of rows) if (!only || name.includes(only)) await kbBenchRow(name, cfg, ['exact', 'known', 'unknown']);
