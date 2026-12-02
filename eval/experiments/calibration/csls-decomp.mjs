// Decomposes CSLS: which side matters, how K matters, which background / cohort.
// score = s − alpha·r_topic(Kt) − beta·r_video(Kv)   (CSLS is alpha = beta = 0.5, up to a factor 2)
import { anchorScorer, buildContext, topStats } from './common.mjs';
import { HEADER, evaluate, makeArgs, row } from './evalkit.mjs';

const memo = (obj, key, make) => (obj[key] ??= make());
const rT = (a, K, bg = 'kbxSims') => memo(a, `rT:${bg}:${K}`, () => topStats(a[bg], K, 0).mu);
const rV = (t, K) => memo(t, `rV:${K}`, () => topStats(t.kbn, K, 0).mu);

const grid = [];
for (const [alpha, beta] of [[0, 0], [0.5, 0], [1, 0], [0, 0.5], [0, 1], [0.5, 0.5], [1, 1], [0.5, 1], [1, 0.5]]) grid.push({ alpha, beta, Kt: 10, Kv: 10 });
for (const K of [1, 3, 5, 20, 50, 200]) grid.push({ alpha: 0.5, beta: 0.5, Kt: K, Kv: K });
for (const Kt of [3, 30, 100]) grid.push({ alpha: 0.5, beta: 0.5, Kt, Kv: 10 });
for (const Kv of [3, 30, 100]) grid.push({ alpha: 0.5, beta: 0.5, Kt: 10, Kv });
grid.push({ alpha: 0.5, beta: 0.5, Kt: 10, Kv: 10, bg: 'kb1Sims' }, { alpha: 0.5, beta: 0.5, Kt: 3, Kv: 10, bg: 'refSims' }, { alpha: 0.5, beta: 0.5, Kt: 10, Kv: 10, bg: 'kbn' });

for (const tier of ['card', 'watch']) {
  const ctx = await buildContext(makeArgs(tier));
  console.log(`\n--- ${tier} ---\n${HEADER}`);
  for (const g of grid) {
    const { alpha, beta, Kt, Kv, bg = 'kbxSims' } = g;
    const r = evaluate(anchorScorer(ctx, (s, a, t) => s - alpha * rT(a, Kt, bg) - beta * rV(t, Kv)));
    console.log(row(`s − ${alpha}·rT(K=${Kt}${bg === 'kbxSims' ? '' : `,${bg}`}) − ${beta}·rV(K=${Kv})`, r));
  }
}
