// Ship candidates side by side in three regimes: every topic in the knowledge base, half of the topics truly absent
// (every entry any of its phrasings resolves to, plus the 2 next-nearest, removed), every topic truly absent.
// The shipping lexicon is untouched in all regimes (it is a separate, already-shipped file).
import { LEXICON } from '../../../../src/engine/lexicon.ts';
import { makeBaselineScorer } from '../../../lib/baseline.mjs';
import { E, dot, embedAll } from '../../../lib/embed.mjs';
import { HEADER, dev, makeScorerV, mean, measure, printRow, resolvePhrase } from './vlib.mjs';

const data = dev();
const topicOf = new Map(data.topics.flatMap((t) => t.phrasings.map((p) => [p, t])));
const parity = (k) => new Set(data.topics.filter((_, i) => i % 2 === k).flatMap((t) => t.phrasings));
const removeUnion = (phrase, index) => new Set(topicOf.get(phrase).phrasings.map((p) => resolvePhrase(p, index, { cutoff: 0 })?.entry.id).filter((x) => x !== undefined));
const removeDeep = (phrase, index) => { const s = removeUnion(phrase, index); for (let k = 0; k < 2; k++) { const m = resolvePhrase(phrase, index, { cutoff: 0, absent: s }); if (m) s.add(m.entry.id); } return s; };

await embedAll([...LEXICON.flatMap((e) => [...e.names, ...e.terms]), ...topicOf.keys()]);
const lexicon = (phrase) => {
  const name = phrase.replace(/\s+/g, ' ').trim().toLowerCase();
  const exact = LEXICON.find((e) => e.names.some((n) => n.toLowerCase() === name));
  if (exact) return exact.terms;
  let best = { sim: -1, terms: [] };
  for (const entry of LEXICON) for (const n of entry.names) { const sim = dot(E(phrase), E(n)); if (sim > best.sim) best = { sim, terms: entry.terms }; }
  return best.sim >= 0.85 ? best.terms : [];
};

const CANDIDATES = [
  ['A their recommendation (KB only, ≥.58, w .7)', {}],
  ['A′ KB only, exact only, w .6', { terms: 16, termWeight: 0.6, nearest: false }],
  ['B lexicon, else KB exact (fold), w .6', { terms: 16, termWeight: 0.6, lexicon, nearest: false }],
  ['B′ B without the plural fold', { terms: 16, termWeight: 0.6, lexicon, nearest: false, useFold: false }],
  ['C lexicon, else KB exact, else nearest ≥.58', { terms: 16, termWeight: 0.6, lexicon }],
  ['D lexicon, else KB exact, else nearest ≥.72', { terms: 16, termWeight: 0.6, lexicon, cutoff: 0.72 }],
];

async function averaged(name, cfgs) {
  for (const tier of ['card', 'watch']) {
    const rs = []; for (const c of cfgs) rs.push(await measure('', makeScorerV(c), tier, { quiet: true }));
    const avg = (f) => mean(rs.map(f));
    printRow({ name, tier, mAP: avg((r) => r.mAP), macroF1: avg((r) => r.macroF1), cv: avg((r) => r.cv), cvAllMean: avg((r) => r.cvAllMean), tau: avg((r) => r.tau), acc: avg((r) => r.acc), shown: avg((r) => r.shown), hidden: avg((r) => r.hidden),
      halves: { A: { acc: avg((r) => r.halves.A.acc) }, B: { acc: avg((r) => r.halves.B.acc) } }, perIdx: [0, 1, 2].map((i) => ({ mAP: avg((r) => r.perIdx[i].mAP), cv: avg((r) => r.perIdx[i].cv), acc: avg((r) => r.perIdx[i].acc) })) });
  }
}

console.log(HEADER);
const base = {};
for (const tier of ['card', 'watch']) base[tier] = await measure('baseline (shipping today)', makeBaselineScorer, tier);

console.log('\n── every topic in the knowledge base ──');
const known = {};
for (const [name, cfg] of CANDIDATES) for (const tier of ['card', 'watch']) known[`${name}|${tier}`] = await measure(name, makeScorerV(cfg), tier);
console.log('\n   paired all-split cvMacroF1 against the baseline (mean difference, share of the 462 splits won)');
for (const [name] of CANDIDATES) console.log(`   ${name.padEnd(46)} ${['card', 'watch'].map((tier) => { const d = known[`${name}|${tier}`].cvAll.map((x, i) => x - base[tier].cvAll[i]); return `${tier} ${(100 * mean(d)).toFixed(1).padStart(5)} (${(100 * mean(d.map((x) => (x > 0 ? 1 : 0)))).toFixed(0)}%)`; }).join('   ')}`);

console.log('\n── half of the topics truly absent from the knowledge base (both halves averaged) ──');
for (const [name, cfg] of CANDIDATES) await averaged(name, [0, 1].map((k) => ({ ...cfg, absentFor: (p, i) => (parity(k).has(p) ? removeDeep(p, i) : null) })));

console.log('\n── every topic truly absent from the knowledge base ──');
for (const [name, cfg] of CANDIDATES) for (const tier of ['card', 'watch']) await measure(name, makeScorerV({ ...cfg, absentFor: removeDeep }), tier);
