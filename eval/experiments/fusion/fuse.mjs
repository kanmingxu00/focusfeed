/**
 * The fusion rule family the track converged on ("title-anchored votes").
 *
 *   t      = topic score of the title piece
 *   s_f    = topic score of supporting field f: one number per SOURCE (aggregate over the field's pieces),
 *            optionally moved onto the title's null scale:  s_f' = MU_T + (s_f − mu_f) · SD_T / sd_f
 *   vote_f = max(t, s_f')                      a field can only raise the score, never lower it
 *   score  = t + Σ_{i=1..K} a_i · (vote_(i) − t)   over the K largest votes (missing fields simply cast no vote)
 *
 * With a = (1/K, …, 1/K) this is "the mean of K slots, each filled with the best remaining vote or else the title".
 */
const max = (xs) => Math.max(...xs);
const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const topk = (xs, k) => [...xs].sort((a, b) => b - a).slice(0, k);

export const AGG = { first: (xs) => xs[0], max, mean: avg, top2: (xs) => avg(topk(xs, 2)), top3: (xs) => avg(topk(xs, 3)) };
const aggregate = (name, xs) => { const [agg, limit] = name.split('@'); return AGG[agg](limit ? xs.slice(0, Number(limit)) : xs); }; // "top3@8" = top-3 mean of the first 8 pieces

// Null statistics (mean, sd over video × unrelated-topic pairs) from fieldstats.mjs: 60 knowledge-base topics that are
// not evaluation topics × the dev videos, no labels. Stable to ±0.05 between video halves.
export const TITLE_NULL = { mean: -2.1, sd: 1.78 };
export const NULLS = {
  'desc.first': { mean: -2.14, sd: 1.75 }, 'desc.max': { mean: -1.02, sd: 1.62 }, 'desc.mean': { mean: -1.92, sd: 1.45 }, 'desc.top2': { mean: -1.54, sd: 1.5 },
  'tags.first': { mean: -1.84, sd: 1.86 }, 'chapters.first': { mean: -1.84, sd: 1.83 }, 'hashtags.first': { mean: -1.33, sd: 1.88 }, 'category.first': { mean: 0.44, sd: 2.01 },
  'comp.first': { mean: -2.29, sd: 1.81 },
  'comments.first': { mean: -1.9, sd: 1.64 }, 'comments.max': { mean: 0.75, sd: 1.27 }, 'comments.mean': { mean: -1.84, sd: 0.92 }, 'comments.top2': { mean: 0.39, sd: 1.14 }, 'comments.top3': { mean: 0.14, sd: 1.08 },
  'channel.first': { mean: -1.87, sd: 1.66 }, 'channel.max': { mean: 0.36, sd: 1.54 }, 'channel.mean': { mean: -1.92, sd: 1.14 }, 'channel.top2': { mean: 0, sd: 1.41 }, 'channel.top3': { mean: -0.26, sd: 1.35 },
  'transcript.first': { mean: -2.25, sd: 1.75 }, 'transcript.max': { mean: -0.96, sd: 1.54 }, 'transcript.mean': { mean: -2.15, sd: 1.38 }, 'transcript.top2': { mean: -1.32, sd: 1.46 }, 'transcript.top3': { mean: -1.61, sd: 1.41 },
};

/**
 * cfg.fields: { fieldName: aggName }   cfg.weights: a_1..a_K   cfg.norm: 'none' | 'shift' | 'scale'   cfg.cap: max total bonus
 * Returns { score, title, votes: [{ field, raw, value, bonus }] } — the votes are what a debug label would show.
 */
/** One value per supporting field the video has, on the title's null scale when cfg.norm asks for it. */
export function fieldValues(ev, cfg) {
  const out = [];
  for (const [field, aggName] of Object.entries(cfg.fields)) {
    const xs = ev[field];
    if (!xs?.length) continue; // missing field: no vote, no penalty
    const raw = aggregate(aggName, xs);
    const n = NULLS[`${field}.${aggName}`] ?? NULLS[`${field}.${aggName.split('@')[0]}`] ?? NULLS[`${field}.first`] ?? TITLE_NULL;
    const value = cfg.norm === 'scale' ? TITLE_NULL.mean + ((raw - n.mean) * TITLE_NULL.sd) / n.sd : cfg.norm === 'shift' ? raw - (n.mean - TITLE_NULL.mean) : raw;
    out.push({ field, raw, value });
  }
  return out;
}

export function fuse(ev, cfg) {
  const t = ev.title[0];
  const votes = fieldValues(ev, cfg).filter((v) => v.value > t).map((v) => ({ ...v, gap: v.value - t }));
  votes.sort((a, b) => b.gap - a.gap);
  let bonus = 0;
  cfg.weights.forEach((a, i) => { if (votes[i]) { votes[i].bonus = a * votes[i].gap; bonus += votes[i].bonus; } });
  bonus = Math.min(cfg.cap ?? Infinity, bonus);
  return { score: t + bonus, title: t, votes: votes.slice(0, cfg.weights.length) };
}
export const rule = (cfg) => (ev) => fuse(ev, cfg).score;
