// Experiment 17: the shipping 42-entry lexicon versus the knowledge base, and both together.
// (The lexicon's terms closely paraphrase the labelling definitions of several dev topics, so it is flattered here.)
import { LEXICON } from '../../../src/engine/lexicon.ts';
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { E, dot, embedAll } from '../../lib/embed.mjs';
import { buildAnchors, norm, perTopicTable, printRows, runVariant } from './lab.mjs';
await embedAll(LEXICON.flatMap((e) => [...e.names, ...e.terms]));
const lexiconTerms = (phrase) => {
  const exact = LEXICON.find((e) => e.names.some((n) => norm(n) === norm(phrase)));
  if (exact) return exact.terms;
  let best = { sim: -1, terms: [] };
  for (const entry of LEXICON) for (const n of entry.names) { const sim = dot(E(phrase), E(n)); if (sim > best.sim) best = { sim, terms: entry.terms }; }
  return best.sim >= 0.85 ? best.terms : [];
};
const M = { signal: 'cc', cutoff: 0.66, topK: 1, plural: true };
const A = { nTerms: 12, template: 'ctx', entryNameKind: null };
const name = (p) => ({ text: p, kind: 'name', source: 'typed' });
const lex = (p, tpl) => lexiconTerms(p).map((t) => ({ text: tpl === 'ctx' ? `${p}: ${t}` : t, raw: t, kind: 'term', source: 'lexicon' }));
const variants = [
  ['baseline (lexicon, plain, w 0.6)', null, makeBaselineScorer],
  ['lexicon, plain terms, w 0.7', { match: null, hintWeight: 0.7, customAnchors: (p) => [name(p), ...lex(p, 'plain')] }],
  ['lexicon, ctx terms, w 0.6', { match: null, hintWeight: 0.6, customAnchors: (p) => [name(p), ...lex(p, 'ctx')] }],
  ['lexicon, ctx terms, w 0.7', { match: null, hintWeight: 0.7, customAnchors: (p) => [name(p), ...lex(p, 'ctx')] }],
  ['KB, ctx terms, w 0.7 (recommended)', { match: M, anchors: A, hintWeight: 0.7 }],
  ['lexicon first, else KB (ctx, w 0.7)', { match: M, hintWeight: 0.7, customAnchors: (p, m) => (lexiconTerms(p).length ? [name(p), ...lex(p, 'ctx')] : buildAnchors(p, m, A)) }],
  ['lexicon + KB union (ctx, w 0.7)', { match: M, hintWeight: 0.7, customAnchors: (p, m) => [...buildAnchors(p, m, A), ...lex(p, 'ctx')] }],
];
let first = true;
for (const [n, cfg, mk] of variants) { const rows = await runVariant(n, cfg, { makeScorer: mk }); printRows(rows, { header: first }); first = false; if (process.argv.includes('--per-topic')) console.log(perTopicTable(rows[0])); }
