import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { perTopicTable, printRows, runVariant } from './lab.mjs';
const M = { signal: 'alias', cutoff: 0.8, topK: 1 };
const variants = [
  ['baseline (lexicon)', null, makeBaselineScorer],
  ['name only', { match: null }],
  ['kb >=0.8, 12 terms', { match: M, anchors: { nTerms: 12 } }],
  ['kb >=0.8, 8 examples', { match: M, anchors: { nTerms: 0, nExamples: 8 } }],
];
for (const [name, cfg, mk] of variants) {
  const rows = await runVariant(name, cfg, { makeScorer: mk, tiers: ['card'] });
  printRows(rows);
  console.log(perTopicTable(rows[0]));
}
