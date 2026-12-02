// Experiment 3 — (a) can lower-half ("left") statistics keep the calibration gain without depending on how common a
// topic is in the feed? (b) control: does a larger STATIC background (knowledge-base example titles) give the same gain?
import { loadKB } from '../../lib/run.mjs';
import { adaptive } from './lib.mjs';
import { splitHalf } from './protocol.mjs';
import * as S from './scenarios.mjs';

const kb = loadKB();
// one example title from every third knowledge-base topic: ~510 broad, static titles
const kbTitles = kb.filter((_, i) => i % 3 === 0).map((e, i) => e.examples[i % e.examples.length]).filter(Boolean);
console.log(`static KB background: ${kbTitles.length} titles, e.g. ${kbTitles.slice(0, 3).join(' | ')}`);

const seeds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const V = (name, options) => ({ name, build: (feed) => adaptive(feed, options) });
const variants = [
  V('baseline (static reference)', {}),
  V('static, left stats on reference', { clip: 'left' }),
  V('static KB background (510 titles)', { staticBackground: kbTitles }),
  V('static KB background, left stats', { staticBackground: kbTitles, clip: 'left' }),
  V('online feed, left stats', { calib: 'feed', clip: 'left' }),
  V('online feed, left std only', { calib: 'feed', clip: 'left', onlyStd: true }),
  V('online pool, left stats', { calib: 'pool', clip: 'left' }),
  V('online KB+feed pool', { calib: 'pool', staticBackground: kbTitles }),
];
const which = process.argv[2] ?? 'all';
const scenarios = { natural: S.natural, unevenFeed: S.unevenFeed, halfTopicsAbsent: S.halfTopicsAbsent, offTopicOnly: S.offTopicOnly, heavy50: S.topicHeavy(0.5) };
for (const [name, scenario] of Object.entries(scenarios)) {
  if (which !== 'all' && which !== name) continue;
  await splitHalf(variants, { seeds, scenario, title: `robust statistics and static control, feed scenario "${name}"`, tiers: ['card', 'watch'] });
}
