// Stress tests: constants perturbed, knowledge-base entries removed (three protocols of increasing severity),
// known and bare-name topics mixed under one threshold, and simplified variants.
//   node eval/experiments/topics/verify/v2-stress.mjs [section ...]      sections: params unknown mixed simple
import { makeBaselineScorer } from '../../../lib/baseline.mjs';
import { HEADER, dev, makeScorerV, mean, measure, printRow, resolvePhrase } from './vlib.mjs';

const want = (s) => process.argv.length <= 2 || process.argv.includes(s);
const data = dev();
const topicOf = new Map(data.topics.flatMap((t) => t.phrasings.map((p) => [p, t])));
const parity = (k) => new Set(data.topics.filter((_, i) => i % 2 === k).flatMap((t) => t.phrasings));

async function both(name, cfg) { const out = []; for (const tier of ['card', 'watch']) out.push(await measure(name, typeof cfg === 'function' ? cfg : makeScorerV(cfg), tier)); return out; }
async function averaged(name, cfgs) {
  for (const tier of ['card', 'watch']) {
    const rs = []; for (const c of cfgs) rs.push(await measure('', makeScorerV(c), tier, { quiet: true }));
    const avg = (f) => mean(rs.map(f));
    printRow({ name, tier, mAP: avg((r) => r.mAP), macroF1: avg((r) => r.macroF1), cv: avg((r) => r.cv), cvAllMean: avg((r) => r.cvAllMean), tau: avg((r) => r.tau), acc: avg((r) => r.acc), shown: avg((r) => r.shown), hidden: avg((r) => r.hidden),
      halves: { A: { acc: avg((r) => r.halves.A.acc) }, B: { acc: avg((r) => r.halves.B.acc) } }, perIdx: [0, 1, 2].map((i) => ({ mAP: avg((r) => r.perIdx[i].mAP), cv: avg((r) => r.perIdx[i].cv), acc: avg((r) => r.perIdx[i].acc) })) });
  }
}

// ── unknown-topic protocols ──
/** theirs: only the entry this phrase resolved to is removed. */
const removeOwn = (phrase, index, match) => (match ? new Set([match.entry.id]) : null);
/** union: every entry that ANY phrasing of the same topic resolves to is removed (the topic is really not in the KB). */
const removeUnion = (phrase, index) => new Set(topicOf.get(phrase).phrasings.map((p) => resolvePhrase(p, index, { cutoff: 0 })?.entry.id).filter((x) => x !== undefined));
/** deep: union, then the 2 next-best entries of this phrase as well (its closest relatives are missing too). */
const removeDeep = (phrase, index) => { const s = removeUnion(phrase, index); for (let k = 0; k < 2; k++) { const m = resolvePhrase(phrase, index, { cutoff: 0, absent: s }); if (m) s.add(m.entry.id); } return s; };

console.log(HEADER);
await both('baseline (42-entry lexicon)', makeBaselineScorer);
await both('name only', { nameOnly: () => true });
await both('RECOMMENDED', {});

if (want('params')) {
  console.log('\n── one constant at a time (recommended: cutoff .58, terms 12, w .7, mix .5, contrast .5) ──');
  for (const cutoff of [0.3, 0.44, 0.72, 0.87]) await both(`cutoff ${cutoff}`, { cutoff });
  await both('exact only (no nearest step)', { nearest: false });
  await both('no plural fold', { useFold: false });
  for (const terms of [3, 6, 9, 16]) await both(`terms ${terms}`, { terms });
  for (const termWeight of [0.35, 0.5, 0.6, 0.85, 1]) await both(`termWeight ${termWeight}`, { termWeight });
  for (const mix of [0, 0.25, 0.75, 1]) await both(`signature mix ${mix} (1 = labels only)`, { mix });
  for (const contrastWeight of [0.25, 0.75]) await both(`contrastWeight ${contrastWeight}`, { contrastWeight });
  await both('plain terms (w .7)', { form: 'plain' });
  await both('plain terms, w .6 (KB in baseline rule)', { form: 'plain', termWeight: 0.6 });
}

if (want('unknown')) {
  console.log('\n── knowledge-base entries removed for every topic ──');
  await both('own entry removed (their protocol)', { absentFor: removeOwn });
  await both('topic-union removed', { absentFor: removeUnion });
  await both('topic-union + 2 nearest removed', { absentFor: removeDeep });
  for (const cutoff of [0.44, 0.66, 0.72]) {
    await both(`own removed, cutoff ${cutoff}`, { absentFor: removeOwn, cutoff });
    await both(`union removed, cutoff ${cutoff}`, { absentFor: removeUnion, cutoff });
    await both(`union+2 removed, cutoff ${cutoff}`, { absentFor: removeDeep, cutoff });
  }
  await both('union removed, plain terms w .6', { absentFor: removeUnion, form: 'plain', termWeight: 0.6 });
  // what do phrases resolve to under each protocol?
  const { kbIndex } = await import('./vlib.mjs');
  const { loadKB } = await import('../../../lib/run.mjs');
  const index = await kbIndex(loadKB());
  console.log('\n  phrase → union-removed match | union+2-removed match');
  for (const [p] of topicOf) {
    const a = resolvePhrase(p, index, { cutoff: 0, absent: removeUnion(p, index) }), b = resolvePhrase(p, index, { cutoff: 0, absent: removeDeep(p, index) });
    console.log(`    ${p.padEnd(28)} → ${`${a.entry.name} ${a.sim.toFixed(2)}`.padEnd(34)} | ${b.entry.name} ${b.sim.toFixed(2)}`);
  }
}

if (want('mixed')) {
  console.log('\n── one threshold for a mix of topics with terms and bare-name topics (half of the topics forced to name only; both halves averaged) ──');
  await averaged('half of topics name-only, rest recommended', [{ nameOnly: (p) => parity(0).has(p) }, { nameOnly: (p) => parity(1).has(p) }]);
  await averaged('half own-removed (their half-unknown)', [{ absentFor: (p, i, m) => (parity(0).has(p) ? removeOwn(p, i, m) : null) }, { absentFor: (p, i, m) => (parity(1).has(p) ? removeOwn(p, i, m) : null) }]);
  await averaged('half union+2 removed', [{ absentFor: (p, i) => (parity(0).has(p) ? removeDeep(p, i) : null) }, { absentFor: (p, i) => (parity(1).has(p) ? removeDeep(p, i) : null) }]);
  await averaged('half name-only, rest plain terms w .6', [{ nameOnly: (p) => parity(0).has(p), form: 'plain', termWeight: 0.6 }, { nameOnly: (p) => parity(1).has(p), form: 'plain', termWeight: 0.6 }]);
}

if (want('simple')) {
  console.log('\n── simplified candidates ──');
  await both('S1 all terms, w .6 (baseline weight), rest same', { terms: 16, termWeight: 0.6 });
  await both('S2 S1 + labels-only signature (mix 1, cutoff .58)', { terms: 16, termWeight: 0.6, mix: 1 });
  await both('S3 S1 + no plural fold', { terms: 16, termWeight: 0.6, useFold: false });
  await both('S4 S1 + exact only', { terms: 16, termWeight: 0.6, nearest: false });
  await both('S5 S1 + entry-centroid signature (mix 0)', { terms: 16, termWeight: 0.6, mix: 0 });
  await both('S1, own entry removed', { terms: 16, termWeight: 0.6, absentFor: removeOwn });
  await both('S1, union+2 removed', { terms: 16, termWeight: 0.6, absentFor: removeDeep });
  await both('S2, own entry removed', { terms: 16, termWeight: 0.6, mix: 1, absentFor: removeOwn });
  await both('S2, union+2 removed', { terms: 16, termWeight: 0.6, mix: 1, absentFor: removeDeep });
}
