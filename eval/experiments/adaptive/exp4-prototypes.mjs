// Experiment 4 — prototype refinement, channel memory and neighbour smoothing (all on top of the static calibration).
import { adaptive } from './lib.mjs';
import { splitHalf } from './protocol.mjs';
import * as S from './scenarios.mjs';

const seeds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const V = (name, options) => ({ name, build: (feed) => adaptive(feed, options) });
const P = (o) => ({ k: 5, conf: 3.7, minCount: 2, weight: 0.5, combine: 'max', mode: 'anchors', ...o });
const variants = [
  V('baseline (static)', {}),
  V('online proto anchors k5 conf3.7', { proto: P({}) }),
  V('online proto anchors k5 conf3.0', { proto: P({ conf: 3.0 }) }),
  V('online proto anchors k5 conf4.5', { proto: P({ conf: 4.5 }) }),
  V('online proto anchors k10 conf3.7', { proto: P({ k: 10 }) }),
  V('online proto centroid max', { proto: P({ mode: 'centroid' }) }),
  V('online proto centroid avg', { proto: P({ mode: 'centroid', combine: 'avg' }) }),
  V('online channel a1 k2', { channel: { alpha: 1, kappa: 2 } }),
  V('online channel a0.5 k2', { channel: { alpha: 0.5, kappa: 2 } }),
  V('online channel a1 k2 up-only', { channel: { alpha: 1, kappa: 2, upOnly: true } }),
  V('online knn k5 sim.5 a.5', { knn: { k: 5, minSim: 0.5, alpha: 0.5 } }),
  V('online knn k3 sim.6 a.5', { knn: { k: 3, minSim: 0.6, alpha: 0.5 } }),
];
const which = process.argv[2] ?? 'natural';
const scenarios = { natural: S.natural, unevenFeed: S.unevenFeed, topicAbsent: S.topicAbsent, offTopicOnly: S.offTopicOnly };
for (const [name, scenario] of Object.entries(scenarios)) {
  if (which !== 'all' && which !== name) continue;
  await splitHalf(variants, { seeds, scenario, title: `prototype refinement / channel memory, feed scenario "${name}"`, tiers: ['card', 'watch'] });
}
