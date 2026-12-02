// Experiment 14: for phrases without an exact entry, retrieve individual TERMS near the phrase (from the 10 nearest
// entries) instead of adopting one entry wholesale. Hypothesis: a phrase then inherits only what it is itself close
// to, so sibling-specific terms (Jyutping for "learn Mandarin") stay out.
import { E, dot, embedAll } from '../../lib/embed.mjs';
import { loadKB } from '../../lib/run.mjs';
import { averageRows, buildAnchors, phrasesOfTopics, printRows, runVariant } from './lab.mjs';
import { kbBenchRow } from './kbbench.mjs';

await embedAll(loadKB().flatMap((e) => [...e.terms, ...e.examples]));
const A = { nTerms: 12, template: 'ctx' };
const retrieve = ({ n, minSim, pool = 'terms' }) => (phrase, matches) => {
  if (matches[0]?.exact) return buildAnchors(phrase, matches.slice(0, 1), A);
  const v = E(phrase);
  const cands = matches.flatMap((m) => (pool === 'terms' ? m.entry.terms : pool === 'examples' ? m.entry.examples : [...m.entry.terms, ...m.entry.examples]).map((t) => ({ t, s: dot(v, E(t)), entry: m.entry.name })));
  const seen = new Set();
  const top = cands.sort((a, b) => b.s - a.s).filter((c) => c.s >= minSim && !seen.has(c.t.toLowerCase()) && seen.add(c.t.toLowerCase())).slice(0, n);
  return [{ text: phrase, kind: 'name', source: 'typed' }, ...top.map((c) => ({ text: `${phrase}: ${c.t}`, raw: c.t, kind: 'term', source: c.entry }))];
};
const POOL = { signal: 'cc', cutoff: 0, topK: 10, delta: 9, plural: true, expandExact: true };
const variants = [
  ['entry-level: cc>=0.66 top-1 (reference)', { match: { signal: 'cc', cutoff: 0.66, topK: 1, plural: true }, anchors: A }],
  ['term retrieval: 12 nearest terms, any sim', { match: POOL, customAnchors: retrieve({ n: 12, minSim: -1 }) }],
  ['term retrieval: 12 nearest terms >=0.45', { match: POOL, customAnchors: retrieve({ n: 12, minSim: 0.45 }) }],
  ['term retrieval: 12 nearest terms >=0.55', { match: POOL, customAnchors: retrieve({ n: 12, minSim: 0.55 }) }],
  ['term retrieval: 24 nearest terms >=0.45', { match: POOL, customAnchors: retrieve({ n: 24, minSim: 0.45 }) }],
  ['title retrieval: 12 nearest examples >=0.45', { match: POOL, customAnchors: retrieve({ n: 12, minSim: 0.45, pool: 'examples' }) }],
];
if (!process.argv.includes('--kb-only')) {
  let first = true;
  for (const [name, cfg] of variants) {
    const known = await runVariant(name, cfg);
    const half = averageRows(`  half unknown`, [await runVariant('', { ...cfg, unknown: phrasesOfTopics(0) }), await runVariant('', { ...cfg, unknown: phrasesOfTopics(1) })]);
    const all = await runVariant(`  all unknown`, { ...cfg, unknown: 'all' });
    printRows([...known, ...half, ...all], { header: first }); first = false;
  }
}
console.log('\nknowledge-base benchmark');
await kbBenchRow('name only', { match: null }, ['known', 'unknown']);
for (const [name, cfg] of variants) await kbBenchRow(name, cfg, ['known', 'unknown']);
