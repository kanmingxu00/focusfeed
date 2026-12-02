// Experiment 3: headroom of matching. An "oracle" hand-assigns each dev topic to the entries a perfect matcher
// would find (diagnostic only: this is NOT a shippable variant, it shows the ceiling for the matching step).
import { loadTopics } from '../../lib/data.mjs';
import { norm, perTopicTable, printRows, runVariant } from './lab.mjs';
const ORACLE = {
  'system-design': ['system design'], programming: ['programming'], 'tech-news': ['tech news'], 'piano-performance': ['piano'],
  guitar: ['guitar lessons', 'acoustic guitar', 'electric guitar'], 'learn-chinese': ['learn Chinese'], 'learn-spanish': ['learn Spanish'],
  'personal-finance': ['personal finance', 'investing'], crypto: ['cryptocurrency', 'Bitcoin'], cooking: ['cooking'], mukbang: ['mukbang', 'eating challenges'], basketball: ['basketball', 'NBA'],
};
const ORACLE1 = Object.fromEntries(Object.entries(ORACLE).map(([k, v]) => [k, v.slice(0, 1)]));
const topicOf = new Map(loadTopics('dev').flatMap((t) => t.phrasings.map((p) => [p, t.key])));
const oracle = (table) => (phrase, index) => table[topicOf.get(phrase)].map((n) => ({ entry: index.entries.find((e) => e.name === n), sim: 1, exact: norm(n) === norm(phrase), via: n }));
const M = { signal: 'alias', cutoff: 0.8, topK: 1 };
const A = { nTerms: 12, template: 'ctx' };
const variants = [
  ['ctx terms, match alias>=0.8', { match: M, anchors: A }],
  ['ctx terms, ORACLE top-1 entry', { match: M, customMatches: oracle(ORACLE1), anchors: A }],
  ['ctx terms, ORACLE 1-3 entries (24 terms)', { match: M, customMatches: oracle(ORACLE), anchors: { ...A, nTerms: 24 } }],
  ['ctx terms+8 ex, ORACLE top-1', { match: M, customMatches: oracle(ORACLE1), anchors: { ...A, nExamples: 8 } }],
  ['ctx terms+ctx ex, ORACLE top-1', { match: M, customMatches: oracle(ORACLE1), anchors: { ...A, nExamples: 8, exampleTemplate: 'ctx' } }],
  ['plain terms, ORACLE top-1', { match: M, customMatches: oracle(ORACLE1), anchors: { nTerms: 12 } }],
];
let first = true;
for (const [name, cfg] of variants) { const rows = await runVariant(name, cfg); printRows(rows, { header: first }); first = false; if (process.argv.includes('--per-topic')) console.log(perTopicTable(rows[0])); }
