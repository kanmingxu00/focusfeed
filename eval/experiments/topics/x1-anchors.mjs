// Experiment 1: which anchors help, with the matching held fixed (exact name/alias, else nearest label >= 0.8).
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { printRows, runVariant } from './lab.mjs';

const M = { signal: 'alias', cutoff: 0.8, topK: 1 };
const variants = [
  ['baseline (lexicon)', null, makeBaselineScorer],
  ['name only', { match: null }],
  ['kb exact-only, 12 terms', { match: { ...M, cutoff: 2 }, anchors: { nTerms: 12 } }],
  ['kb >=0.8, 12 terms', { match: M, anchors: { nTerms: 12 } }],
  ['kb >=0.8, aliases as name', { match: M, anchors: { nTerms: 0, aliasKind: 'name' } }],
  ['kb >=0.8, aliases as term', { match: M, anchors: { nTerms: 0, aliasKind: 'term' } }],
  ['kb >=0.8, 8 examples', { match: M, anchors: { nTerms: 0, nExamples: 8 } }],
  ['kb >=0.8, terms+examples', { match: M, anchors: { nTerms: 12, nExamples: 8 } }],
  ['kb >=0.8, terms+aliases(term)', { match: M, anchors: { nTerms: 12, aliasKind: 'term' } }],
  ['kb >=0.8, terms+aliases(name)', { match: M, anchors: { nTerms: 12, aliasKind: 'name' } }],
  ['kb >=0.8, terms+ex+aliases(term)', { match: M, anchors: { nTerms: 12, nExamples: 8, aliasKind: 'term' } }],
];
let first = true;
for (const [name, cfg, mk] of variants) { printRows(await runVariant(name, cfg, { makeScorer: mk }), { header: first }); first = false; }
