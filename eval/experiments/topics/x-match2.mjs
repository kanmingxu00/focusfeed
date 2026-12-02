// Exploration: content agreement between a typed phrase and candidate entries.
import { loadTopics } from '../../lib/data.mjs';
import { E, dot, embedAll, centroid, mean } from '../../lib/embed.mjs';
import { loadKB } from '../../lib/run.mjs';
const kb = loadKB();
const topics = loadTopics('dev');
const phrases = topics.flatMap((t) => t.phrasings);
await embedAll([...phrases, ...kb.flatMap((e) => [e.name, ...e.aliases, ...e.terms, ...e.examples])]);
const cT = kb.map((e) => centroid(e.terms.map(E)));
const cX = kb.map((e) => centroid(e.examples.map(E)));
const cN = kb.map((e) => centroid([e.name, ...e.aliases].map(E)));
// background stats of content agreement: for a phrase, distribution of dot(v, cT[j]) over all entries
for (const t of topics) for (const p of t.phrasings) {
  const v = E(p);
  const allT = kb.map((_, j) => dot(v, cT[j]));
  const mu = mean(allT), sd = Math.sqrt(mean(allT.map((x) => (x - mu) ** 2)));
  const rows = kb.map((e, j) => {
    let best = dot(v, E(e.name));
    for (const a of e.aliases) best = Math.max(best, dot(v, E(a)));
    return { name: e.name, sim: best, t: dot(v, cT[j]), x: dot(v, cX[j]), n: dot(v, cN[j]), zt: (dot(v, cT[j]) - mu) / sd };
  }).sort((a, b) => b.sim - a.sim).slice(0, 5);
  console.log(`${p.padEnd(26)} ${rows.map((r) => `${r.name.slice(0, 18)} s${r.sim.toFixed(2)} n${r.n.toFixed(2)} t${r.t.toFixed(2)} x${r.x.toFixed(2)} z${r.zt.toFixed(1)}`).join(' | ')}`);
}
