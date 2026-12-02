// 1. Does my from-spec implementation produce the same scores as their best.mjs? 2. Full-dev numbers.
import { makeScorer as theirs } from '../best.mjs';
import { setup, base, smooth, videos, phrases, channels, scorerMetrics, personaMetrics, f, SIM } from './common.mjs';
await setup();
for (const tier of ['card', 'watch']) {
  const t = await theirs({ videos, phrases, tier, channels });
  const mine = smooth({ tier });
  let maxDiff = 0, changed = 0;
  videos.forEach((v, i) => phrases.forEach((p, j) => { maxDiff = Math.max(maxDiff, Math.abs(t(v, p) - mine[i][j])); if (Math.abs(mine[i][j] - base[tier][i][j]) > 1e-9) changed++; }));
  const b = scorerMetrics(base[tier]), m = scorerMetrics(mine);
  const pb = await personaMetrics(base[tier], tier), pm = await personaMetrics(mine, tier);
  console.log(`${tier}: max |theirs - mine| = ${maxDiff.toExponential(2)}; videos with a neighbour ${mine.stats.withNeighbour}/${mine.stats.total}`);
  console.log(`  baseline       mAP ${f(b.mAP)} macroF1 ${f(b.macroF1)} cv ${f(b.cvMacroF1)} tau ${b.tau.toFixed(2)} | acc ${f(pb.accuracy)} shown ${f(pb.wronglyShown)} hidden ${f(pb.wronglyHidden)}`);
  console.log(`  transductive   mAP ${f(m.mAP)} macroF1 ${f(m.macroF1)} cv ${f(m.cvMacroF1)} tau ${m.tau.toFixed(2)} | acc ${f(pm.accuracy)} shown ${f(pm.wronglyShown)} hidden ${f(pm.wronglyHidden)}`);
}
// pair-similarity distribution claim: "1.2% of card pairs reach 0.5, median 0.09"
const all = []; for (let i = 0; i < SIM.length; i++) for (let j = i + 1; j < SIM.length; j++) all.push(SIM[i][j]);
all.sort((a, b) => a - b);
console.log(`pairs ${all.length}: median ${all[all.length >> 1].toFixed(3)}, p99 ${all[Math.floor(all.length * 0.99)].toFixed(3)}, share >= 0.5: ${(100 * all.filter((x) => x >= 0.5).length / all.length).toFixed(2)}%, >=0.4: ${(100 * all.filter((x) => x >= 0.4).length / all.length).toFixed(2)}%, >=0.6: ${(100 * all.filter((x) => x >= 0.6).length / all.length).toFixed(2)}%`);
