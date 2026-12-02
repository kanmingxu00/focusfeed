/**
 * Every normalisation compared in this track, as ctx → (video, phrase) → number.
 * s = cosine(video text, anchor). "Topic side" statistics describe an anchor against background titles;
 * "video side" statistics describe a video text against a cohort of KB topic names.
 */
import { DIMS, dot } from '../../lib/embed.mjs';
import { MIN_STD, anchorScorer, combine, countAtLeast, quantile, simsTo, stats, topStats } from './common.mjs';

const memoOn = (obj, key, make) => (obj[key] ??= make());

// ---------- topic-side helpers ----------
const zRef = (s, a) => (s - a.ref.mu) / a.ref.sd;
const zKbx = (s, a) => (s - a.kbx.mu) / a.kbx.sd;
const zKb1 = (s, a) => (s - a.kb1.mu) / a.kb1.sd;
/** Nearest off-topic reference title, as in the baseline's contrast penalty. */
const nearestRefOff = (t, model) => memoOn(t, `near:${model.phrase}`, () => { let m = -1; for (const i of model.refOff) if (t.ref[i] > m) m = t.ref[i]; return m; });

/** Mean / sd of a KB topic name against a background, for every KB topic (used when competitors are z-scored too). */
function kbNameStats(ctx, background) {
  return memoOn(ctx.S, `kbNameStats:${background}`, () => {
    const { kbNames, ref, kbExamples } = ctx.S;
    const bg = background === 'ref' ? ref : kbExamples;
    // moments: mu_k = k·m, var_k = kᵀ M2 k − mu_k²  (exactly the statistics of k against every background title)
    const m = new Float64Array(DIMS), M2 = new Float64Array(DIMS * DIMS);
    for (let i = 0; i < bg.n; i++) {
      const o = i * DIMS;
      for (let d = 0; d < DIMS; d++) {
        const x = bg.flat[o + d];
        m[d] += x;
        for (let e = 0; e <= d; e++) M2[d * DIMS + e] += x * bg.flat[o + e];
      }
    }
    for (let d = 0; d < DIMS; d++) { m[d] /= bg.n; for (let e = 0; e <= d; e++) { M2[d * DIMS + e] /= bg.n; M2[e * DIMS + d] = M2[d * DIMS + e]; } }
    const mu = new Float32Array(kbNames.n), sd = new Float32Array(kbNames.n);
    for (let k = 0; k < kbNames.n; k++) {
      const o = k * DIMS;
      let a = 0, q = 0;
      for (let d = 0; d < DIMS; d++) {
        const x = kbNames.flat[o + d];
        a += x * m[d];
        let r = 0;
        for (let e = 0; e < DIMS; e++) r += M2[d * DIMS + e] * kbNames.flat[o + e];
        q += x * r;
      }
      mu[k] = a; sd[k] = Math.max(Math.sqrt(Math.max(0, q - a * a)), MIN_STD);
    }
    return { mu, sd };
  });
}

/** A video text's z-score against every KB topic name (competitors normalised on their own topic side). */
function kbZ(ctx, t, background) {
  return memoOn(t, `kbz:${background}`, () => {
    const { mu, sd } = kbNameStats(ctx, background);
    const out = new Float32Array(t.kbn.length);
    for (let k = 0; k < out.length; k++) out[k] = (t.kbn[k] - mu[k]) / sd[k];
    return out;
  });
}

// ---------- competing-label machinery ----------
/**
 * own      per-text topic score in `space` ('raw' cosine or 'z' = topic-side z-score against `background`)
 * rivals   every KB topic name that is not a neighbour of the user's topic, scored in the same space
 * rule     margin: own − mean of the top-K rivals (K = 1 → best rival)
 *          softmax: log-odds of the topic against the rivals at temperature T
 *          rank: −log(1 + number of rivals scoring above the topic)
 *          penalty: own − lambda·max(0, bestRival − own)   (the baseline's contrast, with KB rivals)
 *          tnorm: (own − mean rivals) / sd rivals   over the top-K rivals (K = Infinity → all)
 */
export function competing(ctx, { space = 'z', background = 'ref', rule = 'margin', rho = 0.5, K = 1, T = 1, lambda = 0.5, aliases = true, nameOnly = false } = {}) {
  const own = space === 'raw' ? (s) => s : background === 'ref' ? zRef : zKbx;
  return (video, phrase) => {
    const model = ctx.model(phrase);
    const mask = ctx.neighbours(model, rho, { aliases, nameOnly });
    let best = -Infinity;
    for (const t of ctx.texts(video)) {
      const mine = combine(model, (a) => own(dot(t.vec, a.vec), a));
      const rivals = space === 'raw' ? t.kbn : kbZ(ctx, t, background);
      let score;
      if (rule === 'rank') {
        let above = 0;
        for (let k = 0; k < rivals.length; k++) if (!mask[k] && rivals[k] > mine) above++;
        score = -Math.log(1 + above);
      } else if (rule === 'softmax') {
        let sum = 0;
        for (let k = 0; k < rivals.length; k++) if (!mask[k]) sum += Math.exp((rivals[k] - mine) / T);
        score = -Math.log(sum); // log-odds of the topic against all rivals, in units of T
      } else {
        const kept = [];
        for (let k = 0; k < rivals.length; k++) if (!mask[k]) kept.push(rivals[k]);
        kept.sort((x, y) => y - x);
        const top = Number.isFinite(K) ? kept.slice(0, K) : kept;
        const mu = top.reduce((x, y) => x + y, 0) / top.length;
        if (rule === 'margin') score = mine - mu;
        else if (rule === 'penalty') score = mine - lambda * Math.max(0, mu - mine);
        else if (rule === 'tnorm') { const sd = Math.sqrt(top.reduce((x, y) => x + (y - mu) ** 2, 0) / top.length); score = (mine - mu) / Math.max(sd, 1e-6); }
        else throw new Error(rule);
      }
      if (score > best) best = score;
    }
    return best;
  };
}

// ---------- the variants ----------
export const VARIANTS = {
  // A. raw
  'A1 raw cosine, name only': (ctx) => (video, phrase) => Math.max(...ctx.texts(video).map((t) => dot(t.vec, ctx.model(phrase).anchors[0].a.vec))),
  'A2 raw cosine': (ctx) => anchorScorer(ctx, (s) => s),

  // B. topic-side normalisation against background titles
  'B1 z ref123': (ctx) => anchorScorer(ctx, zRef),
  'B2 z ref123 + contrast 0.5 (= baseline)': (ctx) => anchorScorer(ctx, (s, a, t, model) => zRef(s, a) - (0.5 * Math.max(0, nearestRefOff(t, model) - s)) / a.ref.sd),
  'B3 z kb-examples 12k': (ctx) => anchorScorer(ctx, zKbx),
  'B4 z kb-examples 1.5k (1 per topic)': (ctx) => anchorScorer(ctx, zKb1),
  'B5 centre only (ref123)': (ctx) => anchorScorer(ctx, (s, a) => s - a.ref.mu),
  'B5b centre only (kb 12k)': (ctx) => anchorScorer(ctx, (s, a) => s - a.kbx.mu),
  'B6 scale only (ref123)': (ctx) => anchorScorer(ctx, (s, a) => s / a.ref.sd),
  'B7 robust z kb 12k (median, IQR)': (ctx) => anchorScorer(ctx, (s, a) => { const q = a.kbxSorted; return (s - quantile(q, 0.5)) / Math.max((quantile(q, 0.75) - quantile(q, 0.25)) / 1.349, MIN_STD); }),
  'B8 tail kb 12k: (s−q99)/(q99.9−q99)': (ctx) => anchorScorer(ctx, (s, a) => { const q = a.kbxSorted; return (s - quantile(q, 0.99)) / Math.max(quantile(q, 0.999) - quantile(q, 0.99), 0.01); }),
  'B8b tail kb 12k: (s−q95)/(q99.5−q95)': (ctx) => anchorScorer(ctx, (s, a) => { const q = a.kbxSorted; return (s - quantile(q, 0.95)) / Math.max(quantile(q, 0.995) - quantile(q, 0.95), 0.01); }),
  'B8c tail kb 12k: (s−q50)/(q99−q50)': (ctx) => anchorScorer(ctx, (s, a) => { const q = a.kbxSorted; return (s - quantile(q, 0.5)) / Math.max(quantile(q, 0.99) - quantile(q, 0.5), 0.01); }),
  'B9 z kb 12k + contrast 0.5 (ref titles)': (ctx) => anchorScorer(ctx, (s, a, t, model) => zKbx(s, a) - (0.5 * Math.max(0, nearestRefOff(t, model) - s)) / a.kbx.sd),

  // C. percentile / rank on the topic side
  'C1 percentile vs kb 12k (−log10 tail share)': (ctx) => anchorScorer(ctx, (s, a) => -Math.log10((countAtLeast(a.kbxSorted, s) + 1) / (a.kbxSorted.length + 1))),
  'C2 percentile vs ref123': (ctx) => anchorScorer(ctx, (s, a) => { const sorted = memoOn(a, 'refSorted', () => Float32Array.from(a.refSims).sort()); return -Math.log10((countAtLeast(sorted, s) + 1) / (sorted.length + 1)); }),

  // D. video-side normalisation against a cohort of KB topic names
  'D1 z video-side only (kb names)': (ctx) => anchorScorer(ctx, (s, a, t) => (s - t.kbnStats.mu) / t.kbnStats.sd),
  'D2 S-norm (z ref + z video)/2': (ctx) => anchorScorer(ctx, (s, a, t) => 0.5 * (zRef(s, a) + (s - t.kbnStats.mu) / t.kbnStats.sd)),
  'D2b S-norm (z kb12k + z video)/2': (ctx) => anchorScorer(ctx, (s, a, t) => 0.5 * (zKbx(s, a) + (s - t.kbnStats.mu) / t.kbnStats.sd)),
  'D3 AS-norm top-200 both sides': (ctx) => anchorScorer(ctx, (s, a, t) => {
    const ts = memoOn(a, 'kbxTop200', () => topStats(a.kbxSims, 200)), vs = memoOn(t, 'kbnTop200', () => topStats(t.kbn, 200, 0.01));
    return 0.5 * ((s - ts.mu) / ts.sd + (s - vs.mu) / vs.sd);
  }),
  'D3b AS-norm top-50 both sides': (ctx) => anchorScorer(ctx, (s, a, t) => {
    const ts = memoOn(a, 'kbxTop50', () => topStats(a.kbxSims, 50, 0.01)), vs = memoOn(t, 'kbnTop50', () => topStats(t.kbn, 50, 0.01));
    return 0.5 * ((s - ts.mu) / ts.sd + (s - vs.mu) / vs.sd);
  }),
  'D4 CSLS K=10 (2s − r_topic − r_video)': (ctx) => anchorScorer(ctx, (s, a, t) => {
    const rt = memoOn(a, 'kbxTop10', () => topStats(a.kbxSims, 10).mu), rv = memoOn(t, 'kbnTop10', () => topStats(t.kbn, 10).mu);
    return 2 * s - rt - rv;
  }),
  'D5 double centring (s − mu_topic − mu_video)': (ctx) => anchorScorer(ctx, (s, a, t) => s - a.ref.mu - t.kbnStats.mu),
  'D6 ZT-norm: z ref, then z over KB topics per video': (ctx) => competing(ctx, { space: 'z', background: 'ref', rule: 'tnorm', rho: 2, K: Infinity }),
  'D6b ZT-norm (kb12k)': (ctx) => competing(ctx, { space: 'z', background: 'kbx', rule: 'tnorm', rho: 2, K: Infinity }),

  // E. competing labels: KB topic names as rivals, neighbours of the user's topic (affinity ≥ rho) excluded
  'E1 raw margin vs best rival, rho .5': (ctx) => competing(ctx, { space: 'raw', rule: 'margin', rho: 0.5 }),
  'E2 z margin vs best rival, no exclusion': (ctx) => competing(ctx, { rule: 'margin', rho: 2 }),
  'E2 z margin vs best rival, rho .7': (ctx) => competing(ctx, { rule: 'margin', rho: 0.7 }),
  'E2 z margin vs best rival, rho .6': (ctx) => competing(ctx, { rule: 'margin', rho: 0.6 }),
  'E2 z margin vs best rival, rho .5': (ctx) => competing(ctx, { rule: 'margin', rho: 0.5 }),
  'E2 z margin vs best rival, rho .4': (ctx) => competing(ctx, { rule: 'margin', rho: 0.4 }),
  'E3 z margin vs mean top-5 rivals, rho .5': (ctx) => competing(ctx, { rule: 'margin', rho: 0.5, K: 5 }),
  'E4 z softmax T=1, rho .5': (ctx) => competing(ctx, { rule: 'softmax', rho: 0.5, T: 1 }),
  'E4 z softmax T=0.5, rho .5': (ctx) => competing(ctx, { rule: 'softmax', rho: 0.5, T: 0.5 }),
  'E4 raw softmax T=0.05, rho .5': (ctx) => competing(ctx, { space: 'raw', rule: 'softmax', rho: 0.5, T: 0.05 }),
  'E5 z rank among rivals, rho .5': (ctx) => competing(ctx, { rule: 'rank', rho: 0.5 }),
  'E5 raw rank among rivals, rho .5': (ctx) => competing(ctx, { space: 'raw', rule: 'rank', rho: 0.5 }),
  'E6 z − 0.5·max(0, best rival − z), rho .5': (ctx) => competing(ctx, { rule: 'penalty', rho: 0.5, lambda: 0.5 }),
  'E6 z − 0.5·max(0, best rival − z), rho .4': (ctx) => competing(ctx, { rule: 'penalty', rho: 0.4, lambda: 0.5 }),
  'E6 z − 1.0·max(0, best rival − z), rho .5': (ctx) => competing(ctx, { rule: 'penalty', rho: 0.5, lambda: 1 }),
  'E6 z − 0.25·max(0, best rival − z), rho .5': (ctx) => competing(ctx, { rule: 'penalty', rho: 0.5, lambda: 0.25 }),
  'E7 T-norm vs top-50 rivals, rho .5': (ctx) => competing(ctx, { rule: 'tnorm', rho: 0.5, K: 50 }),

  // O. online (uses the unlabeled evaluation videos as the background; not available on a cold start)
  'O1 online: z vs the evaluation videos': (ctx) => {
    const all = ctx.allTexts();
    const st = (a) => memoOn(a, `online:${ctx.tier}`, () => stats(all.map((t) => dot(t.vec, a.vec))));
    return anchorScorer(ctx, (s, a) => (s - st(a).mu) / st(a).sd);
  },
};
export { simsTo };
