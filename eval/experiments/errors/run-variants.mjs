// Runs a list of scorer variants at the card and watch tiers and prints one compact row each.
import { fileURLToPath } from 'node:url';
import { LEXICON } from '../../../src/engine/lexicon.ts';
import { REFERENCE_CORPUS } from '../../../src/engine/reference-corpus.ts';
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { E, dot } from '../../lib/embed.mjs';
import { pct } from '../../lib/metrics.mjs';
import { evaluateTier, loadSplit } from '../../lib/run.mjs';
import { makeScorerWith } from './scorer.mjs';

const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
/** The shipping lexicon lookup, as an anchor source for scorer.mjs. */
export function lexicon(phrase, mode) {
  if (mode === 'collect') return LEXICON.flatMap((e) => [...e.names, ...e.terms]);
  const name = clean(phrase).toLowerCase();
  const exact = LEXICON.find((e) => e.names.some((n) => n.toLowerCase() === name));
  if (exact) return exact.terms;
  let best = { sim: -1, terms: [] };
  for (const entry of LEXICON) for (const n of entry.names) { const sim = dot(E(phrase), E(n)); if (sim > best.sim) best = { sim, terms: entry.terms }; }
  return best.sim >= 0.85 ? best.terms : [];
}
export const REF = [...REFERENCE_CORPUS];

export async function runVariants(variants, { tiers = ['card', 'watch'], perTopic = false } = {}) {
  if (process.argv.includes('--channel')) tiers = ['card+channel', 'watch+channel'];
  if (process.argv.includes('--watch')) tiers = ['watch'];
  const data = loadSplit('dev');
  console.log('variant'.padEnd(46) + 'tier   mAP    mF1    cvF1   orF1  | pAcc   shown  hidden | halfA/B cvF1 parts');
  const out = [];
  for (const [name, make] of variants) {
    for (const tier of tiers) {
      const r = await evaluateTier(make, tier, data);
      const s = r.scorer, p = r.personas;
      console.log(`${name.padEnd(46)}${tier.padEnd(6)} ${pct(s.mAP).padStart(6)} ${pct(s.macroF1).padStart(6)} ${pct(s.cvMacroF1).padStart(6)} ${pct(s.oracleMacroF1).padStart(6)} | ${pct(p.accuracy).padStart(5)} ${pct(p.wronglyShown).padStart(6)} ${pct(p.wronglyHidden).padStart(6)}`);
      if (perTopic) {
        const byTopic = new Map();
        for (const row of s.perTopic) { const c = byTopic.get(row.topic) ?? []; c.push(row); byTopic.set(row.topic, c); }
        console.log('   ' + [...byTopic].map(([k, rows]) => `${k.slice(0, 9)} ${rows.map((x) => (x.f1 * 100).toFixed(0)).join('/')}`).join('  '));
      }
      out.push({ name, tier, r });
    }
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const set = process.argv[2] ?? 'anchors';
  const sets = {
    anchors: [
      ['baseline (lib)', makeBaselineScorer],
      ['A0 lexicon anchors, ref bg (=baseline)', makeScorerWith({ anchors: lexicon, reference: REF })],
      ['A1 no extra anchors (name only)', makeScorerWith({ anchors: 'none', reference: REF })],
      ['A2 KB top-1 terms', makeScorerWith({ useExamples: false, reference: REF })],
      ['A3 KB top-1 examples', makeScorerWith({ useTerms: false, reference: REF })],
      ['A4 KB top-1 terms+examples', makeScorerWith({ reference: REF })],
      ['A5 KB top-1 terms+examples+aliases', makeScorerWith({ useAliases: true, reference: REF })],
      ['A6 KB top-2 terms+examples', makeScorerWith({ maxTopics: 2, reference: REF })],
      ['A7 KB top-3 (band .15) terms+examples', makeScorerWith({ maxTopics: 3, band: 0.15, reference: REF })],
    ],
    formula: [
      ['L0 lexicon (=baseline)', makeScorerWith({ anchors: lexicon, reference: REF })],
      ['L1 lexicon, contrast 0', makeScorerWith({ anchors: lexicon, reference: REF, contrastWeight: 0 })],
      ['L2 lexicon, combine max', makeScorerWith({ anchors: lexicon, reference: REF, combine: 'max' })],
      ['L3 lexicon, renorm', makeScorerWith({ anchors: lexicon, reference: REF, renorm: true })],
      ['L4 lexicon, KB background', makeScorerWith({ anchors: lexicon })],
      ['L5 lexicon, KB background, contrast 0', makeScorerWith({ anchors: lexicon, contrastWeight: 0 })],
      ['L6 lexicon, KB bg, contrast 0, renorm', makeScorerWith({ anchors: lexicon, contrastWeight: 0, renorm: true })],
      ['K0 KB t+e, ref bg (=A4)', makeScorerWith({ reference: REF })],
      ['K1 KB t+e, contrast 0', makeScorerWith({ reference: REF, contrastWeight: 0 })],
      ['K2 KB t+e, renorm', makeScorerWith({ reference: REF, renorm: true })],
      ['K3 KB t+e, renorm, contrast 0', makeScorerWith({ reference: REF, renorm: true, contrastWeight: 0 })],
      ['K4 KB t+e, KB bg', makeScorerWith({})],
      ['K5 KB t+e, KB bg, contrast 0', makeScorerWith({ contrastWeight: 0 })],
      ['K6 KB t+e, KB bg, contrast 0, renorm', makeScorerWith({ contrastWeight: 0, renorm: true })],
      ['K7 KB t+e, KB bg, c0, renorm, top2', makeScorerWith({ contrastWeight: 0, renorm: true, topK: 2 })],
      ['K8 KB t+e, KB bg, c0, renorm, top3', makeScorerWith({ contrastWeight: 0, renorm: true, topK: 3 })],
      ['K9 KB t+e, KB bg, c0, renorm, max', makeScorerWith({ contrastWeight: 0, renorm: true, combine: 'max' })],
      ['K10 KB t+e, KB bg, c0, renorm, top3 max', makeScorerWith({ contrastWeight: 0, renorm: true, combine: 'max', topK: 3 })],
      ['K11 KB t+e, KB bg, c0, renorm, top3 mean', makeScorerWith({ contrastWeight: 0, renorm: true, combine: 'mean', topK: 3 })],
    ],
    pos: [
      ['L0 lexicon (=baseline)', makeScorerWith({ anchors: lexicon, reference: REF })],
      ['P1 lexicon + posScale(median)', makeScorerWith({ anchors: lexicon, reference: REF, calibrateOnly: true, posScale: {} })],
      ['P2 lexicon + posScale(q25)', makeScorerWith({ anchors: lexicon, reference: REF, calibrateOnly: true, posScale: { q: 0.25 } })],
      ['P3 lexicon + posScale(sqrt)', makeScorerWith({ anchors: lexicon, reference: REF, calibrateOnly: true, posScale: { power: 0.5 } })],
      ['P4 name only + posScale', makeScorerWith({ anchors: 'none', reference: REF, calibrateOnly: true, posScale: {} })],
      ['P5 KB t+e, ref bg + posScale', makeScorerWith({ reference: REF, posScale: {} })],
      ['P6 KB t+e, KB bg + posScale', makeScorerWith({ posScale: {} })],
      ['P7 KB t+e, KB bg + posScale(q25)', makeScorerWith({ posScale: { q: 0.25 } })],
      ['P8 KB t+e, KB bg + posScale(sqrt)', makeScorerWith({ posScale: { power: 0.5 } })],
      ['P9 KB t+e, KB bg, c0 + posScale', makeScorerWith({ contrastWeight: 0, posScale: {} })],
      ['P10 KB terms, KB bg + posScale', makeScorerWith({ useExamples: false, posScale: {} })],
    ],
    canon: [
      ['L0 lexicon (=baseline)', makeScorerWith({ anchors: lexicon, reference: REF })],
      ['C1 name+aliases only, ref bg', makeScorerWith({ anchors: 'none', aliasesAsName: true, reference: REF })],
      ['C2 lexicon + aliases-as-name, ref bg', makeScorerWith({ anchors: lexicon, aliasesAsName: true, reference: REF })],
      ['C3 KB terms + aliases-as-name, ref bg', makeScorerWith({ useExamples: false, aliasesAsName: true, reference: REF })],
      ['C4 KB t+e + aliases-as-name, ref bg', makeScorerWith({ aliasesAsName: true, reference: REF })],
      ['C5 name+aliases only, KB bg', makeScorerWith({ anchors: 'none', aliasesAsName: true })],
      ['C6 lexicon + aliases-as-name, KB bg', makeScorerWith({ anchors: lexicon, aliasesAsName: true })],
      ['C7 KB terms + aliases-as-name, KB bg', makeScorerWith({ useExamples: false, aliasesAsName: true })],
      ['C8 KB t+e + aliases-as-name, KB bg', makeScorerWith({ aliasesAsName: true })],
      ['C9 C8 with KB bg x3', makeScorerWith({ aliasesAsName: true, bgPerTopic: 3 })],
      ['C10 C8 contrast 1.0', makeScorerWith({ aliasesAsName: true, contrastWeight: 1 })],
      ['C11 C8 hint 0.5', makeScorerWith({ aliasesAsName: true, hintWeight: 0.5 })],
      ['C12 C8 hint 0.75', makeScorerWith({ aliasesAsName: true, hintWeight: 0.75 })],
    ],
    raw: [
      ['R0 raw, name only, topic z (KB bg)', makeScorerWith({ anchors: 'none', space: 'raw', contrastWeight: 0, renorm: true })],
      ['R1 raw max(name, KB t+e), topic z', makeScorerWith({ space: 'raw', contrastWeight: 0, renorm: true, combine: 'max' })],
      ['R2 raw blend .6 KB t+e, topic z', makeScorerWith({ space: 'raw', contrastWeight: 0, renorm: true })],
      ['R3 raw mean .5 KB t+e, topic z', makeScorerWith({ space: 'raw', contrastWeight: 0, renorm: true, combine: 'mean', hintWeight: 0.5 })],
      ['R4 raw mean .5 KB terms, topic z', makeScorerWith({ space: 'raw', contrastWeight: 0, renorm: true, combine: 'mean', hintWeight: 0.5, useExamples: false })],
      ['R5 raw mean .5 top3 KB t+e, topic z', makeScorerWith({ space: 'raw', contrastWeight: 0, renorm: true, combine: 'mean', hintWeight: 0.5, topK: 3 })],
      ['R6 raw mean .5 lexicon, topic z', makeScorerWith({ anchors: lexicon, space: 'raw', contrastWeight: 0, renorm: true, combine: 'mean', hintWeight: 0.5 })],
      ['R7 raw mean .5 KB t+e, robust z', makeScorerWith({ space: 'raw', contrastWeight: 0, renorm: 'robust', combine: 'mean', hintWeight: 0.5 })],
    ],
    fallback: [
      ['H1 lexicon else KB terms', makeScorerWith({ anchors: lexicon, reference: REF, kbFallback: true, useExamples: false })],
      ['H2 lexicon else KB t+e', makeScorerWith({ anchors: lexicon, reference: REF, kbFallback: true })],
      ['H3 lexicon else KB examples', makeScorerWith({ anchors: lexicon, reference: REF, kbFallback: true, useTerms: false })],
      ['H4 lexicon else KB 6 terms', makeScorerWith({ anchors: lexicon, reference: REF, kbFallback: true, useExamples: false, maxTerms: 6 })],
      ['H5 lexicon + KB t+e always', makeScorerWith({ anchors: lexicon, reference: REF, kbAlso: true })],
      ['H6 lexicon else KB t+e, minSim .8', makeScorerWith({ anchors: lexicon, reference: REF, kbFallback: true, minSim: 0.8 })],
      ['H7 lexicon else KB t+e top3 band .15', makeScorerWith({ anchors: lexicon, reference: REF, kbFallback: true, maxTopics: 3, band: 0.15 })],
      ['H8 H2 with KB bg', makeScorerWith({ anchors: lexicon, kbFallback: true })],
      ['H9 H7 with KB bg', makeScorerWith({ anchors: lexicon, kbFallback: true, maxTopics: 3, band: 0.15 })],
    ],
    profile: [
      ['Z1 name + profile(KB t+e), ref bg', makeScorerWith({ reference: REF, profile: {} })],
      ['Z2 name + profile(KB a+t+e), ref bg', makeScorerWith({ reference: REF, useAliases: true, profile: {} })],
      ['Z3 name + profile(KB terms), ref bg', makeScorerWith({ reference: REF, useExamples: false, profile: {} })],
      ['Z4 name + profile(KB a+t), ref bg', makeScorerWith({ reference: REF, useAliases: true, useExamples: false, profile: {} })],
      ['Z5 Z2 with name in profile', makeScorerWith({ reference: REF, useAliases: true, profile: { withName: true } })],
      ['Z6 Z2 KB bg', makeScorerWith({ useAliases: true, profile: {} })],
      ['Z7 Z2 hint .5', makeScorerWith({ reference: REF, useAliases: true, profile: {}, hintWeight: 0.5 })],
      ['Z8 Z2 hint .8', makeScorerWith({ reference: REF, useAliases: true, profile: {}, hintWeight: 0.8 })],
      ['Z9 lexicon profile', makeScorerWith({ anchors: lexicon, reference: REF, profile: {} })],
      ['Z10 Z2 top-3 band .15', makeScorerWith({ reference: REF, useAliases: true, profile: {}, maxTopics: 3, band: 0.15 })],
    ],
    channel: [
      ['L0 lexicon (=baseline)', makeScorerWith({ anchors: lexicon, reference: REF })],
      ['T1 baseline + channel name as own text', makeScorerWith({ anchors: lexicon, reference: REF, channelText: true })],
      ['T2 H1 + channel name as own text', makeScorerWith({ anchors: lexicon, reference: REF, kbFallback: true, useExamples: false, channelText: true })],
      ['T3 baseline + channel prior .5', makeScorerWith({ anchors: lexicon, reference: REF, channelPrior: {} })],
      ['T4 baseline + channel prior .3', makeScorerWith({ anchors: lexicon, reference: REF, channelPrior: { weight: 0.3 } })],
      ['T5 baseline + channel prior .7', makeScorerWith({ anchors: lexicon, reference: REF, channelPrior: { weight: 0.7 } })],
      ['T6 H1 + channel prior .5', makeScorerWith({ anchors: lexicon, reference: REF, kbFallback: true, useExamples: false, channelPrior: {} })],
    ],
    meta: [
      ['H1 (max of title, meta)', makeScorerWith({ anchors: lexicon, reference: REF, kbFallback: true, useExamples: false })],
      ['M1 H1 meta bounded +1', makeScorerWith({ anchors: lexicon, reference: REF, kbFallback: true, useExamples: false, meta: 'bounded', metaDelta: 1 })],
      ['M2 H1 meta bounded +2', makeScorerWith({ anchors: lexicon, reference: REF, kbFallback: true, useExamples: false, meta: 'bounded', metaDelta: 2 })],
      ['M3 H1 meta bounded +3', makeScorerWith({ anchors: lexicon, reference: REF, kbFallback: true, useExamples: false, meta: 'bounded', metaDelta: 3 })],
      ['M4 H1 max(title, mean)', makeScorerWith({ anchors: lexicon, reference: REF, kbFallback: true, useExamples: false, meta: 'mean' })],
      ['M5 H1 plain average', makeScorerWith({ anchors: lexicon, reference: REF, kbFallback: true, useExamples: false, meta: 'avg' })],
      ['M6 baseline plain average', makeScorerWith({ anchors: lexicon, reference: REF, meta: 'avg' })],
      ['M7 baseline max(title, mean)', makeScorerWith({ anchors: lexicon, reference: REF, meta: 'mean' })],
    ],
    h1: [
      ['H1 lexicon else KB terms', makeScorerWith({ anchors: lexicon, reference: REF, kbFallback: true, useExamples: false })],
      ['H1 top-2 mean of terms', makeScorerWith({ anchors: lexicon, reference: REF, kbFallback: true, useExamples: false, topK: 2 })],
      ['H1 top-3 mean of terms', makeScorerWith({ anchors: lexicon, reference: REF, kbFallback: true, useExamples: false, topK: 3 })],
      ['H1 minSim .6', makeScorerWith({ anchors: lexicon, reference: REF, kbFallback: true, useExamples: false, minSim: 0.6 })],
      ['H1 minSim .8', makeScorerWith({ anchors: lexicon, reference: REF, kbFallback: true, useExamples: false, minSim: 0.8 })],
      ['H1 hint .5', makeScorerWith({ anchors: lexicon, reference: REF, kbFallback: true, useExamples: false, hintWeight: 0.5 })],
      ['H1 hint .7', makeScorerWith({ anchors: lexicon, reference: REF, kbFallback: true, useExamples: false, hintWeight: 0.7 })],
      ['baseline top-2 mean of terms', makeScorerWith({ anchors: lexicon, reference: REF, topK: 2 })],
    ],
  };
  await runVariants(sets[set], { perTopic: process.argv.includes('--per-topic') });
}
