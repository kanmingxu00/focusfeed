/**
 * Verifier: is "tau = 99th percentile of the null cohort" a label-free derivation or a coincidence of the cohort?
 *   node eval/experiments/integrate-robustness/verify/v5-null.mjs
 * Reuses the three topic samples of lab/derive.mjs (seeds 7, 99, 2024) so that no new embedding is needed, then
 * removes knowledge-base topics close to any development phrasing and looks at how the percentile moves.
 * Also: slider behaviour (bands follow tau) and where the threshold sits for each tier on the cleaned cohort.
 */
import { E, dot } from '../../../lib/embed.mjs';
import { KB, PARAMS, PHRASES, TIERS4, build, data, f1At, p1, personas, rng, summary, tasksOf } from './vkit.mjs';

const sample = (seed, n = 300) => { const r = rng(seed); const idx = KB.map((_, i) => i); for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; } return idx.slice(0, n); };
const seeds = [7, 99, 2024];
const union = [...new Set(seeds.flatMap((s) => sample(s)))];
const NP = union.map((i) => KB[i].name);
const q = (xs, p) => { const s = Float64Array.from(xs).sort(); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const sc = {};
for (const tier of TIERS4) sc[tier] = await build({}, tier, { phrases: [...NP, ...PHRASES] });
const devVec = PHRASES.map((p) => E(p));
const near = new Map(NP.map((p) => [p, Math.max(...devVec.map((d) => dot(d, E(p))))]));
console.log(`null topics: ${NP.length} knowledge-base names (union of the integrator's three samples) × ${data.videos.length} videos`);
for (const [name, keep] of [['all (as in lab/derive.mjs)', () => true], ['cosine to every dev phrasing < 0.5', (p) => near.get(p) < 0.5], ['< 0.4', (p) => near.get(p) < 0.4], ['< 0.3', (p) => near.get(p) < 0.3], ['< 0.2', (p) => near.get(p) < 0.2]]) {
  const ps = NP.filter(keep);
  const cells = TIERS4.map((tier) => { const xs = []; for (const v of data.videos) for (const p of ps) xs.push(sc[tier](v, p)); return `${tier} p99 ${q(xs, 0.99).toFixed(2)} p99.5 ${q(xs, 0.995).toFixed(2)} ≥2.75: ${(100 * xs.filter((x) => x >= PARAMS.tau).length / xs.length).toFixed(2)}%`; });
  console.log(`${name.padEnd(36)} ${String(ps.length).padStart(4)} topics | ${cells.join(' | ')}`);
}
// the same percentile, restricted to videos that carry no "yes" label for any development topic would need labels: not done here.

console.log('\n=== slider: the user moves tau; bands follow, TR_NEUTRAL / CH_BIAS / HANDICAP stay (PIPELINE.md §6) ===');
console.log('F1 at the moved threshold and persona accuracy; "no close call" = the same tier scored without the fetched evidence');
for (const dt of [-0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75]) {
  const tau = PARAMS.tau + dt, params = { ...PARAMS, tau };
  const cells = [];
  for (const [tier, plain] of [['card+channel', 'card'], ['watch+transcript', 'watch']]) {
    const s = summary(await build({ tau }, tier), undefined, params), s0 = summary(await build({ tau }, plain), undefined, params);
    const sFollow = tier === 'watch+transcript' ? summary(await build({ tau, TR_NEUTRAL: PARAMS.TR_NEUTRAL + dt }, tier), undefined, params) : null;
    cells.push(`${tier}: F1 ${p1(s.f1)} acc ${p1(s.acc)} shown ${p1(s.shown)} hidden ${p1(s.hidden)} (no close call: F1 ${p1(s0.f1)} acc ${p1(s0.acc)}${sFollow ? `; neutral point moved with tau: F1 ${p1(sFollow.f1)} acc ${p1(sFollow.acc)}` : ''})`);
  }
  console.log(`tau ${tau.toFixed(2)} | ${cells.join(' | ')}`);
}
