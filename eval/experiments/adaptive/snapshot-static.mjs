// One-off tool: snapshots the two static tables the shipping scorer uses (lexicon + reference corpus)
// into this directory, so best.mjs can stay within "../../lib + own directory" imports.
// Re-run when src/engine/lexicon.ts or reference-corpus.ts changes:  node eval/experiments/adaptive/snapshot-static.mjs
import { writeFileSync } from 'node:fs';
import { LEXICON } from '../../../src/engine/lexicon.ts';
import { REFERENCE_CORPUS } from '../../../src/engine/reference-corpus.ts';
writeFileSync(new URL('./static.json', import.meta.url), JSON.stringify({ reference: REFERENCE_CORPUS, lexicon: LEXICON }, null, 1));
console.log(`reference ${REFERENCE_CORPUS.length}, lexicon ${LEXICON.length}`);
