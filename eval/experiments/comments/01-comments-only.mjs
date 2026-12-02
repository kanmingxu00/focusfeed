// Step 1: how much topic signal do comments carry ON THEIR OWN? (no title, no description)
// Run: node eval/experiments/comments/01-comments-only.mjs
import { AGG, chunkComments, prepare, select } from './common.mjs';
import { HEADER, data, row, run } from './evalkit.mjs';
import { makeBaselineScorer } from '../../lib/baseline.mjs';

const NONE = -5; // score for a video with no usable comments: below any plausible threshold
const variants = [];
for (const agg of Object.keys(AGG)) variants.push([`${agg} (20)`, { agg, take: 20 }]);
for (const take of [5, 10]) for (const agg of ['max', 'top3', 'centroid']) variants.push([`${agg} (first ${take})`, { agg, take }]);
for (const minWords of [5, 8, 12]) for (const agg of ['max', 'top3', 'centroid', 'mean']) variants.push([`${agg} (20, ≥${minWords} words)`, { agg, take: 20, minWords }]);

console.log(HEADER);
console.log(row('baseline watch (reference)', await run(makeBaselineScorer, 'watch')));
console.log(row('baseline card (reference)', await run(makeBaselineScorer, 'card')));
for (const [name, o] of variants) {
  const r = await run(async (args) => {
    const ctx = await prepare(args);
    return (v, p) => AGG[o.agg](ctx, select(ctx.comments(v), o), p, v) ?? NONE;
  });
  console.log(row(`comments only: ${name}`, r));
}
for (const [name, o] of [['concat 400c chunks, max', { maxChars: 400 }], ['concat 1000c chunks, max', { maxChars: 1000 }], ['concat first 1000c (1 embedding)', { maxChars: 1000, first: true }]]) {
  const r = await run(async (args) => {
    const ctx = await prepare(args);
    const chunks = new Map(args.videos.map((v) => { const c = chunkComments(ctx.comments(v), o); return [v.videoId, o.first ? c.slice(0, 1) : c]; }));
    await ctx.embed([...chunks.values()].flat());
    return (v, p) => { const c = chunks.get(v.videoId); return c.length ? Math.max(...c.map((t) => ctx.textScore(t, p))) : NONE; };
  });
  console.log(row(`comments only: ${name}`, r));
}
