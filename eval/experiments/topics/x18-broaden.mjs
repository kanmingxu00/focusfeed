// Experiment 18: broad phrases ("personal finance", "cooking") cover several knowledge-base entries, because entries are
// finer-grained than what users type. Add to the matched entry's own terms the terms of neighbouring entries that are
// themselves close to the typed phrase (a term-level gate, so a narrow phrase inherits little).
import { E, dot, embedAll } from '../../lib/embed.mjs';
import { loadKB } from '../../lib/run.mjs';
import { averageRows, buildAnchors, describeResolved, LAST, phrasesOfTopics, printRows, runVariant } from './lab.mjs';
import { kbBenchRow } from './kbbench.mjs';
await embedAll(loadKB().flatMap((e) => e.terms));
const A = { nTerms: 12, template: 'ctx', entryNameKind: null };
const POOL = { signal: 'cc', cutoff: 0, topK: 10, delta: 9, plural: true, expandExact: true };
const broaden = ({ n, minSim, own = 0.66, fallback = false, nbrMin = 0 }) => (phrase, matches) => {
  const confident = matches[0] && (matches[0].exact || matches[0].sim >= own);
  const specs = buildAnchors(phrase, confident ? matches.slice(0, 1) : [], A);
  if (!confident && !fallback) return specs;
  const v = E(phrase);
  const seen = new Set(specs.map((s) => (s.raw ?? s.text).toLowerCase()));
  const cands = matches.slice(confident ? 1 : 0).filter((m) => m.sim >= nbrMin).flatMap((m) => m.entry.terms.map((t) => ({ t, s: dot(v, E(t)), entry: m.entry.name })));
  for (const c of cands.sort((a, b) => b.s - a.s)) {
    if (specs.length >= 1 + (confident ? 12 : 0) + n || c.s < minSim) break;
    if (seen.has(c.t.toLowerCase())) continue;
    seen.add(c.t.toLowerCase());
    specs.push({ text: `${phrase}: ${c.t}`, raw: c.t, kind: 'term', source: c.entry });
  }
  return specs;
};
const variants = [
  ['recommended (own entry only)', { match: { signal: 'cc', cutoff: 0.66, topK: 1, plural: true }, anchors: A, hintWeight: 0.7 }],
  ['+ 12 neighbour terms >=0.45', { match: POOL, hintWeight: 0.7, customAnchors: broaden({ n: 12, minSim: 0.45 }) }],
  ['+ 12 neighbour terms >=0.55', { match: POOL, hintWeight: 0.7, customAnchors: broaden({ n: 12, minSim: 0.55 }) }],
  ['+ 24 neighbour terms >=0.45', { match: POOL, hintWeight: 0.7, customAnchors: broaden({ n: 24, minSim: 0.45 }) }],
  ['+ 24 neighbour terms >=0.35', { match: POOL, hintWeight: 0.7, customAnchors: broaden({ n: 24, minSim: 0.35 }) }],
  ['+ 12 nbr terms >=0.45, also w/o entry', { match: POOL, hintWeight: 0.7, customAnchors: broaden({ n: 12, minSim: 0.45, fallback: true }) }],
];
const sel = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : null;
if (!process.argv.includes('--kb-only')) {
  let first = true;
  for (const [name, cfg] of variants) {
    if (sel && !name.includes(sel)) continue;
    const known = await runVariant(name, cfg);
    if (process.argv.includes('--anchors')) for (const [p, r] of LAST.resolved) console.log(`   ${p.padEnd(26)} ${r.specs.slice(1).map((s) => s.raw).join(' | ')}`);
    const half = averageRows(`  half unknown`, [await runVariant('', { ...cfg, unknown: phrasesOfTopics(0) }), await runVariant('', { ...cfg, unknown: phrasesOfTopics(1) })]);
    const all = await runVariant(`  all unknown`, { ...cfg, unknown: 'all' });
    printRows([...known, ...half, ...all], { header: first }); first = false;
  }
}
if (!process.argv.includes('--dev-only')) {
  console.log('\nknowledge-base benchmark');
  for (const [name, cfg] of variants) if (!sel || name.includes(sel)) await kbBenchRow(name, cfg, ['exact', 'known', 'unknown']);
}
