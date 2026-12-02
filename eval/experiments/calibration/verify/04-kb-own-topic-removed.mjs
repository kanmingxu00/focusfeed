// Fairer KB test: when scoring topic X, only X's own KB entries (affinity ≥ rho to any phrasing of X) are missing;
// every other topic (including the true topics of X's hard negatives) stays in the KB. This simulates a user topic
// the KB does not cover, in a feed whose other videos are covered. "MIXED" does this for half of the topics only.
import { makeBaselineScorer } from '../../../lib/baseline.mjs';
import { E, dot, embedAll } from '../../../lib/embed.mjs';
import { prf } from '../../../lib/metrics.mjs';
import { argsFor, data, KB, makeCsls, memo, tasksOf, summarize, personaEval, line, f1, meanOf } from './vlib.mjs';

await embedAll([...data.topics.flatMap((t) => t.phrasings), ...KB.flatMap((e) => [e.name, ...e.aliases])]);
const topicOf = new Map(data.topics.flatMap((t) => t.phrasings.map((p) => [p, t])));
const affCache = new Map();
const aff = (topic) => { if (!affCache.has(topic.key)) affCache.set(topic.key, new Map(KB.map((e) => [e, Math.max(...topic.phrasings.flatMap((p) => [e.name, ...e.aliases].map((a) => dot(E(p), E(a)))))]))); return affCache.get(topic.key); };
const allKeys = data.topics.map((t) => t.key);
const even = allKeys.filter((_, i) => i % 2 === 0), odd = allKeys.filter((_, i) => i % 2 === 1);
const kbForFactory = (keys, rho) => (phrase, usable) => { const t = topicOf.get(phrase); if (!keys.includes(t.key)) return usable; const a = aff(t); return usable.filter((e) => a.get(e) < rho); };

for (const tier of ['card', 'watch']) {
  console.log(`\n================ ${tier} ================`);
  const base = memo(await makeBaselineScorer(argsFor(tier)));
  const sb = summarize(tasksOf(base));
  console.log(line('baseline', sb, null, personaEval(base, sb.tau)));
  const full = memo(await makeCsls()(argsFor(tier)));
  const sf = summarize(tasksOf(full));
  console.log(line('CSLS full KB', sf, sb, personaEval(full, sf.tau)));
  for (const [name, keys, rho] of [
    ['own entries removed, all topics, rho .95', allKeys, 0.95], ['own entries removed, all topics, rho .7', allKeys, 0.7], ['own entries removed, all topics, rho .6', allKeys, 0.6],
    ['MIXED even topics uncovered, rho .95', even, 0.95], ['MIXED odd topics uncovered, rho .95', odd, 0.95],
    ['MIXED even topics uncovered, rho .7', even, 0.7], ['MIXED odd topics uncovered, rho .7', odd, 0.7],
    ['MIXED even topics uncovered, rho .6', even, 0.6], ['MIXED odd topics uncovered, rho .6', odd, 0.6],
  ]) {
    const sc = memo(await makeCsls({ kbFor: kbForFactory(keys, rho) })(argsFor(tier)));
    const tasks = tasksOf(sc); const s = summarize(tasks);
    const per = (ks) => (ks.length ? meanOf(ks.map((k) => meanOf(tasks.filter((t) => t.topic === k).map((t) => prf(t.scores, t.labels, sf.tau).f1)))) : NaN);
    const pr = (ks) => { const ts = tasks.filter((t) => ks.includes(t.topic)).map((t) => prf(t.scores, t.labels, sf.tau)); return ts.length ? `P ${f1(meanOf(ts.map((x) => x.precision)))} R ${f1(meanOf(ts.map((x) => x.recall)))}` : ''; };
    const rest = allKeys.filter((k) => !keys.includes(k));
    console.log(line(name, s, sb, personaEval(sc, s.tau)) + `\n      at the shipped (full-KB) threshold ${sf.tau.toFixed(2)}: all ${f1(per(allKeys))} | uncovered ${f1(per(keys))} ${pr(keys)} | covered ${f1(per(rest))} ${pr(rest)}`);
  }
  const tf = tasksOf(full);
  for (const [n, ks] of [['even', even], ['odd', odd]]) { const ts = tf.filter((t) => ks.includes(t.topic)).map((t) => prf(t.scores, t.labels, sf.tau)); console.log(`   reference, full KB, ${n} topics at ${sf.tau.toFixed(2)}: F1 ${f1(meanOf(ks.map((k) => meanOf(tf.filter((t) => t.topic === k).map((t) => prf(t.scores, t.labels, sf.tau).f1)))))} P ${f1(meanOf(ts.map((x) => x.precision)))} R ${f1(meanOf(ts.map((x) => x.recall)))}`); }
  // how much do ceiling and crowd move when a topic's own entries are missing?
  if (tier === 'card') {
    const un = memo(await makeCsls({ kbFor: kbForFactory(allKeys, 0.7) })(argsFor(tier)));
    console.log('   ceiling of the name anchor: full KB → own entries (rho .7) removed, first phrasing');
    for (const t of data.topics) { const p = t.phrasings[0]; console.log(`     ${p.padEnd(28)} ${full.models.get(p).anchors[0].ceiling.toFixed(3)} → ${un.models.get(p).anchors[0].ceiling.toFixed(3)}`); }
  }
}
