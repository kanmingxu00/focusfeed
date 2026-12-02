// Step 2: reproduce baseline + the four headline variants; check my re-implementation equals theirs score for score.
import { makeBaselineScorer } from '../../../lib/baseline.mjs';
import { makeScorerWith as theirs } from '../best.mjs';
import { evaluate, loadSplit, makeScorerWith, row } from './lib.mjs';

const data = loadSplit('dev');
const variants = [
  ['baseline (eval/lib)', makeBaselineScorer, ['card', 'watch']],
  ['mine: no kb, no channel (= baseline?)', makeScorerWith({ kbFallback: false, channelPrior: false }), ['card', 'watch']],
  ['KB fallback only', makeScorerWith({ channelPrior: false }), ['card', 'watch']],
  ['channel prior only', makeScorerWith({ kbFallback: false }), ['card+channel', 'watch+channel']],
  ['both (= best.mjs)', makeScorerWith(), ['card+channel', 'watch+channel']],
  ['THEIR best.mjs', theirs(), ['card+channel', 'watch+channel']],
];
const kept = {};
for (const [name, make, tiers] of variants) for (const tier of tiers) {
  const r = await evaluate(make, tier, data, { multi: true });
  kept[`${name}|${tier}`] = r;
  console.log(row(name, r));
}
// score-for-score equality
const cmp = (a, b) => {
  let maxDiff = 0;
  for (const v of data.videos) for (const t of data.topics) for (const p of t.phrasings) maxDiff = Math.max(maxDiff, Math.abs(a.cached(v, p) - b.cached(v, p)));
  return maxDiff;
};
console.log('max |mine - theirs| card+channel', cmp(kept['both (= best.mjs)|card+channel'], kept['THEIR best.mjs|card+channel']));
console.log('max |mine - theirs| watch+channel', cmp(kept['both (= best.mjs)|watch+channel'], kept['THEIR best.mjs|watch+channel']));
console.log('max |snapshot baseline - src baseline| card', cmp(kept['mine: no kb, no channel (= baseline?)|card'], kept['baseline (eval/lib)|card']));
console.log('max |snapshot baseline - src baseline| watch', cmp(kept['mine: no kb, no channel (= baseline?)|watch'], kept['baseline (eval/lib)|watch']));
