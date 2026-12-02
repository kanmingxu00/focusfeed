// Label-free neutral point of the transcript: pseudo-labels from the page score itself.
//   confident on  = watch score ≥ tau + d,  confident off = watch score ≤ tau − d   (labels never read)
//   neutral = the transcript score m at which P(t ≥ m | on) = P(t < m | off)   (equal error rate)
import { makeScorerWith, PARAMS } from './final.mjs';
import { devData } from './evalkit.mjs';
const data = devData();
let seed = 4242; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const pick = (xs, n) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); };
const sets = { '300 random KB topics': pick(data.kb, 300).map((e) => e.name), 'all 1,530 KB topics': data.kb.map((e) => e.name) };
for (const [name, topics] of Object.entries(sets)) {
  const score = await makeScorerWith({ TRANSCRIPT_BAND: 1e9, TRANSCRIPT_WEIGHT: 0 })({ videos: data.videos, phrases: topics, tier: 'watch+transcript', channels: data.channels, kb: data.kb });
  const rows = [];
  for (const v of data.videos) for (const t of topics) { const x = score.explain(v, t); if (x.transcript !== undefined) rows.push({ w: x.page, t: x.transcript }); }
  console.log(`\n${name}: ${rows.length} pairs with a usable transcript`);
  for (const d of [0.5, 0.75, 1, 1.5]) {
    const on = rows.filter((r) => r.w >= PARAMS.tau + d).map((r) => r.t).sort((a, b) => a - b);
    const off = rows.filter((r) => r.w <= PARAMS.tau - d).map((r) => r.t).sort((a, b) => a - b);
    let best = null;
    for (let m = 1.5; m <= 4.5; m += 0.01) { const miss = on.filter((x) => x < m).length / on.length, fa = off.filter((x) => x >= m).length / off.length; if (!best || Math.abs(miss - fa) < best.gap) best = { m, gap: Math.abs(miss - fa), err: (miss + fa) / 2 }; }
    const q = (xs, p) => xs[Math.floor(p * (xs.length - 1))];
    console.log(`  d=${d}: on n=${on.length} (t quartiles ${q(on, 0.25).toFixed(2)} / ${q(on, 0.5).toFixed(2)} / ${q(on, 0.75).toFixed(2)}), off n=${off.length} (${q(off, 0.25).toFixed(2)} / ${q(off, 0.5).toFixed(2)} / ${q(off, 0.75).toFixed(2)} / p95 ${q(off, 0.95).toFixed(2)})  →  equal-error neutral ${best.m.toFixed(2)} (error ${(100 * best.err).toFixed(1)}%)`);
  }
  // close calls only: what does the transcript look like where it is actually used?
  const close = rows.filter((r) => Math.abs(r.w - PARAMS.tau) < PARAMS.TRANSCRIPT_BAND).map((r) => r.t).sort((a, b) => a - b);
  console.log(`  close calls (|w − tau| < ${PARAMS.TRANSCRIPT_BAND}): n=${close.length}, t quartiles ${close[Math.floor(close.length * 0.25)].toFixed(2)} / ${close[close.length >> 1].toFixed(2)} / ${close[Math.floor(close.length * 0.75)].toFixed(2)}`);
}
