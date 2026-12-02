// Step 10: (a) how many comments are needed, at a fixed threshold, for the floor-based rescue;
//          (b) how rare positives become as the watch score falls below the threshold (why the lift is capped).
// Run: node eval/experiments/comments/10-budget-and-base-rate.mjs
import { prf } from '../../lib/metrics.mjs';
import { AGG, prepare, select } from './common.mjs';
import { data, pct } from './evalkit.mjs';
import { tasksFor } from './taukit.mjs';

const { videos, topics, channels } = data;
const phrases = [...new Set(topics.flatMap((t) => t.phrasings))];
const ctx = await prepare({ videos, phrases, tier: 'watch+comments', channels });
const tasks = tasksFor();
const meanOf = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
function tally(decide, tau) {
  let fix = 0, brk = 0, fetched = 0, n = 0; const pf = new Set(), pb = new Set();
  const f1 = meanOf(tasks.map((t) => prf(t.usable.map((v, i) => {
    const s = ctx.base(v, t.phrase), shown0 = s >= tau, shown1 = decide(v, t.phrase, s, tau);
    n++; if (s < tau && tau - s <= 1.5) fetched++;
    if (shown0 !== shown1) { if (shown1 === t.labels[i]) { fix++; pf.add(v.videoId + t.topic); } else { brk++; pb.add(v.videoId + t.topic); } }
    return shown1 ? 1 : 0;
  }), t.labels, 0.5).f1));
  return `${pct(f1).padStart(6)}  ${String(fix).padStart(3)}/${String(brk).padEnd(3)} (${pf.size}/${pb.size})`.padEnd(30);
}
const rescue = (agg, sel, floor = 3.5, cap = 1.5) => (v, p, s, tau) => {
  if (s >= tau) return true;
  if (tau - s > cap) return false;
  const cs = select(ctx.comments(v), sel);
  if (cs.length < 3) return false;
  return AGG[agg](ctx, cs, p) >= Math.max(tau, floor);
};
const TAUS = [2.0, 2.5, 3.0, 3.5];
console.log('(a)'.padEnd(36) + TAUS.map((t) => `τ=${t}: F1  fix/break (pairs)`.padEnd(30)).join(''));
console.log('baseline watch'.padEnd(36) + TAUS.map((t) => tally((v, p, s, tau) => s >= tau, t)).join(''));
for (const take of [5, 8, 12, 16, 20]) console.log(`rescue top3 of first ${take}`.padEnd(36) + TAUS.map((t) => tally(rescue('top3', { take }), t)).join(''));
console.log('rescue top3 of first 12, ≥5 words'.padEnd(36) + TAUS.map((t) => tally(rescue('top3', { take: 12, minWords: 5 }), t)).join(''));
console.log('rescue top3 of first 12, floor 3.25'.padEnd(36) + TAUS.map((t) => tally(rescue('top3', { take: 12 }, 3.25), t)).join(''));
console.log('rescue top2 of first 12'.padEnd(36) + TAUS.map((t) => tally(rescue('top2', { take: 12 }), t)).join(''));
console.log('rescue likeTop3 of first 20'.padEnd(36) + TAUS.map((t) => tally(rescue('likeTop3', {}), t)).join(''));
console.log('rescue top3 of 20, ≥8 words'.padEnd(36) + TAUS.map((t) => tally(rescue('top3', { minWords: 8 }), t)).join(''));

console.log('\n(b) share of positives by distance of the watch score below τ (all topics × phrasings), and how often comments clear the floor');
for (const tau of [2.5, 3.0, 3.5]) {
  const bins = [[0, 0.5], [0.5, 1], [1, 1.5], [1.5, 2], [2, 3], [3, 99]];
  const out = bins.map(([lo, hi]) => {
    let pos = 0, neg = 0, posOK = 0, negOK = 0;
    for (const t of tasks) t.usable.forEach((v, i) => {
      const d = tau - ctx.base(v, t.phrase);
      if (d <= lo || d > hi) return;
      const cs = select(ctx.comments(v));
      const ok = cs.length >= 3 && AGG.top3(ctx, cs, t.phrase) >= Math.max(tau, 3.5);
      if (t.labels[i]) { pos++; if (ok) posOK++; } else { neg++; if (ok) negOK++; }
    });
    return `τ−${hi === 99 ? '∞' : hi}…τ−${lo}: ${pos} pos / ${neg} neg (${pct(pos / Math.max(1, pos + neg))} pos; pass ${posOK}/${negOK})`;
  });
  console.log(`  τ=${tau}: ` + out.join(' | '));
}
