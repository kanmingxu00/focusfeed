// The mix rule (1−α)·w + α·t ≥ τ is the same as  w + β·(t − m) ≥ τ  with β = α/(1−α) and m = τ: the transcript is
// "neutral" only when it scores exactly the user's threshold. That ties the evidence to the strictness slider and
// hurts strict settings (decide.mjs, sweep). Here the neutral point m is a fixed constant instead.
//   two-sided  s = w + β·(t − m)            when |w − τ| < band
//   veto       s = w − β·max(0, m − t)      when τ ≤ w < τ + band
import { pct } from '../../lib/metrics.mjs';
import { bootstrapDiff, data, evaluate, loadTable, macroF1At, tasksFor } from './table.mjs';

const table = await loadTable({ chars: 1800, chunk: 600, pool: 'centroid', minDistinct: 50 });
const watch = (x) => x.w;
const two = (tau, beta, m, b = 1) => (x) => (x.t === null || Math.abs(x.w - tau) >= b ? x.w : x.w + beta * (x.t - m));
const veto = (tau, beta, m, b = 1) => (x) => (x.t === null || x.w < tau || x.w >= tau + b ? x.w : x.w - beta * Math.max(0, m - x.t));
const TAUS = [2.0, 2.4, 2.8, 3.2, 3.6, 4.0];
const sweep = (make) => TAUS.map((tau) => macroF1At(tasksFor(table, make(tau)), tau));
const line = (name, xs, ref) => console.log(`  ${name.padEnd(40)} ${xs.map((x, i) => `${pct(x).padStart(6)}${ref ? ` (${(x - ref[i] >= 0 ? '+' : '') + ((x - ref[i]) * 100).toFixed(1)})`.padEnd(8) : '        '}`).join(' ')}   mean gain ${ref ? ((xs.reduce((a, x, i) => a + x - ref[i], 0) / xs.length) * 100).toFixed(1) : ''}`);

// where is the transcript neutral? distribution of t among close calls, by label (measurement only)
const close = { yes: [], no: [] };
for (const topic of data.topics) for (const phrase of topic.phrasings) for (const v of data.videos) {
  const label = v.labels?.[topic.key] ?? 'no';
  if (label === 'borderline') continue;
  const x = table.get(`${v.videoId}\u0000${phrase}`);
  if (x.t !== null && Math.abs(x.w - 2.8) < 1) close[label].push(x.t);
}
const q = (xs, p) => [...xs].sort((a, b) => a - b)[Math.floor(p * xs.length)];
for (const k of ['yes', 'no']) console.log(`transcript score among close calls, label ${k}: n ${close[k].length}  q10 ${q(close[k], 0.1).toFixed(2)}  q25 ${q(close[k], 0.25).toFixed(2)}  median ${q(close[k], 0.5).toFixed(2)}  q75 ${q(close[k], 0.75).toFixed(2)}  q90 ${q(close[k], 0.9).toFixed(2)}`);

console.log(`\nmacroF1 at a fixed threshold τ (gate centred on τ)     τ = ${TAUS.join('            ')}`);
const ref = sweep(() => watch);
line('watch', ref);
line('mix 1/3, two-sided (m = τ, β = 0.5)', sweep((tau) => two(tau, 0.5, tau)), ref);
line('mix 1/3, veto (m = τ, β = 0.5)', sweep((tau) => veto(tau, 0.5, tau)), ref);
for (const m of [1.5, 2, 2.5, 3]) for (const beta of [0.5, 1]) {
  line(`two-sided, m = ${m}, β = ${beta}`, sweep((tau) => two(tau, beta, m)), ref);
  line(`veto,      m = ${m}, β = ${beta}`, sweep((tau) => veto(tau, beta, m)), ref);
}
console.log('\nharness numbers (gate centred on 2.8, threshold tuned by the harness)');
for (const [name, r] of [['watch', watch], ['two-sided m=2 β=0.5', two(2.8, 0.5, 2)], ['veto m=2 β=0.5', veto(2.8, 0.5, 2)], ['two-sided m=2 β=1', two(2.8, 1, 2)], ['veto m=2 β=1', veto(2.8, 1, 2)], ['two-sided m=2.5 β=0.5', two(2.8, 0.5, 2.5)], ['veto m=2.5 β=0.5', veto(2.8, 0.5, 2.5)], ['veto m=2.5 β=1', veto(2.8, 1, 2.5)], ['two-sided m=2.5 β=1', two(2.8, 1, 2.5)]]) {
  const res = await evaluate(table, r);
  console.log(`  ${name.padEnd(26)} mAP ${pct(res.scorer.mAP)} macroF1 ${pct(res.scorer.macroF1)} cv ${pct(res.scorer.cvMacroF1)} oracle ${pct(res.scorer.oracleMacroF1)} | persona acc ${pct(res.personas.accuracy)} shown ${pct(res.personas.wronglyShown)} hidden ${pct(res.personas.wronglyHidden)}  tau ${res.scorer.tau.toFixed(2)}`);
}
