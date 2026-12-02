// Consistency check: the reference implementation (final.mjs) and the lab engine (core.mjs with FINAL_P) give the same scores.
import { makeScorer } from './final.mjs';
import { buildParts, combine } from './core.mjs';
import { FINAL_P, FINAL_ST } from './cmp.mjs';
import { ctxFor, devData } from './evalkit.mjs';
const data = devData();
for (const tier of ['card', 'card+snippet', 'card+channel', 'watch', 'watch+comments', 'watch+channel', 'watch+transcript', 'watch+all']) {
  const a = await makeScorer(ctxFor(tier));
  const parts = await buildParts(ctxFor(tier), FINAL_ST);
  let max = 0, n = 0;
  for (const v of data.videos) for (const p of data.phrases) { max = Math.max(max, Math.abs(a(v, p) - combine(parts(v, p), FINAL_P).score)); n++; }
  console.log(`${tier.padEnd(18)} ${n} scores, largest difference ${max.toExponential(2)}`);
}
