// Experiment 6 — the filter-bubble case. FocusFeed hides everything else, so a user's feed drifts toward the topic
// they whitelisted. Simulate a feed in which ONE topic is 40% of what was seen (all other topics as they come) and
// look at that topic's own recall / F1 at the single global threshold, for every topic in turn.
import { loadSplit } from '../../lib/run.mjs';
import { evaluateScorer } from '../../lib/metrics.mjs';
import { adaptive } from './lib.mjs';
import { folds, mean, shuffled } from './protocol.mjs';

const SHARE = 0.4;
const data = loadSplit('dev');
const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
const P = { k: 5, conf: 3.7, minCount: 2, weight: 0.5, combine: 'max', mode: 'anchors' };
const variants = [
  ['baseline (static)', {}],
  ['online feed stats', { calib: 'feed' }],
  ['online pool ref+feed', { calib: 'pool' }],
  ['online knn', { knn: { k: 5, minSim: 0.5, alpha: 0.5 } }],
  ['online proto', { proto: P }],
  ['online proto + knn', { proto: P, knn: { k: 5, minSim: 0.5, alpha: 0.5 } }],
];
const has = (v, k) => (v.labels?.[k] ?? 'no') !== 'no';

for (const tier of ['card', 'watch']) {
  const acc = variants.map(() => ({ recall: [], precision: [], f1: [], others: [] }));
  for (const fold of folds(data.videos, [1, 2, 3, 4, 5])) {
    for (const topic of data.topics) {
      const pos = fold.adapt.filter((v) => v.labels?.[topic.key] === 'yes');
      const rest = shuffled(fold.adapt.filter((v) => !has(v, topic.key)), fold.seed + 5).slice(0, Math.round((pos.length * (1 - SHARE)) / SHARE));
      const feed = [...pos, ...rest];
      for (let i = 0; i < variants.length; i++) {
        const score = await adaptive(feed, variants[i][1])({ videos: fold.test, phrases, tier, channels: data.channels });
        const r = evaluateScorer(score, { videos: fold.test, topics: data.topics });
        const own = r.perTopic.filter((t) => t.topic === topic.key), others = r.perTopic.filter((t) => t.topic !== topic.key);
        acc[i].recall.push(mean(own.map((t) => t.recall))); acc[i].precision.push(mean(own.map((t) => t.precision))); acc[i].f1.push(mean(own.map((t) => t.f1))); acc[i].others.push(mean(others.map((t) => t.f1)));
      }
    }
  }
  console.log(`\n=== one topic is ${SHARE * 100}% of the feed (${tier}); that topic's own numbers at the global threshold, mean over 12 topics × 10 folds ===`);
  console.log('variant                     recall  precision    F1   | F1 of the other topics');
  variants.forEach(([name], i) => console.log(`${name.padEnd(26)} ${(mean(acc[i].recall) * 100).toFixed(1).padStart(6)}  ${(mean(acc[i].precision) * 100).toFixed(1).padStart(8)}  ${(mean(acc[i].f1) * 100).toFixed(1).padStart(6)}  | ${(mean(acc[i].others) * 100).toFixed(1).padStart(6)}`));
}
