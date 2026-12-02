// One-off: snapshots the shipping lexicon and reference corpus (src/engine) into this directory, so that
// experiments here hold the baseline's topic representation fixed while importing only from ../../lib and this directory.
// Usage: node eval/experiments/calibration/snapshot.mjs
import { writeFileSync } from 'node:fs';
import { LEXICON } from '../../../src/engine/lexicon.ts';
import { REFERENCE_CORPUS } from '../../../src/engine/reference-corpus.ts';

writeFileSync(new URL('./baseline-anchors.json', import.meta.url), JSON.stringify({ lexicon: LEXICON, reference: REFERENCE_CORPUS }, null, 1));
console.log(`snapshot: ${LEXICON.length} lexicon entries, ${REFERENCE_CORPUS.length} reference titles`);
