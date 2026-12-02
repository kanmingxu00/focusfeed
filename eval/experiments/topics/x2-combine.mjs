// Experiment 2: how to combine term anchors with the name (matching fixed: exact, else nearest label >= 0.8).
import { printRows, runVariant } from './lab.mjs';
const M = { signal: 'alias', cutoff: 0.8, topK: 1 };
const T = { nTerms: 12 };
const variants = [
  ['terms, blend 0.6 max (baseline rule)', { match: M, anchors: T }],
  ['terms, blend 0.4', { match: M, anchors: T, hintWeight: 0.4 }],
  ['terms, blend 0.8', { match: M, anchors: T, hintWeight: 0.8 }],
  ['terms, pure max (w=1)', { match: M, anchors: T, hintWeight: 1 }],
  ['terms, top2 mean, blend 0.6', { match: M, anchors: T, termAgg: 'top2' }],
  ['terms, top3 mean, blend 0.6', { match: M, anchors: T, termAgg: 'top3' }],
  ['terms, max + recal', { match: M, anchors: T, recal: true }],
  ['terms, top3 + recal', { match: M, anchors: T, termAgg: 'top3', recal: true }],
  ['terms, centroid prototype, blend 0.6', { match: M, anchors: T, prototype: 'terms' }],
  ['terms, centroid of name+terms only', { match: M, anchors: T, prototype: 'all' }],
  ['terms + their centroid', { match: M, anchors: T, prototype: 'add' }],
  ['ctx "phrase: term", blend 0.6', { match: M, anchors: { ...T, template: 'ctx' } }],
  ['ctx "phrase: term", pure max', { match: M, anchors: { ...T, template: 'ctx' }, hintWeight: 1 }],
  ['ctx "term (phrase)", blend 0.6', { match: M, anchors: { ...T, template: 'ctxAfter' } }],
  ['ctx "phrase term", blend 0.6', { match: M, anchors: { ...T, template: 'ctxSpace' } }],
  ['ctx "phrase term", pure max', { match: M, anchors: { ...T, template: 'ctxSpace' }, hintWeight: 1 }],
];
let first = true;
for (const [name, cfg] of variants) { printRows(await runVariant(name, cfg), { header: first }); first = false; }
