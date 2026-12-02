// Experiment 8 — finalists with persona metrics (thresholds cross-validated across persona halves inside each fold).
import { adaptive } from './lib.mjs';
import { splitHalf, perTopicF1 } from './protocol.mjs';
import * as S from './scenarios.mjs';

const seeds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const V = (name, options) => ({ name, build: (feed) => adaptive(feed, options) });
const P = (o = {}) => ({ k: 5, conf: 3.7, minCount: 2, weight: 0.5, combine: 'max', mode: 'anchors', ...o });
const KNN = { k: 5, minSim: 0.5, alpha: 0.5 };
const variants = [
  V('baseline (static)', {}),
  V('online proto, top-5', { proto: P() }),
  V('online proto, recent-5', { proto: P({ select: 'recent' }) }),
  V('online knn', { knn: KNN }),
  V('online proto recent-5 + knn', { proto: P({ select: 'recent' }), knn: KNN }),
  V('online feed stats', { calib: 'feed' }),
  V('online pool ref+feed', { calib: 'pool' }),
];
const which = process.argv[2] ?? 'all';
const scenarios = { natural: S.natural, unevenFeed: S.unevenFeed };
for (const [name, scenario] of Object.entries(scenarios)) {
  if (which !== 'all' && which !== name) continue;
  const rows = await splitHalf(variants, { seeds, scenario, personas: true, title: `finalists, feed scenario "${name}"`, tiers: ['card', 'watch'] });
  for (const tier of ['card', 'watch']) {
    const mine = rows.filter((r) => r.tier === tier);
    const tables = mine.map(perTopicF1);
    console.log(`\n  per-topic F1 at each fold's global threshold / AP (${tier}, "${name}")`);
    console.log(`  ${'topic'.padEnd(20)}${mine.map((r) => r.name.slice(0, 26).padEnd(28)).join('')}`);
    for (const topic of tables[0].keys()) console.log(`  ${topic.padEnd(20)}${tables.map((t) => `${(t.get(topic).f1 * 100).toFixed(1).padStart(5)} / ${(t.get(topic).ap * 100).toFixed(1).padStart(5)}`.padEnd(28)).join('')}`);
  }
}
