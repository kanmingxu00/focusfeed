// (a) Where do fixes and breaks sit on the comment-evidence axis?  (b) Is the floor derivable without labels, and is it
// comparable across topics?  (c) Does the gain survive a base that uses more of the free watch page?
import { makeBaselineScorer } from '../../../lib/baseline.mjs';
import { fieldsFor } from '../../../lib/data.mjs';
import { data, prepare, rule, evidence, tasks, f1Table, bestIdx, fixBreak, meanOf, TAUS, DEFAULTS, phrases, pc } from './kit.mjs';
const ctx = await prepare();
const ts = tasks();
console.log('(a) near misses (2.0 <= W < tau) by comment-evidence bin: positives / negatives (video x topic x phrasing)');
const bins = [[-9, 2.5], [2.5, 3.0], [3.0, 3.25], [3.25, 3.5], [3.5, 3.75], [3.75, 4.0], [4.0, 4.5], [4.5, 99]];
for (const tau of [3.0, 3.5]) {
  const row = bins.map(([lo, hi]) => { let p = 0, n = 0; for (const t of ts) t.usable.forEach((v, i) => { const w = ctx.W(v, t.phrase); if (w < 2 || w >= tau) return; const c = evidence(ctx, v, t.phrase, DEFAULTS); if (c === null || c < lo || c >= hi) return; t.labels[i] ? p++ : n++; }); return `[${lo},${hi}) ${p}/${n}`; });
  console.log(`  tau ${tau}: ${row.join('  ')}`);
}
console.log('\n(b) label-free: percentiles of comment evidence C over pairs the WATCH score itself calls unrelated (W < 1.0), per phrase');
const q = (xs, p) => [...xs].sort((a, b) => a - b)[Math.floor(p * (xs.length - 1))];
const allC = [];
const per = phrases.map((p) => { const cs = []; for (const v of data.videos) { if (ctx.W(v, p) >= 1.0) continue; const c = evidence(ctx, v, p, DEFAULTS); if (c !== null) cs.push(c); } allC.push(...cs); return { p, p95: q(cs, 0.95), p99: q(cs, 0.99), max: Math.max(...cs) }; });
console.log(`  pooled: p95 ${q(allC, 0.95).toFixed(2)} p99 ${q(allC, 0.99).toFixed(2)} p99.5 ${q(allC, 0.995).toFixed(2)}`);
for (const r of per.sort((a, b) => b.p99 - a.p99)) console.log(`  ${r.p.padEnd(28)} p95 ${r.p95.toFixed(2)}  p99 ${r.p99.toFixed(2)}  max ${r.max.toFixed(2)}`);

console.log('\n(c) base that also reads description[300..900] as a third text (free on the watch page)');
const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
const extra = new Map(data.videos.map((v) => { const f = fieldsFor(v, 'watch', data.channels); const d = clean(f.description).slice(300, 900); return [v.videoId, d ? `${clean(f.title)}. ${d}` : null]; }));
const asCard = (text) => ({ videoId: `x:${text}`, title: text, channel: '' });
const xs = await makeBaselineScorer({ videos: [...extra.values()].filter(Boolean).map(asCard), phrases, tier: 'card', channels: {} });
const memo = new Map();
const W2 = (v, p) => { const k = v.videoId + '\0' + p; let s = memo.get(k); if (s === undefined) { const e = extra.get(v.videoId); s = Math.max(ctx.W(v, p), e ? xs(asCard(e), p) : -Infinity); memo.set(k, s); } return s; };
for (const [name, W] of [['today', ctx.W], ['+desc[300..900]', W2]]) {
  const c2 = { W, CS: ctx.CS };
  const b = f1Table(W, ts), r = f1Table(rule(c2), ts);
  const at = (tab, tau) => meanOf(tab.map((x) => x.f1[TAUS.indexOf(tau)]));
  const fb = [3.0, 3.5].map((tau) => { const x = fixBreak(W, rule(c2), ts, tau); return `@${tau} ${x.fix}/${x.brk} (${x.dfix}/${x.dbrk})`; }).join('  ');
  console.log(`  base ${name.padEnd(16)} mAP ${pc(meanOf(b.map((x) => x.ap)))} -> ${pc(meanOf(r.map((x) => x.ap)))}  bestF1 ${pc(bestIdx(b).f1)}@${TAUS[bestIdx(b).i]} -> ${pc(bestIdx(r).f1)}@${TAUS[bestIdx(r).i]}  F1@3.0 ${pc(at(b, 3))} -> ${pc(at(r, 3))}  F1@3.5 ${pc(at(b, 3.5))} -> ${pc(at(r, 3.5))}  fix/brk ${fb}`);
}
