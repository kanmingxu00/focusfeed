// Step 4 (KB dependence): every development topic has an exact entry in kb/kb.json. What happens when the user's
// topic is NOT in the knowledge base? Remove KB entries whose name or any alias has cosine ≥ rho to any phrasing of
// the selected topics, then re-measure. "mixed" removes them for only half of the topics (some covered, some not),
// which is the real product situation and the hardest for a single threshold.
import { makeBaselineScorer } from '../../../lib/baseline.mjs';
import { E, dot, embedAll } from '../../../lib/embed.mjs';
import { argsFor, data, KB, makeCsls, memo, tasksOf, summarize, personaEval, line, f1, meanOf } from './vlib.mjs';

await embedAll([...data.topics.flatMap((t) => t.phrasings), ...KB.flatMap((e) => [e.name, ...e.aliases])]);
const aff = new Map(data.topics.map((t) => [t.key, KB.map((e) => Math.max(...t.phrasings.flatMap((p) => [e.name, ...e.aliases].map((a) => dot(E(p), E(a))))))]));
const without = (keys, rho) => KB.filter((_, k) => !keys.some((key) => aff.get(key)[k] >= rho));
const allKeys = data.topics.map((t) => t.key);
const halfA = allKeys.filter((_, i) => i % 2 === 0), halfB = allKeys.filter((_, i) => i % 2 === 1);
const personaA = ['system-design', 'programming', 'tech-news', 'piano-performance', 'guitar', 'learn-chinese'];
const personaB = allKeys.filter((k) => !personaA.includes(k));

for (const tier of ['card', 'watch']) {
  console.log(`\n================ ${tier} ================`);
  const base = memo(await makeBaselineScorer(argsFor(tier)));
  const sb = summarize(tasksOf(base));
  console.log(line('baseline (no KB)', sb, null, personaEval(base, sb.tau)));
  const full = memo(await makeCsls()(argsFor(tier)));
  const sf = summarize(tasksOf(full));
  console.log(line(`CSLS full KB (${KB.length})`, sf, sb, personaEval(full, sf.tau)));
  const configs = [
    ['all topics removed rho=0.95 (exact)', allKeys, 0.95], ['all topics removed rho=0.7', allKeys, 0.7], ['all topics removed rho=0.6', allKeys, 0.6], ['all topics removed rho=0.5', allKeys, 0.5],
    ['MIXED even-index topics removed rho=0.7', halfA, 0.7], ['MIXED odd-index topics removed rho=0.7', halfB, 0.7],
    ['MIXED persona-half-A topics removed rho=0.7', personaA, 0.7], ['MIXED persona-half-B topics removed rho=0.7', personaB, 0.7],
    ['MIXED even removed rho=0.6', halfA, 0.6], ['MIXED odd removed rho=0.6', halfB, 0.6],
    ['MIXED even removed rho=0.95', halfA, 0.95], ['MIXED odd removed rho=0.95', halfB, 0.95],
  ];
  for (const [name, keys, rho] of configs) {
    const kb = without(keys, rho);
    const sc = memo(await makeCsls()(argsFor(tier, kb)));
    const s = summarize(tasksOf(sc));
    // what a shipped threshold would do: apply the FULL-KB threshold unchanged
    const tasks = tasksOf(sc);
    const { prf } = await import('../../../lib/metrics.mjs');
    const atShipped = meanOf(allKeys.map((k) => meanOf(tasks.filter((t) => t.topic === k).map((t) => prf(t.scores, t.labels, sf.tau).f1))));
    const removedF1 = meanOf(keys.map((k) => meanOf(tasks.filter((t) => t.topic === k).map((t) => prf(t.scores, t.labels, sf.tau).f1))));
    const rest = allKeys.filter((k) => !keys.includes(k));
    const keptF1 = rest.length ? meanOf(rest.map((k) => meanOf(tasks.filter((t) => t.topic === k).map((t) => prf(t.scores, t.labels, sf.tau).f1)))) : NaN;
    console.log(line(`${name} [kb ${kb.length}]`, s, sb, personaEval(sc, s.tau)) + `\n      at the full-KB threshold ${sf.tau.toFixed(2)}: macroF1 ${f1(atShipped)} (removed topics ${f1(removedF1)}, covered topics ${f1(keptF1)}); retuned tau ${s.tau.toFixed(2)}`);
  }
  // reference for "at shipped threshold" columns
  const { prf } = await import('../../../lib/metrics.mjs');
  const tb = tasksOf(base), tf = tasksOf(full);
  const per = (tasks, tau, keys) => meanOf(keys.map((k) => meanOf(tasks.filter((t) => t.topic === k).map((t) => prf(t.scores, t.labels, tau).f1))));
  for (const [n, keys] of [['even', halfA], ['odd', halfB], ['personaA', personaA], ['personaB', personaB]]) console.log(`   reference F1 on ${n} topics at own global tau: baseline ${f1(per(tb, sb.tau, keys))}  CSLS full ${f1(per(tf, sf.tau, keys))}`);
}
