// Exploration: which knowledge-base topics sit next to each dev phrasing (name + aliases)?
import { E, dot, embedAll } from '../../lib/embed.mjs';
import { loadKB, loadSplit } from '../../lib/run.mjs';
const kb = loadKB();
const { topics } = loadSplit('dev');
const phrases = topics.flatMap((t) => t.phrasings);
await embedAll([...phrases, ...kb.flatMap((k) => [k.name, ...k.aliases])]);
for (const p of phrases) {
  const v = E(p);
  const scored = kb.map((k) => {
    let best = { s: -1, a: '' };
    for (const a of [k.name, ...k.aliases]) { const s = dot(v, E(a)); if (s > best.s) best = { s, a }; }
    return { name: k.name, domain: k.domain, ...best };
  }).sort((a, b) => b.s - a.s).slice(0, 7);
  console.log(`${p.padEnd(28)} ${scored.map((x) => `${x.name}${x.a !== x.name ? `(${x.a})` : ''} ${x.s.toFixed(2)}`).join(' | ')}`);
}
