// Decisive comparison under the product's constraint: ONE threshold (the card-fitted 2.67) for every tier.
import { prf } from '../../../lib/metrics.mjs';
import { data, EV, REPORTED, evidence, fuse, tasksFor, summarize, f1At, nullStats, p1, avg, rng } from './vlib.mjs';

const mergeTH = (ev) => { const e = { ...ev }; const th = [...(e.tags ?? []), ...(e.hashtags ?? [])]; delete e.tags; delete e.hashtags; if (th.length) e.tags = [Math.max(...th)]; return e; };
const dz = (m, merge, cfg = REPORTED) => (ev) => { const f = fuse(merge ? mergeTH(ev) : ev, { ...cfg, K: 99 }); const gaps = f.all.map((v) => Math.max(0, v.s - f.title - m)).sort((a, b) => b - a).slice(0, 3); return f.title + gaps.reduce((a, b) => a + b, 0) / 3; };
const nB = nullStats(REPORTED.sources, EV.cohortB);
const cfgB = { ...REPORTED, nulls: Object.fromEntries(Object.keys(REPORTED.sources).map((f) => [f, nB[f]])), title: { mean: nB.title[0], sd: nB.title[1] } };
const RULES = {
  baseline: (ev) => Math.max(ev.title[0], ...(ev.comp ?? [])),
  recommended: dz(0, false),
  'merged + dead zone 0.5': dz(0.5, true),
  'merged + dead zone 0.5, cohort-B constants': dz(0.5, true, cfgB),
  'dead zone 0.5 (not merged)': dz(0.5, false),
};
const TAU = 2.67;
const T = {};
for (const [name, r] of Object.entries(RULES)) for (const tier of ['watch', 'watch+all']) T[`${name}|${tier}`] = tasksFor((v, p) => r(evidence(v, p, tier)));
console.log(`F1 at τ=${TAU} per phrasing [0] [1] [2] and overall; own τ`);
for (const [k, t] of Object.entries(T)) console.log(`${k.padEnd(56)} ${[0, 1, 2].map((i) => p1(f1At(t.filter((_, j) => j % 3 === i), TAU))).join(' ')} | all ${p1(f1At(t, TAU))} | own τ ${summarize(t).tau.toFixed(2)}`);

function boot(ta, tb, B = 500) {
  const rand = rng(5); const idx = new Map(data.videos.map((v, i) => [v.videoId, i])); const d = [];
  for (let k = 0; k < B; k++) {
    const c = new Array(data.videos.length).fill(0); for (let i = 0; i < c.length; i++) c[Math.floor(rand() * c.length)]++;
    const f = (t) => { const s = [], l = []; t.videos.forEach((v, i) => { for (let n = c[idx.get(v.videoId)]; n > 0; n--) { s.push(t.scores[i]); l.push(t.labels[i]); } }); return prf(s, l, TAU).f1; };
    d.push(avg(ta.map(f)) - avg(tb.map(f)));
  }
  d.sort((a, b) => a - b);
  return `${(avg(d) * 100).toFixed(1)} [${(d[Math.floor(0.05 * (B - 1))] * 100).toFixed(1)}, ${(d[Math.floor(0.95 * (B - 1))] * 100).toFixed(1)}] win ${(100 * d.filter((x) => x > 0).length / B).toFixed(0)}%`;
}
console.log(`\npaired bootstrap of macroF1 at the fixed threshold ${TAU}:`);
for (const tier of ['watch', 'watch+all']) {
  console.log(`${tier}: recommended − baseline: ${boot(T[`recommended|${tier}`], T[`baseline|${tier}`])}`);
  console.log(`${tier}: merged+dead zone 0.5 − baseline: ${boot(T[`merged + dead zone 0.5|${tier}`], T[`baseline|${tier}`])}`);
  console.log(`${tier}: merged+dead zone 0.5 − recommended: ${boot(T[`merged + dead zone 0.5|${tier}`], T[`recommended|${tier}`])}`);
}
// unrelated-pair false-positive share at the fixed threshold, by tier (label-free)
for (const name of ['recommended', 'merged + dead zone 0.5']) console.log(`${name}: unrelated (cohort A) pairs ≥ ${TAU}: ` + ['card', 'watch', 'watch+all'].map((tier) => { let n = 0, k = 0; for (const v of data.videos) for (const p of EV.cohortA) { n++; if (RULES[name](evidence(v, p, tier)) >= TAU) k++; } return `${tier} ${(100 * k / n).toFixed(2)}%`; }).join('  '));
