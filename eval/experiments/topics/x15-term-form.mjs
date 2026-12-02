// Experiment 15: the form of a term anchor. Plain terms win on the (synthetic, term-friendly) knowledge-base benchmark,
// contextualised terms win on real dev videos. Is there a form that is good on both?
import { E, centroid, embedAll } from '../../lib/embed.mjs';
import { buildAnchors, printRows, runVariant, averageRows, phrasesOfTopics } from './lab.mjs';
import { kbBenchRow } from './kbbench.mjs';
const M = { signal: 'cc', cutoff: 0.66, topK: 1, plural: true };
const base = { nTerms: 12, entryNameKind: null };
const withForm = (form) => (phrase, matches) => {
  const specs = buildAnchors(phrase, matches, { ...base, template: form === 'plain' ? 'plain' : 'ctx' });
  if (form === 'plain' || form === 'ctx') return specs;
  const out = [];
  for (const s of specs) {
    if (s.kind === 'name') { out.push(s); continue; }
    if (form === 'both') { out.push(s, { ...s, text: s.raw }); continue; }
    if (form === 'centroid') out.push({ ...s, pair: [s.raw, s.text] });
  }
  return out;
};
// centroid form needs both texts embedded before buildModel: a tiny wrapper resolves the vectors lazily
const lazy = (fn) => (phrase, matches, index) => fn(phrase, matches, index).map((s) => (s.pair ? { ...s, get vector() { return centroid(s.pair.map((t) => E(t))); } } : s));
const variants = [
  ['plain terms, w 0.6', { match: M, customAnchors: withForm('plain') }],
  ['ctx terms, w 0.6', { match: M, customAnchors: withForm('ctx') }],
  ['ctx terms, w 0.8', { match: M, customAnchors: withForm('ctx'), hintWeight: 0.8 }],
  ['ctx terms, w 1.0', { match: M, customAnchors: withForm('ctx'), hintWeight: 1 }],
  ['plain AND ctx as separate anchors', { match: M, customAnchors: withForm('both') }],
  ['ctx "term (phrase)", w 0.6', { match: M, anchors: { ...base, template: 'ctxAfter' } }],
];
// pre-embed every plain term so the "both" form finds them
import { loadKB } from '../../lib/run.mjs';
await embedAll(loadKB().flatMap((e) => e.terms));
let first = true;
for (const [name, cfg] of variants) {
  const known = await runVariant(name, cfg);
  const half = averageRows(`  half unknown`, [await runVariant('', { ...cfg, unknown: phrasesOfTopics(0) }), await runVariant('', { ...cfg, unknown: phrasesOfTopics(1) })]);
  printRows([...known, ...half], { header: first }); first = false;
}
console.log('\nknowledge-base benchmark');
for (const [name, cfg] of variants) await kbBenchRow(name, cfg, ['exact', 'known', 'unknown']);
