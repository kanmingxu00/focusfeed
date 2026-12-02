// Check for NOTES.md: the "entry centroid >= 0.54, top-3 within 0.05" alternative under the final settings, all regimes.
import { averageRows, phrasesOfTopics, printRows, runVariant } from './lab.mjs';
const cfg = { match: { signal: 'full', cutoff: 0.54, topK: 3, delta: 0.05, plural: true }, anchors: { nTerms: 12, template: 'ctx', entryNameKind: null }, hintWeight: 0.7 };
const known = await runVariant('entry centroid >=0.54 top-3 (w 0.7)', cfg);
const half = averageRows('  half unknown', [await runVariant('', { ...cfg, unknown: phrasesOfTopics(0) }), await runVariant('', { ...cfg, unknown: phrasesOfTopics(1) })]);
const all = await runVariant('  all unknown', { ...cfg, unknown: 'all' });
printRows([...known, ...half, ...all]);
