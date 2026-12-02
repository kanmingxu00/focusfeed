// Step 2: per-topic ranking quality of comments alone, and where comment scores sit relative to watch scores.
// Run: node eval/experiments/comments/02-distributions.mjs
import { averagePrecision } from '../../lib/metrics.mjs';
import { AGG, prepare, select } from './common.mjs';
import { data } from './evalkit.mjs';

const { videos, topics, channels } = data;
const phrases = [...new Set(topics.flatMap((t) => t.phrasings))];
const ctx = await prepare({ videos, phrases, tier: 'watch+comments', channels });
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN; };
const f = (x) => (Number.isFinite(x) ? x.toFixed(2).padStart(6) : '   n/a');

console.log('topic                 AP watch  AP top3  AP max  AP centroid | watch pos q25/q50, neg q90/q99 | top3 pos q25/q50, neg q90/q99 | corr(watch, top3)');
const allPos = { w: [], c: [] }, allNeg = { w: [], c: [] };
for (const t of topics) {
  const usable = videos.filter((v) => (v.labels?.[t.key] ?? 'no') !== 'borderline');
  const labels = usable.map((v) => v.labels?.[t.key] === 'yes');
  const acc = { w: [], top3: [], max: [], centroid: [] };
  const pos = { w: [], c: [] }, neg = { w: [], c: [] };
  let corr = 0;
  for (const p of t.phrasings) {
    const w = usable.map((v) => ctx.base(v, p));
    const cs = Object.fromEntries(['top3', 'max', 'centroid'].map((a) => [a, usable.map((v) => AGG[a](ctx, select(ctx.comments(v)), p) ?? -5)]));
    acc.w.push(averagePrecision(w, labels));
    for (const a of ['top3', 'max', 'centroid']) acc[a].push(averagePrecision(cs[a], labels));
    usable.forEach((v, i) => { if (cs.top3[i] === -5) return; (labels[i] ? pos : neg).w.push(w[i]); (labels[i] ? pos : neg).c.push(cs.top3[i]); });
    const mw = w.reduce((a, b) => a + b) / w.length, mc = cs.top3.reduce((a, b) => a + b) / w.length;
    let num = 0, dw = 0, dc = 0;
    w.forEach((x, i) => { num += (x - mw) * (cs.top3[i] - mc); dw += (x - mw) ** 2; dc += (cs.top3[i] - mc) ** 2; });
    corr += num / Math.sqrt(dw * dc) / t.phrasings.length;
  }
  const m = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  allPos.w.push(...pos.w); allPos.c.push(...pos.c); allNeg.w.push(...neg.w); allNeg.c.push(...neg.c);
  console.log(`${t.key.padEnd(20)} ${f(m(acc.w) * 100)}  ${f(m(acc.top3) * 100)}  ${f(m(acc.max) * 100)}  ${f(m(acc.centroid) * 100)}      | ${f(q(pos.w, 0.25))} ${f(q(pos.w, 0.5))}  ${f(q(neg.w, 0.9))} ${f(q(neg.w, 0.99))}   | ${f(q(pos.c, 0.25))} ${f(q(pos.c, 0.5))}  ${f(q(neg.c, 0.9))} ${f(q(neg.c, 0.99))}   | ${f(corr)}`);
}
console.log(`ALL                                                        | ${f(q(allPos.w, 0.25))} ${f(q(allPos.w, 0.5))}  ${f(q(allNeg.w, 0.9))} ${f(q(allNeg.w, 0.99))}   | ${f(q(allPos.c, 0.25))} ${f(q(allPos.c, 0.5))}  ${f(q(allNeg.c, 0.9))} ${f(q(allNeg.c, 0.99))}`);
console.log('neg top3 quantiles 50/75/90/95/99:', [0.5, 0.75, 0.9, 0.95, 0.99].map((p) => f(q(allNeg.c, p))).join(' '), ' pos 5/10/25/50/75:', [0.05, 0.1, 0.25, 0.5, 0.75].map((p) => f(q(allPos.c, p))).join(' '));
console.log('neg watch quantiles 50/75/90/95/99:', [0.5, 0.75, 0.9, 0.95, 0.99].map((p) => f(q(allNeg.w, p))).join(' '), ' pos 5/10/25/50/75:', [0.05, 0.1, 0.25, 0.5, 0.75].map((p) => f(q(allPos.w, p))).join(' '));

// Share of individual comments that are "topical" (score ≥ 2) for positive vs negative videos.
let pc = 0, pn = 0, nc = 0, nn = 0;
for (const t of topics) for (const v of videos) {
  const l = v.labels?.[t.key] ?? 'no'; if (l === 'borderline') continue;
  for (const c of ctx.comments(v)) { const s = ctx.textScore(c.text, t.phrasings[0]); if (l === 'yes') { pn++; if (s >= 2) pc++; } else { nn++; if (s >= 2) nc++; } }
}
console.log(`comments scoring ≥ 2.0 for the topic: ${(100 * pc / pn).toFixed(1)}% on positive videos, ${(100 * nc / nn).toFixed(2)}% on negative videos`);
