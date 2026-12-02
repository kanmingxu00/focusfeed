// Experiment 22: choose a matched entry's terms by offline distinctiveness (see distinct.mjs) instead of taking the
// first 12. Motivation: the failure list shows terms firing on sibling topics ("Chinese listening practice" on Spanish
// listening videos, "Lang Lang" on anything that says "language").
import { loadKB } from '../../lib/run.mjs';
import { averageRows, phrasesOfTopics, printRows, runVariant } from './lab.mjs';
import { kbBenchRow } from './kbbench.mjs';
import { prepareDistinctiveness, rankedTerms } from './distinct.mjs';
await prepareDistinctiveness(loadKB());
const M = { signal: 'cc', cutoff: 0.58, topK: 1, plural: true };
const pickTerms = ({ n = 12, minMargin = -9, ctx = true, rankCtx = false }) => (phrase, matches, index) => {
  const specs = [{ text: phrase, kind: 'name', source: 'typed' }];
  const m = matches[0];
  if (!m) return specs;
  const ranked = rankedTerms(m.entry, index, rankCtx ? (t) => `${m.entry.name}: ${t}` : (t) => t).filter((r) => r.margin >= minMargin).slice(0, n);
  for (const r of ranked) specs.push({ text: ctx ? `${phrase}: ${r.term}` : r.term, raw: r.term, kind: 'term', source: m.entry.name });
  return specs;
};
const variants = [
  ['recommended: first 12, ctx, w 0.7', { match: M, anchors: { nTerms: 12, template: 'ctx', entryNameKind: null }, hintWeight: 0.7 }],
  ['ctx, 8 most distinctive', { match: M, hintWeight: 0.7, customAnchors: pickTerms({ n: 8 }) }],
  ['ctx, 6 most distinctive', { match: M, hintWeight: 0.7, customAnchors: pickTerms({ n: 6 }) }],
  ['ctx, margin >= 0 only', { match: M, hintWeight: 0.7, customAnchors: pickTerms({ minMargin: 0 }) }],
  ['ctx, margin >= 0.05 only', { match: M, hintWeight: 0.7, customAnchors: pickTerms({ minMargin: 0.05 }) }],
  ['plain, first 12 (w 0.6)', { match: M, anchors: { nTerms: 12, template: 'plain', entryNameKind: null }, hintWeight: 0.6 }],
  ['plain, 8 most distinctive (w 0.6)', { match: M, hintWeight: 0.6, customAnchors: pickTerms({ n: 8, ctx: false }) }],
  ['plain, 6 most distinctive (w 0.6)', { match: M, hintWeight: 0.6, customAnchors: pickTerms({ n: 6, ctx: false }) }],
  ['plain, margin >= 0.05 only (w 0.6)', { match: M, hintWeight: 0.6, customAnchors: pickTerms({ minMargin: 0.05, ctx: false }) }],
];
if (process.argv.includes('--show')) {
  const { buildIndex } = await import('./lab.mjs');
  const index = await buildIndex(loadKB());
  for (const name of ['learn Chinese', 'piano', 'programming', 'tech news', 'mukbang', 'personal finance']) {
    const e = index.entries.find((x) => x.name === name);
    console.log(`\n${name}:\n` + rankedTerms(e, index).map((r) => `   ${r.margin.toFixed(3).padStart(7)}  ${r.term.padEnd(32)} own ${r.own.toFixed(2)}  rival ${r.rival} ${r.other.toFixed(2)}`).join('\n'));
  }
}
let first = true;
for (const [name, cfg] of variants) {
  const known = await runVariant(name, cfg);
  const all = await runVariant(`  all unknown`, { ...cfg, unknown: 'all' });
  printRows([...known, ...all], { header: first }); first = false;
}
console.log('\nknowledge-base benchmark');
for (const [name, cfg] of variants) await kbBenchRow(name, cfg);
