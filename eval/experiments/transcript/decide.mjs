// Two-sided mix or veto-only? Three checks that do not depend on one tuned threshold:
//   1. AUC inside the lower half-band and the upper half-band separately
//   2. a strictness sweep: gate centred on the threshold actually applied (as in the product), macroF1 at that threshold
//   3. persona accuracy per persona half
import { pct } from '../../lib/metrics.mjs';
import { auc } from './band.mjs';
import { data, evaluate, loadTable, macroF1At, tasksFor } from './table.mjs';

const A3 = 1 / 3;
const table = await loadTable({ chars: 1800, chunk: 600, pool: 'centroid', minDistinct: 50 });
const watch = (x) => x.w;
const twoSided = (tau, alpha = A3, b = 1) => (x) => (x.t === null || Math.abs(x.w - tau) >= b ? x.w : (1 - alpha) * x.w + alpha * x.t);
const veto = (tau, alpha = A3, b = 1) => (x) => (x.t === null || x.w < tau || x.w >= tau + b ? x.w : x.w - alpha * Math.max(0, x.w - x.t));

const pairs = [];
for (const topic of data.topics) for (const phrase of topic.phrasings) for (const v of data.videos) {
  const label = v.labels?.[topic.key] ?? 'no';
  if (label === 'borderline') continue;
  const x = table.get(`${v.videoId}\u0000${phrase}`);
  if (x.t !== null) pairs.push({ y: label === 'yes', ...x });
}
console.log('1. AUC inside each half-band (pairs with a usable transcript)');
for (const [name, lo, hi] of [['just below: τ−1 ≤ w < τ', 1.8, 2.8], ['just above: τ ≤ w < τ+1', 2.8, 3.8], ['further above: τ+1 ≤ w < τ+2', 3.8, 4.8], ['further below: τ−2 ≤ w < τ−1', 0.8, 1.8]]) {
  const sub = pairs.filter((p) => p.w >= lo && p.w < hi);
  console.log(`  ${name.padEnd(30)} ${String(sub.filter((p) => p.y).length).padStart(3)} on-topic / ${String(sub.filter((p) => !p.y).length).padStart(3)} off-topic   watch ${pct(auc(sub, (p) => p.w))}   transcript ${pct(auc(sub, (p) => p.t))}   mix 1/3 ${pct(auc(sub, (p) => (2 * p.w + p.t) / 3))}   mix 1/2 ${pct(auc(sub, (p) => (p.w + p.t) / 2))}`);
}

console.log('\n2. strictness sweep: macroF1 when the SAME threshold τ is applied to every topic and the gate is centred on τ');
console.log('   τ      watch   two-sided 1/3   veto 1/3   veto 1/2   two-sided 1/2 | decisions consulting the transcript: two-sided, veto');
for (const tau of [2.0, 2.4, 2.8, 3.2, 3.6, 4.0]) {
  const f = (r) => pct(macroF1At(tasksFor(table, r), tau)).padStart(8);
  const all = [...table.values()];
  const share = (lo, hi) => pct(all.filter((x) => x.t !== null && x.w >= tau - lo && x.w < tau + hi).length / all.length);
  console.log(`   ${tau.toFixed(1)} ${f(watch)} ${f(twoSided(tau))}       ${f(veto(tau))}   ${f(veto(tau, 0.5))}   ${f(twoSided(tau, 0.5))}       | ${share(1, 1)}, ${share(0, 1)}`);
}

console.log('\n3. harness numbers and persona accuracy per persona half (parameters tuned on the other half)');
for (const [name, r] of [['watch', watch], ['two-sided mix 1/3, |w − 2.8| < 1', twoSided(2.8)], ['veto 1/3, 2.8 ≤ w < 3.8', veto(2.8)], ['veto 1/2, 2.8 ≤ w < 3.8', veto(2.8, 0.5)], ['two-sided mix 1/2, |w − 2.8| < 1', twoSided(2.8, 0.5)]]) {
  const res = await evaluate(table, r);
  const half = (h) => { const rows = res.personas.perPersona.filter((p) => p.half === h); const m = (k) => rows.reduce((a, p) => a + p[k], 0) / rows.length; const hid = rows.filter((p) => p.shouldShow > 0); return `acc ${pct(m('accuracy'))} shown ${pct(m('wronglyShown'))} hidden ${pct(hid.reduce((a, p) => a + p.wronglyHidden, 0) / hid.length)}`; };
  console.log(`  ${name.padEnd(36)} mAP ${pct(res.scorer.mAP)} macroF1 ${pct(res.scorer.macroF1)} cv ${pct(res.scorer.cvMacroF1)} | half A: ${half('A')} | half B: ${half('B')}`);
}
