// Experiment 9 — what happens if the adaptive layer ships and nobody touches the strictness threshold?
// Every variant is cut at the BASELINE's best global threshold of the same fold (the user's slider does not move).
import { loadSplit } from '../../lib/run.mjs';
import { evaluateScorer, prf } from '../../lib/metrics.mjs';
import { adaptive } from './lib.mjs';
import { folds, mean } from './protocol.mjs';
import * as S from './scenarios.mjs';

const data = loadSplit('dev');
const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
const P = (o = {}) => ({ k: 5, conf: 3.7, minCount: 2, weight: 0.5, combine: 'max', mode: 'anchors', select: 'recent', ...o });
const KNN = { k: 5, minSim: 0.5, alpha: 0.5 };
const variants = [
  ['baseline (static)', {}],
  ['online proto', { proto: P() }],
  ['online knn', { knn: KNN }],
  ['online proto + knn', { proto: P(), knn: KNN }],
  ['online pool ref+feed', { calib: 'pool' }],
];
const scenarios = { natural: S.natural, unevenFeed: S.unevenFeed, topicAbsent: S.topicAbsent };
const which = process.argv[2] ?? 'all';

function tasks(score, videos) {
  const out = [];
  for (const topic of data.topics) {
    const usable = videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
    if (!labels.some(Boolean)) continue;
    for (const phrase of topic.phrasings) out.push({ topic: topic.key, labels, scores: usable.map((v) => score(v, phrase)) });
  }
  return out;
}

for (const [scenarioName, scenario] of Object.entries(scenarios)) {
  if (which !== 'all' && which !== scenarioName) continue;
  for (const tier of ['card', 'watch']) {
    const acc = variants.map(() => ({ f1: [], p: [], r: [], byTopic: new Map() }));
    for (const fold of folds(data.videos, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])) {
      const feed = scenario(fold.adapt, { topics: data.topics, seed: fold.seed });
      let tau = null;
      for (let i = 0; i < variants.length; i++) {
        const score = await adaptive(feed, variants[i][1])({ videos: fold.test, phrases, tier, channels: data.channels });
        if (i === 0) tau = evaluateScorer(score, { videos: fold.test, topics: data.topics }).tau;
        const rows = tasks(score, fold.test).map((t) => ({ topic: t.topic, ...prf(t.scores, t.labels, tau) }));
        acc[i].f1.push(mean(rows.map((r) => r.f1))); acc[i].p.push(mean(rows.map((r) => r.precision))); acc[i].r.push(mean(rows.map((r) => r.recall)));
        for (const r of rows) { if (!acc[i].byTopic.has(r.topic)) acc[i].byTopic.set(r.topic, []); acc[i].byTopic.get(r.topic).push(r.f1); }
      }
    }
    console.log(`\n=== fixed threshold = the baseline's best (${tier}, feed "${scenarioName}", 20 folds) ===`);
    console.log(`${'variant'.padEnd(24)} macroF1  Δ      win   precision  recall | ${[...acc[0].byTopic.keys()].map((k) => k.slice(0, 9).padStart(9)).join(' ')}`);
    variants.forEach(([name], i) => {
      const d = acc[i].f1.map((x, j) => x - acc[0].f1[j]);
      console.log(`${name.padEnd(24)} ${(mean(acc[i].f1) * 100).toFixed(1).padStart(6)}  ${(mean(d) >= 0 ? '+' : '') + (mean(d) * 100).toFixed(1)}  ${(d.filter((x) => x > 0).length / d.length * 100).toFixed(0).padStart(4)}%  ${(mean(acc[i].p) * 100).toFixed(1).padStart(8)}  ${(mean(acc[i].r) * 100).toFixed(1).padStart(6)} | ${[...acc[i].byTopic.values()].map((v) => (mean(v) * 100).toFixed(1).padStart(9)).join(' ')}`);
    });
  }
}
