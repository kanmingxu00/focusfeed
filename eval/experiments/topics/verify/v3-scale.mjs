// Is the "topics with terms live on a higher scale than bare-name topics" problem fixable with a parameter-free
// re-normalisation of the final topic score against the reference titles (no evaluation videos involved)?
// And: the lowest-risk product change, "lexicon first, else knowledge base".
import { LEXICON } from '../../../../src/engine/lexicon.ts';
import { E, dot, embedAll } from '../../../lib/embed.mjs';
import { HEADER, dev, makeScorerV, mean, measure, printRow, resolvePhrase } from './vlib.mjs';

const data = dev();
const topicOf = new Map(data.topics.flatMap((t) => t.phrasings.map((p) => [p, t])));
const parity = (k) => new Set(data.topics.filter((_, i) => i % 2 === k).flatMap((t) => t.phrasings));
const removeOwn = (phrase, index, match) => (match ? new Set([match.entry.id]) : null);
const removeUnion = (phrase, index) => new Set(topicOf.get(phrase).phrasings.map((p) => resolvePhrase(p, index, { cutoff: 0 })?.entry.id).filter((x) => x !== undefined));
const removeDeep = (phrase, index) => { const s = removeUnion(phrase, index); for (let k = 0; k < 2; k++) { const m = resolvePhrase(phrase, index, { cutoff: 0, absent: s }); if (m) s.add(m.entry.id); } return s; };

await embedAll([...LEXICON.flatMap((e) => [...e.names, ...e.terms]), ...topicOf.keys()]);
/** The shipping lexicon lookup (exact name, else nearest name ≥ 0.85), copied from eval/lib/baseline.mjs. */
const lexicon = (phrase) => {
  const name = phrase.replace(/\s+/g, ' ').trim().toLowerCase();
  const exact = LEXICON.find((e) => e.names.some((n) => n.toLowerCase() === name));
  if (exact) return exact.terms;
  let best = { sim: -1, terms: [] };
  for (const entry of LEXICON) for (const n of entry.names) { const sim = dot(E(phrase), E(n)); if (sim > best.sim) best = { sim, terms: entry.terms }; }
  return best.sim >= 0.85 ? best.terms : [];
};
console.log('dev phrases the lexicon knows:', [...topicOf.keys()].filter((p) => lexicon(p).length).join(' | '));

async function both(name, cfg) { for (const tier of ['card', 'watch']) await measure(name, makeScorerV(cfg), tier); }
async function averaged(name, cfgs) {
  for (const tier of ['card', 'watch']) {
    const rs = []; for (const c of cfgs) rs.push(await measure('', makeScorerV(c), tier, { quiet: true }));
    const avg = (f) => mean(rs.map(f));
    printRow({ name, tier, mAP: avg((r) => r.mAP), macroF1: avg((r) => r.macroF1), cv: avg((r) => r.cv), cvAllMean: avg((r) => r.cvAllMean), tau: avg((r) => r.tau), acc: avg((r) => r.acc), shown: avg((r) => r.shown), hidden: avg((r) => r.hidden),
      halves: { A: { acc: avg((r) => r.halves.A.acc) }, B: { acc: avg((r) => r.halves.B.acc) } }, perIdx: [0, 1, 2].map((i) => ({ mAP: avg((r) => r.perIdx[i].mAP), cv: avg((r) => r.perIdx[i].cv), acc: avg((r) => r.perIdx[i].acc) })) });
  }
}

console.log(HEADER);
const S1 = { terms: 16, termWeight: 0.6 };
for (const renorm of [null, 'center', 'std', 'q90']) {
  const R = { ...S1, renorm };
  console.log(`\n── renorm: ${renorm ?? 'none (as recommended, w .6)'} ──`);
  await both('all topics known', R);
  await averaged('half of topics name-only', [{ ...R, nameOnly: (p) => parity(0).has(p) }, { ...R, nameOnly: (p) => parity(1).has(p) }]);
  await both('own entry removed, cutoff .58', { ...R, absentFor: removeOwn });
  await both('own entry removed, cutoff .66', { ...R, absentFor: removeOwn, cutoff: 0.66 });
  await both('union+2 removed, cutoff .58', { ...R, absentFor: removeDeep });
  await both('union+2 removed, cutoff .66', { ...R, absentFor: removeDeep, cutoff: 0.66 });
  await both('exact only', { ...R, nearest: false });
}

console.log('\n── lexicon first, else knowledge base (contextualised terms, one weight 0.6 for both) ──');
await both('lexicon first, else KB (cutoff .58)', { ...S1, lexicon });
await both('lexicon first, else KB exact only', { ...S1, lexicon, nearest: false });
await both('lexicon first, else KB (cutoff .66)', { ...S1, lexicon, cutoff: 0.66 });
await both('lexicon first, else KB; KB own removed', { ...S1, lexicon, absentFor: removeOwn });
await both('lexicon first, else KB; KB union+2 removed', { ...S1, lexicon, absentFor: removeDeep });
await both('lexicon only (= baseline rule in my code)', { ...S1, lexicon, nearest: false, useFold: false, nameOnly: (p) => !lexicon(p).length });
