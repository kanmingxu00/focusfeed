// What does each rule's veto actually do? Pooled over the 15 carve-out persona variants, among the videos
// that pass the allow threshold (the only place the block list can matter in whitelist mode):
//   useful veto = a video that should be hidden is vetoed;  false veto = a video that should be shown is vetoed.
// Usage: node eval/experiments/blacklist/vetoes.mjs [baseline|kb] [dTau]
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { scoreTier, kindOf, expected, withPhrasings } from './common.mjs';
import { RULES } from './rules.mjs';

const which = process.argv[2] ?? 'baseline';
const dTau = Number(process.argv[3] ?? 0);
const makeScorer = which === 'baseline' ? makeBaselineScorer : (await import('./scorer.mjs')).makeScorer;

export function events(T, tau, rule, params) {
  const out = { A: { S: 0, H: 0, fv: 0, uv: 0 }, B: { S: 0, H: 0, fv: 0, uv: 0 } };
  for (const p of withPhrasings(T.personas, T.topics).filter((x) => kindOf(x) === 'carve')) {
    for (const v of T.videos) {
      const want = expected(v, p);
      if (want === 'borderline') continue;
      const allow = p.allowPhrases.map((x) => T.score(v, x)), block = p.blockPhrases.map((x) => T.score(v, x));
      if (Math.max(...allow) < tau) continue;
      const shown = rule({ allow, block }, { tau, ...params });
      const o = out[p.half];
      if (want === 'show') { o.S++; if (!shown) o.fv++; } else { o.H++; if (!shown) o.uv++; }
    }
  }
  return out;
}

const SWEEPS = [
  ['veto+db', 'db', [-1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2]],
  ['difference', 'margin', [-1, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1, 1.5, 2]],
  ['ratio', 'rho', [1.25, 1.1, 1, 0.9, 0.8, 0.7, 0.6, 0.5]],
];
for (const tier of ['card', 'watch']) {
  const T = await scoreTier(makeScorer, tier);
  const tau = T.scorer.tau + dTau;
  const base = events(T, tau, RULES.none, {});
  console.log(`\n##### ${which} / ${tier} tau=${tau.toFixed(2)}: videos passing the allow threshold, pooled over carve-out persona variants`);
  console.log(`  half A (tech-news carve-outs): ${base.A.S} should show, ${base.A.H} should hide   |   half B (crypto, mukbang): ${base.B.S} should show, ${base.B.H} should hide`);
  console.log('  rule         param    | A: useful  false  net | B: useful  false  net | all: useful  false  net');
  for (const [name, key, values] of SWEEPS) {
    for (const val of values) {
      const e = events(T, tau, RULES[name], { [key]: val });
      const f = (o) => `${String(o.uv).padStart(6)} ${String(o.fv).padStart(6)} ${String(o.uv - o.fv).padStart(4)}`;
      const all = { uv: e.A.uv + e.B.uv, fv: e.A.fv + e.B.fv };
      console.log(`  ${name.padEnd(12)} ${key}=${String(val).padEnd(5)} | ${f(e.A)}   | ${f(e.B)}   | ${f(all)}`);
    }
  }
  // comparative: db x margin table of net
  console.log('  comparative: net useful-false vetoes (all), rows db, cols margin');
  const ms = [-0.5, 0, 0.25, 0.5, 0.75, 1, 1.5, 2, 1e9];
  console.log('        ' + ms.map((m) => String(m === 1e9 ? 'inf' : m).padStart(9)).join(''));
  for (const db of [-1.5, -1, -0.5, 0, 0.5, 1]) {
    console.log(`  db=${String(db).padEnd(4)}` + ms.map((m) => { const e = events(T, tau, RULES.comparative, { db, margin: m }); return `${e.A.uv + e.B.uv}-${e.A.fv + e.B.fv}=${e.A.uv + e.B.uv - e.A.fv - e.B.fv}`.padStart(9); }).join(''));
  }
}
