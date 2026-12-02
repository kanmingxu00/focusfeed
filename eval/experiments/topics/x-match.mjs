// Exploration: what does each typed phrase match in the knowledge base?
import { loadTopics } from '../../lib/data.mjs';
import { E, dot, embedAll } from '../../lib/embed.mjs';
import { loadKB } from '../../lib/run.mjs';
const kb = loadKB();
const topics = loadTopics('dev');
const phrases = topics.flatMap((t) => t.phrasings);
await embedAll([...phrases, ...kb.flatMap((e) => [e.name, ...e.aliases])]);
for (const t of topics) for (const p of t.phrasings) {
  const v = E(p);
  const rows = kb.map((e) => {
    let best = { sim: dot(v, E(e.name)), via: e.name };
    for (const a of e.aliases) { const s = dot(v, E(a)); if (s > best.sim) best = { sim: s, via: a }; }
    return { name: e.name, ...best };
  }).sort((a, b) => b.sim - a.sim).slice(0, 6);
  console.log(`${p.padEnd(28)} ${rows.map((r) => `${r.name}${r.via !== r.name ? `(${r.via})` : ''} ${r.sim.toFixed(2)}`).join(' | ')}`);
}
