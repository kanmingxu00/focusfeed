// Second round: variations around CSLS, and the online variants with a prior-shift simulation.
// Usage: node eval/experiments/calibration/round2.mjs [regex]
import { DIMS, dot } from '../../lib/embed.mjs';
import { anchorScorer, buildContext, quantile, simsTo, stats, topStats, MIN_STD } from './common.mjs';
import { HEADER, data, evaluate, makeArgs, paired, row } from './evalkit.mjs';
import { VARIANTS } from './variants.mjs';

const memo = (obj, key, make) => (obj[key] ??= make());
const rT = (a, K = 10, bg = 'kbxSims') => memo(a, `rT:${bg}:${K}`, () => topStats(a[bg], K, 0).mu);
const rV = (t, K = 10) => memo(t, `rV:${K}`, () => topStats(t.kbn, K, 0).mu);
const topMean = (xs, K) => { const s = Float32Array.from(xs).sort(); let sum = 0; const n = Math.min(K, s.length); for (let i = 0; i < n; i++) sum += s[s.length - 1 - i]; return sum / n; };

// deterministic pseudo-random subset of KB topic indices
function subset(n, size, seed = 7) { let x = seed; const idx = Array.from({ length: n }, (_, i) => i); for (let i = n - 1; i > 0; i--) { x = (x * 1103515245 + 12345) & 0x7fffffff; const j = x % (i + 1); [idx[i], idx[j]] = [idx[j], idx[i]]; } return idx.slice(0, size); }
const quant8 = (packed) => { const flat = new Float32Array(packed.flat.length); for (let i = 0; i < flat.length; i++) flat[i] = Math.max(-127, Math.min(127, Math.round(packed.flat[i] * 127 / 0.25))) * 0.25 / 127; return { flat, n: packed.n }; }; // int8 with range ±0.25 (components of unit 384-d vectors are small)

const topicOfPhrase = new Map(data.topics.flatMap((t) => t.phrasings.map((p) => [p, t.key])));

function build(ctx) {
  const S = ctx.S;
  const all = ctx.allTexts();
  const V = {};
  V['baseline (z ref + contrast)'] = VARIANTS['B2 z ref123 + contrast 0.5 (= baseline)'](ctx);
  V['raw cosine'] = anchorScorer(ctx, (s) => s);
  V['CSLS: s − ½rT − ½rV (K=10, kb 12k titles / kb names)'] = anchorScorer(ctx, (s, a, t) => s - 0.5 * rT(a) - 0.5 * rV(t));

  // R1 ratio forms
  V['R1 s / rT'] = anchorScorer(ctx, (s, a) => s / rT(a));
  V['R1 (s − mu)/(rT − mu)'] = anchorScorer(ctx, (s, a) => (s - a.kbx.mu) / (rT(a) - a.kbx.mu));
  V['R1 s / rV'] = anchorScorer(ctx, (s, a, t) => s / rV(t));
  V['R1 s / sqrt(rT·rV)'] = anchorScorer(ctx, (s, a, t) => s / Math.sqrt(rT(a) * rV(t)));
  V['R1 s / ((rT + rV)/2)'] = anchorScorer(ctx, (s, a, t) => s / (0.5 * (rT(a) + rV(t))));

  // R2 exclude the user's topic's KB neighbours from the video-side cohort
  for (const rho of [0.7, 0.6, 0.5, 0.4]) {
    V[`R2 CSLS, rV without neighbours (rho ${rho})`] = (video, phrase) => {
      const model = ctx.model(phrase), mask = ctx.neighbours(model, rho);
      let best = -Infinity;
      for (const t of ctx.texts(video)) {
        const r = memo(t, `rVx:${phrase}:${rho}`, () => topMean(Array.from(t.kbn).filter((_, k) => !mask[k]), 10));
        let name = -Infinity, term = -Infinity;
        for (const an of model.anchors) { const sc = dot(t.vec, an.a.vec) - 0.5 * rT(an.a) - 0.5 * r; if (an.kind === 'name') name = Math.max(name, sc); else term = Math.max(term, sc); }
        best = Math.max(best, Number.isFinite(term) ? Math.max(name, 0.6 * term + 0.4 * name) : name);
      }
      return best;
    };
  }

  // R3 smaller cohorts / cheaper backgrounds
  for (const [size, K] of [[500, 3], [500, 5], [200, 2], [100, 1]]) {
    const idx = subset(S.kb.length, size);
    V[`R3 CSLS, video cohort = ${size} KB names (K=${K}), rT from kb1 K=10`] = anchorScorer(ctx, (s, a, t) => s - 0.5 * rT(a, 10, 'kb1Sims') - 0.5 * memo(t, `rVs:${size}:${K}`, () => topMean(idx.map((k) => t.kbn[k]), K)));
  }
  V['R3 CSLS, rT from kb1 (1.5k titles) K=10'] = anchorScorer(ctx, (s, a, t) => s - 0.5 * rT(a, 10, 'kb1Sims') - 0.5 * rV(t));
  V['R3 CSLS, rT from kb1 K=5'] = anchorScorer(ctx, (s, a, t) => s - 0.5 * rT(a, 5, 'kb1Sims') - 0.5 * rV(t));
  V['R3 CSLS, rT from ref123 K=3'] = anchorScorer(ctx, (s, a, t) => s - 0.5 * rT(a, 3, 'refSims') - 0.5 * rV(t));
  V['R3 CSLS, rT from ref123 K=5'] = anchorScorer(ctx, (s, a, t) => s - 0.5 * rT(a, 5, 'refSims') - 0.5 * rV(t));
  V['R3 CSLS, both from kb names K=10'] = anchorScorer(ctx, (s, a, t) => s - 0.5 * rT(a, 10, 'kbn') - 0.5 * rV(t));
  {
    const q1 = quant8(S.kbFirstExample), qn = quant8(S.kbNames);
    V['R6 CSLS kb1 + kb names, cohorts quantised to int8'] = anchorScorer(ctx, (s, a, t) => s - 0.5 * memo(a, 'rTq', () => topStats(simsTo(a.vec, q1), 10, 0).mu) - 0.5 * memo(t, 'rVq', () => topStats(simsTo(t.vec, qn), 10, 0).mu));
  }

  // R4 CSLS on top of the topic-side z-score; R5 CSLS plus the baseline's contrast penalty
  V['R4 z-CSLS: z − ½·z(rT) − ½·rV/sd'] = anchorScorer(ctx, (s, a, t) => (s - a.ref.mu) / a.ref.sd - 0.5 * (rT(a) - a.ref.mu) / a.ref.sd - 0.5 * (rV(t) - a.ref.mu) / a.ref.sd);
  V['R4 CSLS / sd_ref'] = anchorScorer(ctx, (s, a, t) => (s - 0.5 * rT(a) - 0.5 * rV(t)) / a.ref.sd);
  V['R5 CSLS − 0.5·max(0, nearest off-topic ref title − s)'] = anchorScorer(ctx, (s, a, t, model) => { const near = memo(t, `near:${model.phrase}`, () => { let m = -1; for (const i of model.refOff) if (t.ref[i] > m) m = t.ref[i]; return m; }); return s - 0.5 * rT(a) - 0.5 * rV(t) - 0.5 * Math.max(0, near - s); });

  // R7 online variants: statistics over the unlabeled evaluation texts of this tier
  const on = (a) => memo(a, 'onSims', () => Float32Array.from(all.map((t) => dot(t.vec, a.vec))));
  const onSt = (a) => memo(a, 'onStats', () => stats(Array.from(on(a))));
  V['R7 online z'] = anchorScorer(ctx, (s, a) => (s - onSt(a).mu) / onSt(a).sd);
  V['R7 online centre only'] = anchorScorer(ctx, (s, a) => s - onSt(a).mu);
  V['R7 online scale only (s / sd)'] = anchorScorer(ctx, (s, a) => s / onSt(a).sd);
  V['R7 online, mean from ref123, sd online'] = anchorScorer(ctx, (s, a) => (s - a.ref.mu) / onSt(a).sd);
  V['R7 online robust z (median, IQR)'] = anchorScorer(ctx, (s, a) => { const q = memo(a, 'onSorted', () => Float32Array.from(on(a)).sort()); return (s - quantile(q, 0.5)) / Math.max((quantile(q, 0.75) - quantile(q, 0.25)) / 1.349, MIN_STD); });
  V['R7 online robust z (median, lower-half spread)'] = anchorScorer(ctx, (s, a) => { const q = memo(a, 'onSorted', () => Float32Array.from(on(a)).sort()); return (s - quantile(q, 0.5)) / Math.max((quantile(q, 0.5) - quantile(q, 0.1)) / 1.2816, MIN_STD); });
  V['R7 online tail: (s − q50)/(q95 − q50)'] = anchorScorer(ctx, (s, a) => { const q = memo(a, 'onSorted', () => Float32Array.from(on(a)).sort()); return (s - quantile(q, 0.5)) / Math.max(quantile(q, 0.95) - quantile(q, 0.5), 0.02); });
  V['R7 online CSLS: rT = top-10 of the feed, rV static'] = anchorScorer(ctx, (s, a, t) => s - 0.5 * memo(a, 'onTop10', () => topStats(on(a), 10, 0).mu) - 0.5 * rV(t));
  V['R7 online CSLS: rT = top-5% of the feed, rV static'] = anchorScorer(ctx, (s, a, t) => s - 0.5 * memo(a, 'onTop5p', () => topStats(on(a), Math.round(all.length * 0.05), 0).mu) - 0.5 * rV(t));
  V['R7 CSLS then online z'] = (() => {
    const csls = (s, a, t) => s - 0.5 * rT(a) - 0.5 * rV(t);
    const st = (a) => memo(a, 'onCsls', () => stats(all.map((t) => csls(dot(t.vec, a.vec), a, t)), 0.01));
    return anchorScorer(ctx, (s, a, t) => (csls(s, a, t) - st(a).mu) / st(a).sd);
  })();
  V['R7 pooled z: ref123 + feed'] = anchorScorer(ctx, (s, a) => { const st = memo(a, 'pooled', () => stats([...a.refSims, ...on(a)])); return (s - st.mu) / st.sd; });

  // R8 prior-shift simulation for online z: re-weight the feed so that a share p of it is on-topic (labels used ONLY to build the simulated feed)
  for (const p of [0, 0.02, 0.2, 0.4, 0.6]) {
    V[`R8 online z, simulated feed with ${p * 100}% on-topic`] = (video, phrase) => {
      const key = topicOfPhrase.get(phrase), model = ctx.model(phrase);
      const st = (a) => memo(a, `sim:${key}:${p}`, () => {
        let sw = 0, sx = 0, sxx = 0;
        const pos = ctx.videos.filter((v) => v.labels?.[key] === 'yes'), neg = ctx.videos.filter((v) => v.labels?.[key] !== 'yes');
        const w = p === 0 ? 0 : (p * neg.length) / ((1 - p) * pos.length);
        for (const [group, weight] of [[pos, w], [neg, 1]]) for (const v of group) for (const t of ctx.texts(v)) { const x = dot(t.vec, a.vec); sw += weight; sx += weight * x; sxx += weight * x * x; }
        const mu = sx / sw;
        return { mu, sd: Math.max(Math.sqrt(sxx / sw - mu * mu), MIN_STD) };
      });
      let best = -Infinity;
      for (const t of ctx.texts(video)) {
        let name = -Infinity, term = -Infinity;
        for (const an of model.anchors) { const sc = (dot(t.vec, an.a.vec) - st(an.a).mu) / st(an.a).sd; if (an.kind === 'name') name = Math.max(name, sc); else term = Math.max(term, sc); }
        best = Math.max(best, Number.isFinite(term) ? Math.max(name, 0.6 * term + 0.4 * name) : name);
      }
      return best;
    };
  }
  return V;
}

const filter = process.argv[2] ? new RegExp(process.argv[2]) : null;
for (const tier of ['card', 'watch']) {
  const ctx = await buildContext(makeArgs(tier));
  const V = build(ctx);
  console.log(`\n--- ${tier} ---\n${HEADER}   | vs baseline: Δsplit  win%`);
  let base = null;
  for (const [name, scorer] of Object.entries(V)) {
    if (filter && !filter.test(name) && !name.startsWith('baseline')) continue;
    const r = evaluate(scorer);
    base ??= r;
    const p = paired(r, base);
    console.log(`${row(name.slice(0, 50), r)}   |  ${(p.diff * 100).toFixed(1).padStart(5)}  ${(p.winShare * 100).toFixed(0).padStart(3)}%`);
  }
}
