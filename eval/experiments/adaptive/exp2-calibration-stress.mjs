// Experiment 2 — is the online-calibration gain real, or a property of a feed in which every topic is equally common?
import { adaptive } from './lib.mjs';
import { splitHalf } from './protocol.mjs';
import * as S from './scenarios.mjs';

const seeds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const V = (name, options) => ({ name, build: (feed) => adaptive(feed, options) });
const variants = [
  V('baseline (static reference)', {}),
  V('online feed stats', { calib: 'feed' }),
  V('online feed, mean only', { calib: 'feed', onlyMean: true }),
  V('online feed, std only', { calib: 'feed', onlyStd: true }),
  V('online pool ref+feed', { calib: 'pool' }),
  V('online pool, mean only', { calib: 'pool', onlyMean: true }),
  V('online pool, clipped', { calib: 'pool', clip: true }),
];
const which = process.argv[2] ?? 'all';
const scenarios = { natural: S.natural, topicAbsent: S.topicAbsent, halfTopicsAbsent: S.halfTopicsAbsent, unevenFeed: S.unevenFeed, offTopicOnly: S.offTopicOnly, heavy30: S.topicHeavy(0.3), heavy50: S.topicHeavy(0.5) };
for (const [name, scenario] of Object.entries(scenarios)) {
  if (which !== 'all' && which !== name) continue;
  await splitHalf(variants, { seeds, scenario, title: `calibration, feed scenario "${name}"`, tiers: ['card', 'watch'] });
}
