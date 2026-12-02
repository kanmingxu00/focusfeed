/**
 * Fusion rules. Each rule maps the evidence of one (video, topic) — { field: number[] } — to one score.
 * `support(ev, set)` reduces every supporting field to one number (max over its pieces) and returns
 * only the fields the video actually has, so a missing field is simply absent from the list.
 */
import { avg, clamp, max, topk } from './lib.mjs';

export const SETS = {
  bare: ['desc', 'tags', 'chapters', 'hashtags'],               // each field embedded on its own
  prefixed: ['tdesc', 'ttags', 'tchapters', 'hashtags'],        // "title. field" (the title contextualises the field)
  comp: ['comp'],                                               // the baseline's single early-fusion text
};

export const fieldAgg = { max, mean: avg, top2: (xs) => avg(topk(xs, 2)), top3: (xs) => avg(topk(xs, 3)), first: (xs) => xs[0] };

export function support(ev, fields, agg = max, aggOf = {}) {
  const out = [];
  for (const f of fields) if (ev[f]?.length) out.push((aggOf[f] ?? agg)(ev[f]));
  return out;
}

const sigmoid = (x) => 1 / (1 + Math.exp(-x));

export const RULES = {
  title: () => (t) => t,
  max: () => (t, S) => Math.max(t, ...S),
  mean: () => (t, S) => avg([t, ...S]),
  top2: () => (t, S) => avg(topk([t, ...S], 2)),
  top3: () => (t, S) => avg(topk([t, ...S], 3)),
  second: () => (t, S) => (S.length ? topk([t, ...S], 2)[1] : t),
  /** title plus a bounded bonus from the best supporting field */
  anchorMax: ({ w = 1, cap = Infinity } = {}) => (t, S) => (S.length ? t + Math.min(cap, w * Math.max(0, Math.max(...S) - t)) : t),
  /** title plus a bounded bonus from the mean of the two best supporting fields (two fields must agree) */
  anchorTop2: ({ w = 1, cap = Infinity } = {}) => (t, S) => (S.length ? t + Math.min(cap, w * Math.max(0, avg(topk(S, 2)) - t)) : t),
  /** title shrunk towards the mean of the supporting fields, both directions, bounded */
  anchorMean: ({ w = 0.5, up = Infinity, down = up } = {}) => (t, S) => (S.length ? t + clamp(w * (avg(S) - t), -down, up) : t),
  /** asymmetric: support can raise by up to `up` and lower by up to `down` */
  anchorTop2Sym: ({ w = 0.5, up = Infinity, down = up } = {}) => (t, S) => (S.length ? t + clamp(w * (avg(topk(S, 2)) - t), -down, up) : t),
  /** noisy-OR over pieces: p = σ((z − mu)/T), P = 1 − Π(1 − p); returned on the z scale. pcap bounds supporting fields. */
  noisyOr: ({ mu = 3, T = 1, pcap = 1 } = {}) => (t, S) => {
    let q = 1 - sigmoid((t - mu) / T);
    for (const s of S) q *= 1 - Math.min(pcap, sigmoid((s - mu) / T));
    const P = clamp(1 - q, 1e-9, 1 - 1e-9);
    return mu + T * Math.log(P / (1 - P));
  },
  /** log-sum-exp (soft max) minus the count inflation: T·log(mean(exp(z/T))) */
  softmean: ({ T = 1 } = {}) => (t, S) => { const xs = [t, ...S]; const m = Math.max(...xs); return m + T * Math.log(avg(xs.map((x) => Math.exp((x - m) / T)))); },
};

/** Builds ev → score from a rule name, its parameters and the supporting field set. */
export function makeRule(name, params = {}, fields = SETS.bare, agg = max, aggOf = {}) {
  const f = RULES[name](params);
  return (ev) => f(ev.title[0], support(ev, fields, agg, aggOf));
}
