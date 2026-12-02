// Final tables for NOTES.md: the recommended scorer (best.mjs), its ablations, and the unknown-topic protocol.
//   node eval/experiments/topics/final.mjs [--kb]
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { loadTopics } from '../../lib/data.mjs';
import { makeScorerWith as best } from './best.mjs';
import { averageRows, phrasesOfTopics, printRows, runVariant } from './lab.mjs';
import { kbBenchRow } from './kbbench.mjs';

const M = { signal: 'cc', cutoff: 0.58, topK: 1, plural: true };
const A = { nTerms: 12, template: 'ctx', entryNameKind: null };
const R = { match: M, anchors: A, hintWeight: 0.7 };
const half = async (name, mk) => averageRows(name, [await runVariant('', null, { makeScorer: mk(phrasesOfTopics(0)) }), await runVariant('', null, { makeScorer: mk(phrasesOfTopics(1)) })]);

console.log('── recommended scorer (best.mjs) and reference points ──');
printRows(await runVariant('baseline (42-entry lexicon)', null, { makeScorer: makeBaselineScorer }));
printRows(await runVariant('name only (no lexicon, no KB)', { match: null }), { header: false });
printRows(await runVariant('RECOMMENDED (best.mjs)', null, { makeScorer: best() }), { header: false });
printRows(await half('  half of the topics unknown', (set) => best({ unknown: (p) => set.has(p) })), { header: false });
printRows(await runVariant('  every topic unknown', null, { makeScorer: best({ unknown: () => true }) }), { header: false });
printRows(await runVariant('  every topic unknown, cut-off 0.66', null, { makeScorer: best({ unknown: () => true, params: { cutoff: 0.66 } }) }), { header: false });
printRows(await runVariant('  every topic unknown, no fuzzy match', null, { makeScorer: best({ unknown: () => true, params: { cutoff: 2 } }) }), { header: false });

console.log('\n── ablations: one change at a time from the recommended configuration ──');
const abl = [
  ['recommended (lab re-implementation)', R],
  ['exact match only (no nearest entry)', { ...R, match: { ...M, cutoff: 2 } }],
  ['no plural fold in the exact match', { ...R, match: { ...M, plural: false } }],
  ['cut-off 0.66 instead of 0.58', { ...R, match: { ...M, cutoff: 0.66 } }],
  ['nearest by best label (alias max >= 0.68)', { ...R, match: { ...M, signal: 'alias', cutoff: 0.68 } }],
  ['nearest by label centroid >= 0.62', { ...R, match: { ...M, signal: 'centroid', cutoff: 0.62 } }],
  ['nearest by entry centroid >= 0.54, top-3', { ...R, match: { signal: 'full', cutoff: 0.54, topK: 3, delta: 0.05, plural: true } }],
  ['plain terms instead of "phrase: term"', { ...R, anchors: { ...A, template: 'plain' } }],
  ['plain terms, w 0.6 (baseline rule on KB)', { ...R, anchors: { ...A, template: 'plain' }, hintWeight: 0.6 }],
  ['w 0.6', { ...R, hintWeight: 0.6 }],
  ['w 1.0 (name and terms simply maxed)', { ...R, hintWeight: 1 }],
  ['4 terms', { ...R, anchors: { ...A, nTerms: 4 } }],
  ['8 terms', { ...R, anchors: { ...A, nTerms: 8 } }],
  ['12 terms + 8 example titles', { ...R, anchors: { ...A, nExamples: 8, exampleTemplate: 'ctx' } }],
  ['8 example titles instead of terms', { ...R, anchors: { ...A, nTerms: 0, nExamples: 8 } }],
  ['+ aliases as extra names', { ...R, anchors: { ...A, aliasKind: 'name' } }],
  ['+ aliases as extra terms', { ...R, anchors: { ...A, aliasKind: 'term' } }],
  ['mean of top-2 terms instead of max', { ...R, termAgg: 'top2' }],
  ['one centroid prototype of the terms', { ...R, prototype: 'terms' }],
  ['term score re-standardised (count-invariant)', { ...R, recal: true }],
];
let first = true;
for (const [name, cfg] of abl) { printRows(await runVariant(name, cfg), { header: first }); first = false; }

if (process.argv.includes('--kb')) {
  console.log('\n── the same on the knowledge-base benchmark (306 topics; sibling titles are the negatives) ──');
  await kbBenchRow('name only', { match: null });
  for (const [name, cfg] of abl) await kbBenchRow(name, cfg);
}
