// Experiment 16: the term weight w in  max(name, w·bestTerm + (1-w)·name)  once terms are contextualised.
import { averageRows, phrasesOfTopics, printRows, runVariant } from './lab.mjs';
import { kbBenchRow } from './kbbench.mjs';
const M = { signal: 'cc', cutoff: 0.66, topK: 1, plural: true };
const A = { nTerms: 12, template: 'ctx', entryNameKind: null };
let first = true;
for (const w of [0.5, 0.6, 0.7, 0.8, 0.9]) {
  const cfg = { match: M, anchors: A, hintWeight: w };
  const known = await runVariant(`ctx terms, w ${w}`, cfg);
  const half = averageRows(`  half unknown`, [await runVariant('', { ...cfg, unknown: phrasesOfTopics(0) }), await runVariant('', { ...cfg, unknown: phrasesOfTopics(1) })]);
  const all = await runVariant(`  all unknown`, { ...cfg, unknown: 'all' });
  printRows([...known, ...half, ...all], { header: first }); first = false;
}
console.log('\nknowledge-base benchmark');
for (const w of [0.5, 0.6, 0.7, 0.8, 0.9]) await kbBenchRow(`ctx terms, w ${w}`, { match: M, anchors: A, hintWeight: w }, ['exact', 'known', 'unknown']);
