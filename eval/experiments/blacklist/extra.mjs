// (1) does a "sure block" zone add anything on top of the difference rule?  (2) are near-ties the error-prone decisions?
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { scoreTier, kindOf, expected, withPhrasings } from './common.mjs';
const which = process.argv[2] ?? 'baseline';
const makeScorer = which === 'baseline' ? makeBaselineScorer : (await import('./scorer.mjs')).makeScorer;
const M = 0.25;
for (const tier of ['card', 'watch']) {
  const T = await scoreTier(makeScorer, tier);
  const tau0 = T.scorer.tau;
  console.log(`\n##### ${which} / ${tier} tau0=${tau0.toFixed(2)}`);
  for (const dTau of [-0.8, 0]) {
    const tau = tau0 + dTau;
    const rows = [];
    for (const p of withPhrasings(T.personas, T.topics).filter((x) => kindOf(x) === 'carve')) for (const v of T.videos) {
      const want = expected(v, p); if (want === 'borderline') continue;
      const a = Math.max(...p.allowPhrases.map((x) => T.score(v, x))), b = Math.max(...p.blockPhrases.map((x) => T.score(v, x)));
      if (a < tau) continue;
      rows.push({ a, b, want, title: v.title, persona: `${p.name}[${p.phrasing}]` });
    }
    for (const dSure of [1, 1.5, 2]) {
      const extra = rows.filter((r) => !(r.b >= r.a - M) && r.b >= tau0 + dSure);
      console.log(`  tau=tau0${dTau || ''}: sure zone b >= tau0+${dSure} on top of difference(${M}): +${extra.filter((r) => r.want === 'hide').length} useful, +${extra.filter((r) => r.want === 'show').length} false   ${[...new Set(extra.filter((r) => r.want === 'show').map((r) => r.title.slice(0, 40)))].join(' | ')}`);
    }
    // near-tie band
    for (const band of [0.5, 1]) {
      const near = rows.filter((r) => Math.abs(r.a - r.b - M) < band), far = rows.filter((r) => Math.abs(r.a - r.b - M) >= band);
      const err = (xs) => xs.filter((r) => (r.b >= r.a - M) !== (r.want === 'hide')).length;
      console.log(`  tau=tau0${dTau || ''}: |a-b-m| < ${band}: ${near.length} decisions, ${err(near)} wrong (${(100 * err(near) / Math.max(1, near.length)).toFixed(0)}%)   outside: ${far.length} decisions, ${err(far)} wrong (${(100 * err(far) / Math.max(1, far.length)).toFixed(0)}%)`);
    }
    if (dTau === 0) {
      const left = rows.filter((r) => r.want === 'hide' && !(r.b >= r.a - M));
      const fv = rows.filter((r) => r.want === 'show' && r.b >= r.a - M);
      console.log(`  still wrongly shown after difference(${M}) at tau0: ${left.length}; with b < 0: ${left.filter((r) => r.b < 0).length}, 0 <= b < tau0-1: ${left.filter((r) => r.b >= 0 && r.b < tau0 - 1).length}, b >= tau0-1: ${left.filter((r) => r.b >= tau0 - 1).length}`);
      for (const r of left.filter((x) => x.b >= tau0 - 1)) console.log(`     missed  a=${r.a.toFixed(2)} b=${r.b.toFixed(2)}  ${r.persona.padEnd(26)} ${r.title.slice(0, 70)}`);
      for (const r of fv) console.log(`     false veto a=${r.a.toFixed(2)} b=${r.b.toFixed(2)}  ${r.persona.padEnd(26)} ${r.title.slice(0, 70)}`);
    }
  }
}
