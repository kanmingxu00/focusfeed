// Exploration: top entries per dev phrasing under the centroid signals.
import { loadTopics } from '../../lib/data.mjs';
import { E, dot, embedAll, centroid } from '../../lib/embed.mjs';
import { loadKB } from '../../lib/run.mjs';
const kb = loadKB();
const topics = loadTopics('dev');
await embedAll([...topics.flatMap((t) => t.phrasings), ...kb.flatMap((e) => [e.name, ...e.aliases, ...e.terms, ...e.examples])]);
const full = kb.map((e) => centroid([e.name, ...e.aliases, ...e.terms, ...e.examples].map(E)));
const lab = kb.map((e) => centroid([e.name, ...e.aliases].map(E)));
const lt = kb.map((e) => centroid([e.name, ...e.aliases, ...e.terms].map(E)));
for (const [nm, C] of [['whole-entry centroid', full], ['label centroid', lab], ['labels+terms centroid', lt]]) {
  console.log(`\n== ${nm}`);
  for (const t of topics) for (const p of t.phrasings) {
    const v = E(p);
    const rows = kb.map((e, j) => ({ name: e.name, sim: dot(v, C[j]) })).sort((a, b) => b.sim - a.sim).slice(0, 5);
    console.log(`${p.padEnd(28)} ${rows.map((r) => `${r.name} ${r.sim.toFixed(2)}`).join(' | ')}`);
  }
}
