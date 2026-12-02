// Which KB entries match the evaluated development topics? (name/alias affinity to each phrasing)
import { E, dot, embedAll } from '../../../lib/embed.mjs';
import { loadKB, loadSplit } from '../../../lib/run.mjs';
const kb = loadKB();
const { topics } = loadSplit('dev');
await embedAll([...topics.flatMap((t) => t.phrasings), ...kb.flatMap((e) => [e.name, ...e.aliases])]);
for (const t of topics) {
  const aff = kb.map((e, k) => ({ k, name: e.name, s: Math.max(...t.phrasings.flatMap((p) => [e.name, ...e.aliases].map((a) => dot(E(p), E(a))))) }));
  aff.sort((a, b) => b.s - a.s);
  const exact = kb.filter((e) => [e.name, ...e.aliases].some((a) => t.phrasings.some((p) => p.toLowerCase() === a.toLowerCase()))).map((e) => e.name);
  console.log(`${t.key.padEnd(18)} exact:[${exact.join(' | ')}]  n>=.7:${aff.filter((x) => x.s >= 0.7).length} n>=.6:${aff.filter((x) => x.s >= 0.6).length} n>=.5:${aff.filter((x) => x.s >= 0.5).length}`);
  console.log('    ' + aff.slice(0, 8).map((x) => `${x.name} ${x.s.toFixed(2)}`).join(', '));
}
