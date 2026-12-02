// Third round: the "online ceiling" (topic-side r_T measured on titles the user has actually seen), its failure modes,
// and a prior-shift simulation. Labels are used ONLY to build simulated feeds (how much of the feed is on-topic).
// Usage: node eval/experiments/calibration/round3.mjs
import { dot } from '../../lib/embed.mjs';
import { anchorScorer, buildContext, combine, topStats } from './common.mjs';
import { HEADER, data, evaluate, makeArgs, paired, row } from './evalkit.mjs';
import { VARIANTS } from './variants.mjs';

const memo = (obj, key, make) => (obj[key] ??= make());
const rV = (t, K = 10) => memo(t, `rV:${K}`, () => topStats(t.kbn, K, 0).mu);
const topMean = (xs, K) => { const s = Float32Array.from(xs).sort(); let sum = 0; const n = Math.min(K, s.length); for (let i = 0; i < n; i++) sum += s[s.length - 1 - i]; return sum / n; };
const topicOfPhrase = new Map(data.topics.flatMap((t) => t.phrasings.map((p) => [p, t.key])));

function build(ctx, cardCtx) {
  const V = {};
  const staticRT = (a) => memo(a, 'rT:kb1:10', () => topStats(a.kb1Sims, 10, 0).mu);
  V['baseline (z ref + contrast)'] = VARIANTS['B2 z ref123 + contrast 0.5 (= baseline)'](ctx);
  V['static CSLS (kb1 titles K=10, kb names K=10)'] = anchorScorer(ctx, (s, a, t) => s - 0.5 * staticRT(a) - 0.5 * rV(t));

  // the feed as the product would see it: one text per video. `feedTexts` = this tier's texts; `cardFeed` = card texts only.
  const tierFeed = ctx.videos.map((v) => ({ v, vecs: ctx.texts(v).map((t) => t.vec) }));
  const cardFeed = ctx.videos.map((v) => ({ v, vecs: cardCtx.texts(v).map((t) => t.vec) }));
  const feedSims = (a, feed, tag) => memo(a, `feed:${tag}`, () => feed.map(({ vecs }) => Math.max(...vecs.map((x) => dot(x, a.vec))))); // one similarity per video

  const online = ({ feed = tierFeed, tag = 'tier', K = 10, union = true, loo = false, floor = false }) => (video, phrase) => {
    const model = ctx.model(phrase);
    const idx = ctx.videos.indexOf(video);
    const r = (a) => {
      const sims = feedSims(a, feed, tag);
      if (!loo) return memo(a, `on:${tag}:${K}:${union}:${floor}`, () => (floor ? Math.max(staticRT(a), topMean(sims, K)) : topMean(union ? [...sims, ...a.kb1Sims] : sims, K)));
      const rest = sims.filter((_, i) => i !== idx);
      return floor ? Math.max(staticRT(a), topMean(rest, K)) : topMean(union ? [...rest, ...a.kb1Sims] : rest, K);
    };
    let best = -Infinity;
    for (const t of ctx.texts(video)) best = Math.max(best, combine(model, (a) => dot(t.vec, a.vec) - 0.5 * r(a) - 0.5 * rV(t)));
    return best;
  };
  V['online ceiling: rT = top-10 of feed only'] = online({ union: false });
  V['online ceiling: rT = top-10 of feed ∪ kb1 titles'] = online({});
  V['online ceiling: max(static rT, feed top-10)'] = online({ floor: true });
  V['online ceiling, leave the scored video out'] = online({ loo: true });
  V['online ceiling K=5'] = online({ K: 5 });
  V['online ceiling K=20'] = online({ K: 20 });
  if (ctx.tier !== 'card') V['online ceiling, feed = card texts only'] = online({ feed: cardFeed, tag: 'card' });

  // prior shift: a feed with n on-topic videos for the topic being scored (all its negatives stay)
  for (const n of [0, 1, 3, 6]) {
    V[`online-sim: only ${n} on-topic videos in the feed (∪ kb1)`] = (video, phrase) => {
      const key = topicOfPhrase.get(phrase), model = ctx.model(phrase);
      const r = (a) => memo(a, `sim:${key}:${n}`, () => {
        const sims = feedSims(a, tierFeed, 'tier');
        const pos = [], neg = [];
        ctx.videos.forEach((v, i) => (v.labels?.[key] === 'yes' ? pos : neg).push(sims[i]));
        // keep every (len/n)-th positive in corpus order: a deterministic, unbiased thinning
        const kept = n === 0 ? [] : pos.filter((_, i) => Math.floor((i * n) / pos.length) !== Math.floor(((i - 1) * n) / pos.length));
        return topMean([...neg, ...kept, ...a.kb1Sims], 10);
      });
      let best = -Infinity;
      for (const t of ctx.texts(video)) best = Math.max(best, combine(model, (a) => dot(t.vec, a.vec) - 0.5 * r(a) - 0.5 * rV(t)));
      return best;
    };
  }
  // prior shift the other way: a feed dominated by the topic (negatives thinned to 1 in 5 → on-topic share ≈ 25–30%)
  V['online-sim: negatives thinned to 1 in 5 (feed ≈ 27% on-topic)'] = (video, phrase) => {
    const key = topicOfPhrase.get(phrase), model = ctx.model(phrase);
    const r = (a) => memo(a, `simhi:${key}`, () => {
      const sims = feedSims(a, tierFeed, 'tier');
      let j = 0;
      return topMean([...sims.filter((_, i) => ctx.videos[i].labels?.[key] === 'yes' || j++ % 5 === 0), ...a.kb1Sims], 10);
    });
    let best = -Infinity;
    for (const t of ctx.texts(video)) best = Math.max(best, combine(model, (a) => dot(t.vec, a.vec) - 0.5 * r(a) - 0.5 * rV(t)));
    return best;
  };
  return V;
}

const cardCtx = await buildContext(makeArgs('card'));
for (const tier of ['card', 'watch']) {
  const ctx = await buildContext(makeArgs(tier));
  const V = build(ctx, cardCtx);
  console.log(`\n--- ${tier} ---\n${HEADER}   | vs baseline: Δsplit  win%`);
  let base = null;
  for (const [name, scorer] of Object.entries(V)) {
    const r = evaluate(scorer);
    base ??= r;
    const p = paired(r, base);
    console.log(`${row(name.slice(0, 50), r)}   |  ${(p.diff * 100).toFixed(1).padStart(5)}  ${(p.winShare * 100).toFixed(0).padStart(3)}%`);
  }
}
