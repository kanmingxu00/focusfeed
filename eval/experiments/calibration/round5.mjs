// Fifth round: ablations around the final static configuration (kb1 titles K=10, kb names K=10, W=0.5).
import { dot } from '../../lib/embed.mjs';
import { anchorScorer, buildContext, combine, topStats } from './common.mjs';
import { HEADER, evaluate, makeArgs, paired, row } from './evalkit.mjs';
import { VARIANTS } from './variants.mjs';

const memo = (obj, key, make) => (obj[key] ??= make());
const topMean = (xs, K) => { const s = Float32Array.from(xs).sort(); let sum = 0; const n = Math.min(K, s.length); for (let i = 0; i < n; i++) sum += s[s.length - 1 - i]; return sum / n; };
const rV = (t, K = 10) => memo(t, `rV:${K}`, () => topStats(t.kbn, K, 0).mu);
const rT = (a, K = 10) => memo(a, `rT1:${K}`, () => topStats(a.kb1Sims, K, 0).mu);

for (const tier of ['card', 'watch']) {
  const ctx = await buildContext(makeArgs(tier));
  const S = ctx.S;
  const aliasSims = (a) => memo(a, 'aliasSims', () => S.kbAliases.flatMap((list) => list.map((v) => dot(a.vec, v))));
  const V = {
    'baseline (z ref + contrast)': VARIANTS['B2 z ref123 + contrast 0.5 (= baseline)'](ctx),
    'FINAL static: s − ½·ceil − ½·crowd': anchorScorer(ctx, (s, a, t) => s - 0.5 * rT(a) - 0.5 * rV(t)),
    'no ceiling term (video side only)': anchorScorer(ctx, (s, a, t) => s - 0.5 * rV(t)),
    'no crowd term (topic side only)': anchorScorer(ctx, (s, a) => s - 0.5 * rT(a)),
    'W = 0.25 both': anchorScorer(ctx, (s, a, t) => s - 0.25 * rT(a) - 0.25 * rV(t)),
    'W = 0.75 both': anchorScorer(ctx, (s, a, t) => s - 0.75 * rT(a) - 0.75 * rV(t)),
    'W = 1 both': anchorScorer(ctx, (s, a, t) => s - rT(a) - rV(t)),
    'K = 5 both': anchorScorer(ctx, (s, a, t) => s - 0.5 * rT(a, 5) - 0.5 * rV(t, 5)),
    'K = 20 both': anchorScorer(ctx, (s, a, t) => s - 0.5 * rT(a, 20) - 0.5 * rV(t, 20)),
    'K = 40 both': anchorScorer(ctx, (s, a, t) => s - 0.5 * rT(a, 40) - 0.5 * rV(t, 40)),
    'ceiling over kb1 titles ∪ KB names': anchorScorer(ctx, (s, a, t) => s - 0.5 * memo(a, 'c1', () => topMean([...a.kb1Sims, ...a.kbn], 10)) - 0.5 * rV(t)),
    'ceiling over kb1 titles ∪ names ∪ aliases': anchorScorer(ctx, (s, a, t) => s - 0.5 * memo(a, 'c2', () => topMean([...a.kb1Sims, ...a.kbn, ...aliasSims(a)], 10)) - 0.5 * rV(t)),
    'ceiling over all 12k KB titles': anchorScorer(ctx, (s, a, t) => s - 0.5 * memo(a, 'c3', () => topMean(a.kbxSims, 10)) - 0.5 * rV(t)),
    'crowd over KB names ∪ aliases (8.5k)': anchorScorer(ctx, (s, a, t) => s - 0.5 * rT(a) - 0.5 * memo(t, 'cr2', () => topMean([...t.kbn, ...S.kbAliases.flatMap((list) => list.map((v) => dot(t.vec, v)))], 10))),
    'FINAL + baseline z in place of s (z-space CSLS)': anchorScorer(ctx, (s, a, t) => (s - 0.5 * rT(a) - 0.5 * rV(t)) / a.ref.sd),
  };
  for (const rho of [0.7, 0.6, 0.5]) {
    V[`FINAL, crowd without the topic's KB neighbours (rho ${rho})`] = (video, phrase) => {
      const model = ctx.model(phrase), mask = ctx.neighbours(model, rho);
      let best = -Infinity;
      for (const t of ctx.texts(video)) {
        const r = memo(t, `rVx:${phrase}:${rho}`, () => topMean(Array.from(t.kbn).filter((_, k) => !mask[k]), 10));
        best = Math.max(best, combine(model, (a) => dot(t.vec, a.vec) - 0.5 * rT(a)) - 0.5 * r);
      }
      return best;
    };
  }
  console.log(`\n--- ${tier} ---\n${HEADER}   | vs baseline: Δsplit  win%`);
  let base = null;
  for (const [name, scorer] of Object.entries(V)) {
    const r = evaluate(scorer);
    base ??= r;
    const p = paired(r, base);
    console.log(`${row(name.slice(0, 50), r)}   |  ${(p.diff * 100).toFixed(1).padStart(5)}  ${(p.winShare * 100).toFixed(0).padStart(3)}%`);
  }
}
