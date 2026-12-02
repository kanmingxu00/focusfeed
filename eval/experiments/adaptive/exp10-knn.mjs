// Experiment 10 — neighbour smoothing in depth: sensitivity to its three constants, a weaker base scorer, stress feeds.
import { adaptive } from './lib.mjs';
import { fixedThreshold } from './fixed.mjs';
import * as S from './scenarios.mjs';

const V = (name, options) => ({ name, build: (feed) => adaptive(feed, options) });
const K = (o = {}) => ({ knn: { k: 5, minSim: 0.5, alpha: 0.5, ...o } });
const sensitivity = [
  V('baseline (static)', {}),
  V('online knn (k5 sim.5 a.5)', K()),
  V('online knn k3', K({ k: 3 })),
  V('online knn k10', K({ k: 10 })),
  V('online knn sim.4', K({ minSim: 0.4 })),
  V('online knn sim.6', K({ minSim: 0.6 })),
  V('online knn a.3', K({ alpha: 0.3 })),
  V('online knn a.7', K({ alpha: 0.7 })),
];
const weakBase = [
  V('name-only base (static)', { noLexicon: true }),
  V('name-only base + online knn', { noLexicon: true, ...K() }),
];
const which = process.argv[2] ?? 'all';
if (which === 'all' || which === 'sensitivity') for (const [name, scenario] of Object.entries({ natural: S.natural, unevenFeed: S.unevenFeed, topicAbsent: S.topicAbsent })) await fixedThreshold(sensitivity, { scenario, title: `knn sensitivity, feed "${name}"` });
if (which === 'all' || which === 'weak') for (const [name, scenario] of Object.entries({ natural: S.natural, unevenFeed: S.unevenFeed })) await fixedThreshold(weakBase, { scenario, title: `knn on a weaker base, feed "${name}"` });
if (which === 'all' || which === 'stress') for (const [name, scenario] of Object.entries({ offTopicOnly: S.offTopicOnly, halfTopicsAbsent: S.halfTopicsAbsent, heavy50: S.topicHeavy(0.5) })) await fixedThreshold(sensitivity.slice(0, 2), { scenario, title: `knn stress, feed "${name}"` });
