// Experiment 7 — cold start: how many observed videos before adaptation helps? (natural feed: each topic ≈ 7% of it)
import { adaptive } from './lib.mjs';
import { splitHalf, signed, pct } from './protocol.mjs';
import * as S from './scenarios.mjs';

const seeds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const V = (name, options) => ({ name, build: (feed) => adaptive(feed, options) });
const P = { k: 5, conf: 3.7, minCount: 2, weight: 0.5, combine: 'max', mode: 'anchors' };
const variants = [
  V('baseline (static)', {}),
  V('online knn', { knn: { k: 5, minSim: 0.5, alpha: 0.5 } }),
  V('online proto', { proto: P }),
  V('online proto + knn', { proto: P, knn: { k: 5, minSim: 0.5, alpha: 0.5 } }),
  V('online feed stats', { calib: 'feed' }),
  V('online pool ref+feed', { calib: 'pool' }),
];
const table = [];
for (const n of [0, 5, 10, 20, 40, 70, 107]) {
  const rows = await splitHalf(variants, { seeds, scenario: S.firstN(n), tiers: ['card', 'watch'], quiet: true });
  for (const r of rows) table.push({ n, ...r });
}
for (const tier of ['card', 'watch']) {
  console.log(`\n=== cold start (${tier}): Δ cvMacroF1 vs static baseline (± s.e., share of folds that improved) / Δ mAP, by number of observed videos ===`);
  console.log(`observed   ${variants.slice(1).map((v) => v.name.padEnd(34)).join('')}`);
  for (const n of [0, 5, 10, 20, 40, 70, 107]) {
    const cells = variants.slice(1).map((v) => { const r = table.find((x) => x.n === n && x.tier === tier && x.name === v.name); return `${signed(r.dCv)} ± ${(r.seCv * 100).toFixed(1)} (${pct(r.winCv, 3).trim()}%) / ${signed(r.dMap).trim()}`.padEnd(34); });
    console.log(`${String(n).padStart(8)}   ${cells.join('')}`);
  }
}
