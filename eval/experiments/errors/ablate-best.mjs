// Ablations of errors/best.mjs: each fix alone, and the two open choices of the channel prior.
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { pct } from '../../lib/metrics.mjs';
import { evaluateTier, loadSplit } from '../../lib/run.mjs';
import { makeScorerWith } from './best.mjs';
const data = loadSplit('dev');
const rows = [
  ['baseline (shipping)', makeBaselineScorer, ['card', 'watch']],
  ['KB fallback only', makeScorerWith({ channelPrior: false }), ['card', 'watch']],
  ['channel prior only (titles+descriptions, median)', makeScorerWith({ kbFallback: false }), ['card+channel', 'watch+channel']],
  ['both = best.mjs', makeScorerWith(), ['card+channel', 'watch+channel']],
  ['both, uploads read by title only', makeScorerWith({ uploadText: 'title' }), ['card+channel', 'watch+channel']],
  ['both, 75th percentile instead of median', makeScorerWith({ quantile: 0.75 }), ['card+channel', 'watch+channel']],
  ['both, channel weight 0.25', makeScorerWith({ channelWeight: 0.25 }), ['card+channel', 'watch+channel']],
  ['both, channel weight 0.75', makeScorerWith({ channelWeight: 0.75 }), ['card+channel', 'watch+channel']],
  ['both, channel weight 1 (= max(own, typical))', makeScorerWith({ channelWeight: 1 }), ['card+channel', 'watch+channel']],
  ['both, title only, 75th percentile', makeScorerWith({ uploadText: 'title', quantile: 0.75 }), ['card+channel', 'watch+channel']],
];
console.log('variant'.padEnd(50) + 'tier           mAP    mF1    cvF1   orF1  | pAcc   shown  hidden');
for (const [name, make, tiers] of rows.filter(([n]) => !process.argv.includes('--weights') || n.includes('weight') || n.includes('best.mjs'))) for (const tier of tiers) {
  const r = await evaluateTier(make, tier, data); const s = r.scorer, p = r.personas;
  console.log(`${name.padEnd(50)}${tier.padEnd(14)} ${pct(s.mAP).padStart(6)} ${pct(s.macroF1).padStart(6)} ${pct(s.cvMacroF1).padStart(6)} ${pct(s.oracleMacroF1).padStart(6)} | ${pct(p.accuracy).padStart(5)} ${pct(p.wronglyShown).padStart(6)} ${pct(p.wronglyHidden).padStart(6)}`);
}
