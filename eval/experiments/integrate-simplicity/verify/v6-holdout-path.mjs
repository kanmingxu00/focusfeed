/**
 * Does "final.mjs --split holdout" have anything development-only in it? The real holdout cannot be read here, so this
 * runs an unmodified copy of ../tables.mjs (only its import lines are rewritten, at run time, into tables-sim.mjs)
 * against the synthetic holdout-shaped split of sim-harness.mjs.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PARAMS, makeScorer, makeScorerWith, resolve } from '../final.mjs';

const here = dirname(fileURLToPath(import.meta.url));
let src = readFileSync(join(here, '../tables.mjs'), 'utf8');
const before = src;
src = src.replaceAll("'../../lib/", "'../../../lib/");
src = src.replace("import { evaluateTier, loadKB, loadSplit, report } from '../../../lib/run.mjs';", "import { evaluateTier, loadKB } from '../../../lib/run.mjs';\nimport { loadSplit, report } from './sim-harness.mjs';");
if (src === before || !src.includes('sim-harness')) throw new Error('rewrite failed');
writeFileSync(join(here, 'tables-sim.mjs'), src);
const { runTables } = await import('./tables-sim.mjs');
await runTables({ PARAMS, makeScorer, makeScorerWith, resolve, split: 'holdout', quick: false });
console.log('\nHOLDOUT-SHAPED RUN COMPLETED WITHOUT ERROR');
