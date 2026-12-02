// Experiment 5 — prototype refinement: sensitivity to its three constants, one ablation, two combinations.
import { adaptive } from './lib.mjs';
import { splitHalf } from './protocol.mjs';
import * as S from './scenarios.mjs';

const seeds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const V = (name, options) => ({ name, build: (feed) => adaptive(feed, options) });
const P = (o) => ({ k: 5, conf: 3.7, minCount: 2, weight: 0.5, combine: 'max', mode: 'anchors', ...o });
const variants = [
  V('baseline (static)', {}),
  V('online proto (k5 conf3.7 min2 w.5)', { proto: P({}) }),
  V('online proto w0.3', { proto: P({ weight: 0.3 }) }),
  V('online proto w0.7', { proto: P({ weight: 0.7 }) }),
  V('online proto min1', { proto: P({ minCount: 1 }) }),
  V('online proto min3', { proto: P({ minCount: 3 }) }),
  V('online proto k3', { proto: P({ k: 3 }) }),
  V('online proto, other channels only', { proto: P({ otherChannelsOnly: true }) }),
  V('online proto + knn k5', { proto: P({}), knn: { k: 5, minSim: 0.5, alpha: 0.5 } }),
  V('online proto + channel a.5', { proto: P({}), channel: { alpha: 0.5, kappa: 2 } }),
];
const which = process.argv[2] ?? 'all';
const scenarios = { natural: S.natural, unevenFeed: S.unevenFeed, topicAbsent: S.topicAbsent };
for (const [name, scenario] of Object.entries(scenarios)) {
  if (which !== 'all' && which !== name) continue;
  await splitHalf(variants, { seeds, scenario, title: `prototype refinement sensitivity, feed scenario "${name}"`, tiers: ['card', 'watch'] });
}
