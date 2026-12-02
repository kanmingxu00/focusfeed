// Experiment 19: the fuzzy-match cut-off for the final configuration (signature = mean of label centroid and entry
// centroid, top-1, contextualised terms, w 0.7), on dev (three regimes) and on the knowledge-base benchmark.
import { averageRows, phrasesOfTopics, printRows, runVariant } from './lab.mjs';
import { kbBench } from './kbbench.mjs';
const A = { nTerms: 12, template: 'ctx', entryNameKind: null };
const cuts = [0.5, 0.54, 0.58, 0.62, 0.66, 0.7, 0.75];
const cfgOf = (c) => ({ match: { signal: 'cc', cutoff: c, topK: 1, plural: true }, anchors: A, hintWeight: 0.7 });
if (!process.argv.includes('--kb-only')) {
  let first = true;
  for (const c of cuts) {
    const cfg = cfgOf(c);
    const known = await runVariant(`cut-off ${c}`, cfg);
    const half = averageRows(`  half unknown`, [await runVariant('', { ...cfg, unknown: phrasesOfTopics(0) }), await runVariant('', { ...cfg, unknown: phrasesOfTopics(1) })]);
    const all = await runVariant(`  all unknown`, { ...cfg, unknown: 'all' });
    printRows([...known, ...half, ...all], { header: first }); first = false;
  }
}
console.log('\nknowledge-base benchmark (mAP): cut-off | known | unknown | expected at P(known)=0.5 | at 0.75 | right entry | sibling inherited when unknown');
const none = await kbBench({ match: null }, 'known');
console.log(`name only | ${(100 * none.mAP).toFixed(1)} | ${(100 * none.mAP).toFixed(1)}`);
for (const c of cuts) {
  const k = await kbBench(cfgOf(c), 'known'), u = await kbBench(cfgOf(c), 'unknown');
  const f = (x) => (100 * x).toFixed(1);
  console.log(`${c} | ${f(k.mAP)} | ${f(u.mAP)} | ${f(0.5 * k.mAP + 0.5 * u.mAP)} | ${f(0.75 * k.mAP + 0.25 * u.mAP)} | ${f(k.matchedRight)} | ${f(u.matched)}`);
}
