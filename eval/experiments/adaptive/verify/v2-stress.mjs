// Split-half (my own folds, 20 seeds = 40 folds) and prequential "stream" (each video scored with only the videos
// before it in a random order as memory; all 215 evaluated; 20 orders) for the recommended setting, perturbed
// constants and simpler variants. Deltas are paired against the static baseline on the same fold / order.
import { setup, base, smooth, videos, scorerMetrics, f1At, mean, sd, shuffledIdx, f, sg } from './common.mjs';
await setup();
const n = videos.length;
const SEEDS = [...Array(20).keys()].map((i) => i + 1);

const variants = [
  ['RECOMMENDED k5 sim.5 a.5', {}],
  ['k=3', { k: 3 }], ['k=4', { k: 4 }], ['k=7', { k: 7 }], ['k=10', { k: 10 }],
  ['minSim .30', { minSim: 0.3 }], ['minSim .375', { minSim: 0.375 }], ['minSim .40', { minSim: 0.4 }], ['minSim .60', { minSim: 0.6 }], ['minSim .625', { minSim: 0.625 }], ['minSim .70', { minSim: 0.7 }],
  ['alpha .25', { alpha: 0.25 }], ['alpha .375', { alpha: 0.375 }], ['alpha .625', { alpha: 0.625 }], ['alpha .75', { alpha: 0.75 }], ['alpha 1.0', { alpha: 1 }],
  ['no fade (k5)', { fade: false }], ['no fade, k=3', { fade: false, k: 3 }], ['nearest only (k1)', { k: 1 }], ['k1, alpha .25', { k: 1, alpha: 0.25 }],
  ['down only', { dir: 'down' }], ['up only', { dir: 'up' }], ['sim-weighted', { weight: 'sim' }], ['memory scores = same tier', { memTier: 'same' }],
];

function evalSplit(tier, opts, phrasings) {
  const d = { cv: [], fx: [], ap: [], mf: [] };
  for (const seed of SEEDS) {
    const order = shuffledIdx(n, seed); const half = n >> 1;
    for (const flip of [0, 1]) {
      const inMem = new Uint8Array(n); order.forEach((v, r) => { if ((r < half) === (flip === 0)) inMem[v] = 1; });
      const subset = videos.filter((_, i) => !inMem[i]);
      const M = smooth({ tier, ...opts, memTier: opts.memTier === 'same' ? tier : 'card', mem: (i, j) => inMem[j] === 1 });
      const b = scorerMetrics(base[tier], { subset, phrasings }), m = scorerMetrics(M, { subset, phrasings });
      d.cv.push(m.cvMacroF1 - b.cvMacroF1); d.ap.push(m.mAP - b.mAP); d.mf.push(m.macroF1 - b.macroF1);
      d.fx.push(f1At(M, b.tau, { subset, phrasings }).f1 - b.macroF1);
    }
  }
  return d;
}
function evalStream(tier, opts, phrasings) {
  const d = { cv: [], fx: [], ap: [], mf: [] };
  const b = scorerMetrics(base[tier], { phrasings });
  for (const seed of SEEDS) {
    const order = shuffledIdx(n, 1000 + seed); const rank = new Int32Array(n); order.forEach((v, r) => { rank[v] = r; });
    const M = smooth({ tier, ...opts, memTier: opts.memTier === 'same' ? tier : 'card', mem: (i, j) => rank[j] < rank[i] });
    const m = scorerMetrics(M, { phrasings });
    d.cv.push(m.cvMacroF1 - b.cvMacroF1); d.ap.push(m.mAP - b.mAP); d.mf.push(m.macroF1 - b.macroF1);
    d.fx.push(f1At(M, b.tau, { phrasings }).f1 - b.macroF1);
  }
  return d;
}
const cell = (xs) => `${sg(mean(xs))}±${(100 * sd(xs) / Math.sqrt(xs.length)).toFixed(1)} (${String(Math.round(100 * xs.filter((x) => x > 0).length / xs.length)).padStart(3)}%)`;
const which = process.argv[2] ?? 'all';
if (which === 'all' || which === 'params') {
  for (const tier of ['card', 'watch']) {
    console.log(`\n=== ${tier}: delta vs static baseline (mean ± se over folds, share of folds improved) ===`);
    console.log(`${'variant'.padEnd(28)} | split-half: Δcv            ΔF1@baseline τ   ΔmAP  | stream: Δcv              ΔF1@baseline τ   ΔmAP`);
    for (const [name, opts] of variants) {
      const s = evalSplit(tier, opts), t = evalStream(tier, opts);
      console.log(`${name.padEnd(28)} | ${cell(s.cv)}  ${cell(s.fx)}  ${sg(mean(s.ap))} | ${cell(t.cv)}  ${cell(t.fx)}  ${sg(mean(t.ap))}`);
    }
  }
}
if (which === 'all' || which === 'phrasing') {
  console.log('\n=== recommended setting per phrasing index ===');
  for (const tier of ['card', 'watch']) for (const ph of [[0], [1], [2]]) {
    const s = evalSplit(tier, {}, ph), t = evalStream(tier, {}, ph);
    console.log(`${tier.padEnd(6)} phrasing ${ph[0]} | split-half Δcv ${cell(s.cv)} Δfixed ${cell(s.fx)} | stream Δcv ${cell(t.cv)} Δfixed ${cell(t.fx)}`);
  }
}
