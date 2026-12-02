// One-off: copies the two shipping data tables (starter lexicon, reference corpus) into this directory so that
// best.mjs can reproduce the shipping scorer without importing from src/. Re-run if src/engine changes.
//   node eval/experiments/errors/make-snapshot.mjs
import { writeFileSync } from 'node:fs';
import { LEXICON } from '../../../src/engine/lexicon.ts';
import { REFERENCE_CORPUS } from '../../../src/engine/reference-corpus.ts';
writeFileSync(new URL('./shipping-snapshot.json', import.meta.url), JSON.stringify({ note: 'Snapshot of src/engine/lexicon.ts and reference-corpus.ts (see make-snapshot.mjs).', LEXICON, REFERENCE_CORPUS }, null, 1));
console.log(`lexicon entries ${LEXICON.length}, reference titles ${REFERENCE_CORPUS.length}`);
