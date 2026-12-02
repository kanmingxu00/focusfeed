import { LEXICON } from '../../../../src/engine/lexicon.ts';
import { loadTopics } from '../../../lib/data.mjs';
import { E, dot, embedAll } from '../../../lib/embed.mjs';
import { loadKB } from '../../../lib/run.mjs';
const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
const norm = (s) => clean(s).toLowerCase().replace(/[’']/g, "'").replace(/&/g, 'and');
const fold = (s) => norm(s).split(' ').map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)).join(' ');
const kb = loadKB();
const phrases = loadTopics('dev').flatMap((t) => t.phrasings);
await embedAll([...phrases, ...LEXICON.flatMap((e) => e.names)]);
for (const p of phrases) {
  const lexExact = LEXICON.find((e) => e.names.some((n) => norm(n) === norm(p)));
  const lexFold = LEXICON.find((e) => e.names.some((n) => fold(n) === fold(p)));
  let best = { sim: -1 };
  for (const e of LEXICON) for (const n of e.names) { const s = dot(E(p), E(n)); if (s > best.sim) best = { sim: s, n }; }
  const kbExact = kb.find((e) => [e.name, ...e.aliases].some((l) => norm(l) === norm(p)));
  const kbFold = kb.find((e) => [e.name, ...e.aliases].some((l) => fold(l) === fold(p)));
  console.log(p.padEnd(28), 'lex:', lexExact ? 'exact' : lexFold ? 'fold' : `${best.sim.toFixed(2)} ${best.n}`.padEnd(30), '| kb:', kbExact ? `exact(${kbExact.name}, ${kbExact.terms.length}t)` : kbFold ? `fold(${kbFold.name})` : '-');
}
