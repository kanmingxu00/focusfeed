// How concentrated is the gain? Per-topic AP deltas and leave-one-topic-out mAP / all-split cvMacroF1 deltas.
import { LEXICON } from '../../../../src/engine/lexicon.ts';
import { makeBaselineScorer } from '../../../lib/baseline.mjs';
import { E, dot, embedAll } from '../../../lib/embed.mjs';
import { allSplitCv, dev, makeScorerV, mean, measure, perTopicAP } from './vlib.mjs';

const data = dev();
await embedAll([...LEXICON.flatMap((e) => [...e.names, ...e.terms]), ...data.topics.flatMap((t) => t.phrasings)]);
const lexicon = (phrase) => {
  const name = phrase.replace(/\s+/g, ' ').trim().toLowerCase();
  const exact = LEXICON.find((e) => e.names.some((n) => n.toLowerCase() === name));
  if (exact) return exact.terms;
  let best = { sim: -1, terms: [] };
  for (const entry of LEXICON) for (const n of entry.names) { const sim = dot(E(phrase), E(n)); if (sim > best.sim) best = { sim, terms: entry.terms }; }
  return best.sim >= 0.85 ? best.terms : [];
};
const V = { base: makeBaselineScorer, name: makeScorerV({ nameOnly: () => true }), A: makeScorerV(), B: makeScorerV({ terms: 16, termWeight: 0.6, lexicon, nearest: false }) };
for (const tier of ['card', 'watch']) {
  const R = {}; for (const [k, mk] of Object.entries(V)) R[k] = await measure(k, mk, tier, { quiet: true, splits: false });
  const T = Object.fromEntries(Object.entries(R).map(([k, r]) => [k, perTopicAP(r)]));
  const keys = [...T.base.keys()];
  console.log(`\n${tier}: per-topic AP (mean of 3 phrasings)   A = their recommendation, B = lexicon else KB exact`);
  console.log('   topic               base   name      A      B |  A−name  A−base  B−base');
  for (const k of keys) { const g = (v) => 100 * T[v].get(k).ap; console.log(`   ${k.padEnd(18)} ${['base', 'name', 'A', 'B'].map((v) => g(v).toFixed(1).padStart(6)).join(' ')} | ${[g('A') - g('name'), g('A') - g('base'), g('B') - g('base')].map((x) => x.toFixed(1).padStart(7)).join(' ')}`); }
  for (const [x, y] of [['A', 'name'], ['A', 'base'], ['B', 'base']]) {
    const d = keys.map((k) => 100 * (T[x].get(k).ap - T[y].get(k).ap));
    const loo = keys.map((_, i) => mean(d.filter((__, j) => j !== i)));
    console.log(`   ${x}−${y}: mAP ${mean(d).toFixed(1)}; topics up/down by >1 point: ${d.filter((v) => v > 1).length}/${d.filter((v) => v < -1).length}; leave-one-topic-out range ${Math.min(...loo).toFixed(1)} … ${Math.max(...loo).toFixed(1)} (lowest when "${keys[loo.indexOf(Math.min(...loo))]}" is left out)`);
  }
  // all-split cv without mukbang
  const noMuk = { ...data, topics: data.topics.filter((t) => t.key !== 'mukbang') };
  const cvOf = (k, d) => { const xs = allSplitCvSafe(R[k].result.score, d); return 100 * mean(xs); };
  console.log(`   all-split cvMacroF1, 12 topics:  base ${cvOf('base', data).toFixed(1)}  name ${cvOf('name', data).toFixed(1)}  A ${cvOf('A', data).toFixed(1)}  B ${cvOf('B', data).toFixed(1)}`);
  // 11 topics is odd: drop each remaining topic in turn to get balanced 5/5 splits, average
  const eleven = noMuk.topics;
  const avg11 = (k) => mean(eleven.map((_, i) => cvOf(k, { ...data, topics: eleven.filter((__, j) => j !== i) })));
  console.log(`   all-split cvMacroF1 without mukbang (10-topic subsets averaged):  base ${avg11('base').toFixed(1)}  name ${avg11('name').toFixed(1)}  A ${avg11('A').toFixed(1)}  B ${avg11('B').toFixed(1)}`);
}
function allSplitCvSafe(score, d) { return allSplitCv(score, d); }
