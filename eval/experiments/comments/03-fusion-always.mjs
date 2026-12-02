// Step 3: use comments ALWAYS on the watch page. Which aggregator, which fusion?
// Run: node eval/experiments/comments/03-fusion-always.mjs
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { AGG, chunkComments, prepare, select } from './common.mjs';
import { HEADER, cvDecisions, fixBreak, personaErrors, row, run } from './evalkit.mjs';

export const FUSE = {
  avg: (w) => (s, c) => (c === null ? s : (1 - w) * s + w * c),       // comments can rescue AND veto
  max: (m) => (s, c) => (c === null ? s : Math.max(s, c - m)),          // rescue only
};

const base = await run(makeBaselineScorer, 'watch');
const baseDec = cvDecisions(base.score), baseErr = personaErrors(base);
const extra = (r) => {
  const fb = fixBreak(baseDec, cvDecisions(r.score));
  const err = personaErrors(r);
  const pf = [...baseErr].filter((e) => !err.has(e)).length, pb = [...err].filter((e) => !baseErr.has(e)).length;
  return `| topic fix ${String(fb.fixed).padStart(3)} (FN ${fb.fixedFN}, FP ${fb.fixedFP})  break ${String(fb.broken).padStart(3)} (TP ${fb.brokeTP}, TN ${fb.brokeTN}) | persona fix ${pf} break ${pb}`;
};
console.log(HEADER);
console.log(row('baseline watch', base));

const aggs = [
  ['top3', {}], ['max', {}], ['mean', {}], ['centroid', {}], ['likeTop3', {}], ['likeCentroid', {}],
  ['top3', { minWords: 8 }], ['max', { minWords: 8 }], ['top3', { take: 10 }], ['centroid', { take: 10 }],
];
const fusions = [['avg', 0.2], ['avg', 0.35], ['avg', 0.5], ['max', 0], ['max', 1]];
for (const [agg, sel] of aggs) for (const [fu, x] of fusions) {
  const name = `${agg}${sel.minWords ? ` ≥${sel.minWords}w` : ''}${sel.take ? ` first${sel.take}` : ''} · ${fu} ${x}`;
  const r = await run(async (args) => {
    const ctx = await prepare(args);
    const fuse = FUSE[fu](x);
    return (v, p) => fuse(ctx.base(v, p), AGG[agg](ctx, select(ctx.comments(v), sel), p));
  });
  console.log(row(name, r, extra(r)));
}
// one-embedding variants: the comments concatenated into a single text
for (const [label, o] of [['concat first 1000c', { maxChars: 1000 }], ['title + concat first 800c', { maxChars: 800, withTitle: true }]]) for (const [fu, x] of fusions) {
  const r = await run(async (args) => {
    const ctx = await prepare(args);
    const text = new Map(args.videos.map((v) => [v.videoId, chunkComments(ctx.comments(v), { maxChars: o.maxChars, title: o.withTitle ? ctx.title(v) : '' })[0] ?? null]));
    await ctx.embed([...text.values()].filter(Boolean));
    const fuse = FUSE[fu](x);
    return (v, p) => { const t = text.get(v.videoId); return fuse(ctx.base(v, p), t ? ctx.textScore(t, p) : null); };
  });
  console.log(row(`${label} · ${fu} ${x}`, r, extra(r)));
}
