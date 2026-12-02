// Does an independent re-implementation give the same scores as their best.mjs, and the same metrics?
import { makeScorer as theirs } from '../best.mjs';
import { DATA, PHRASES, buildTables, rule, evalScore, row, HEADER } from './lib.mjs';

const tb = await buildTables({ rec: {} });
const tRec = tb.t('rec');
const mine = (v, p) => rule(tb.w(v, p), tRec(v, p));
const their = await theirs({ videos: DATA.videos, phrases: PHRASES, tier: 'watch+transcript', channels: DATA.channels });
let maxDiff = 0, n = 0, consulted = 0, usable = 0;
for (const v of DATA.videos) { if (tb.texts('rec', v).length) usable++; for (const p of PHRASES) { const d = Math.abs(mine(v, p) - their(v, p)); if (d > maxDiff) maxDiff = d; n++; if (mine(v, p) !== tb.w(v, p)) consulted++; } }
console.log(`max |mine - theirs| over ${n} scores: ${maxDiff.toExponential(2)}; changed scores ${consulted} (${(100 * consulted / n).toFixed(1)}%); usable transcripts ${usable}/${DATA.videos.length}`);
const chunkCounts = {}; for (const v of DATA.videos) { const c = tb.texts('rec', v).length; chunkCounts[c] = (chunkCounts[c] ?? 0) + 1; }
console.log('chunks per video:', JSON.stringify(chunkCounts));
console.log(HEADER);
console.log(row('watch (baseline)', await evalScore(tb.w)));
console.log(row('recommended (my re-implementation)', await evalScore(mine)));
console.log(row('their best.mjs scorer', await evalScore(their)));
