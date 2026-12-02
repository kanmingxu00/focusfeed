// Follow-up questions raised by analyze.mjs:
//   A  is a veto-only rule (never raise a score) enough, and how wide must its band be?
//   B  which "usable transcript" filter?
//   C  does the gain survive a better-calibrated watch score? (proxy: symmetric normalisation against the knowledge base)
//   D  does it survive PERFECT per-topic calibration? (upper bound on what other tracks could take away)
// Usage: node eval/experiments/transcript/extras.mjs [A] [B] [C] [D]
import { pct, prf } from '../../lib/metrics.mjs';
import { E, dot, mean, stddev } from '../../lib/embed.mjs';
import { loadKB } from '../../lib/run.mjs';
import { bestTau, bootstrapDiff, evaluate, loadTable, tasksFor } from './table.mjs';

const want = (name) => process.argv.length <= 2 || process.argv.includes(name);
const TAU0 = 2.8, A3 = 1 / 3;
const REP = { chars: 1800, chunk: 600, pool: 'centroid', minDistinct: 50 };
const head = () => console.log(`${'variant'.padEnd(62)} ${'mAP'.padStart(6)}  ${'macF1'.padStart(6)}  ${'cvF1'.padStart(6)}  ${'orcF1'.padStart(6)} | ${'p.acc'.padStart(6)}  ${'shown'.padStart(6)}  ${'hidden'.padStart(6)}`);
async function row(name, table, r) {
  const res = await evaluate(table, r);
  console.log(`${name.padEnd(62)} ${pct(res.scorer.mAP).padStart(6)}  ${pct(res.scorer.macroF1).padStart(6)}  ${pct(res.scorer.cvMacroF1).padStart(6)}  ${pct(res.scorer.oracleMacroF1).padStart(6)} | ${pct(res.personas.accuracy).padStart(6)}  ${pct(res.personas.wronglyShown).padStart(6)}  ${pct(res.personas.wronglyHidden).padStart(6)}  tau ${res.scorer.tau.toFixed(2)}`);
  return res;
}
const watch = (x) => x.w;
/** mix inside [tau − lo, tau + hi), watch score elsewhere */
const band = (alpha, lo, hi, tau = TAU0) => (x) => (x.t === null || x.w < tau - lo || x.w >= tau + hi ? x.w : (1 - alpha) * x.w + alpha * x.t);
/** never raises a score: w − alpha·max(0, w − t) */
const penalty = (alpha, lo = Infinity, hi = Infinity, tau = TAU0) => (x) => (x.t === null || x.w < tau - lo || x.w >= tau + hi ? x.w : x.w - alpha * Math.max(0, x.w - x.t));
const show = (label, b) => console.log(`  ${label.padEnd(58)} mean ${(b.mean * 100).toFixed(1).padStart(5)} pts   90% interval [${(b.lo * 100).toFixed(1)}, ${(b.hi * 100).toFixed(1)}]   better in ${(b.pPositive * 100).toFixed(0)}% of resamples`);

const table = await loadTable(REP);
head();
await row('watch (no transcript)', table, watch);
await row('two-sided: mix 1/3 when |w − τ| < 1', table, band(A3, 1, 1));

if (want('A')) {
  console.log('--- A. veto only: the transcript may lower a score, never raise it');
  await row('penalty 1/3, always on  [w − (w − t)+/3]', table, penalty(A3));
  await row('penalty 1/2, always on', table, penalty(0.5));
  await row('penalty 1/4, always on', table, penalty(0.25));
  for (const hi of [0.5, 1, 1.5, 2, 3]) {
    const share = [...table.values()].filter((x) => x.w >= TAU0 && x.w < TAU0 + hi).length / table.size;
    await row(`penalty 1/3 when τ ≤ w < τ+${hi} (${pct(share)} of pairs)`, table, penalty(A3, 0, hi));
  }
  await row('penalty 1/2 when τ ≤ w < τ+1', table, penalty(0.5, 0, 1));
  await row('penalty 1/2 when τ ≤ w < τ+2', table, penalty(0.5, 0, 2));
  await row('penalty 1/3 when τ−0.5 ≤ w < τ+1.5', table, penalty(A3, 0.5, 1.5));
  console.log('  paired bootstrap (macroF1 at best global threshold):');
  show('watch -> penalty 1/3, τ ≤ w < τ+1', bootstrapDiff(table, watch, penalty(A3, 0, 1)));
  show('watch -> penalty 1/3, τ ≤ w < τ+1.5', bootstrapDiff(table, watch, penalty(A3, 0, 1.5)));
  show('watch -> penalty 1/3, always on', bootstrapDiff(table, watch, penalty(A3)));
  show('two-sided band 1 -> veto-only τ ≤ w < τ+1', bootstrapDiff(table, band(A3, 1, 1), penalty(A3, 0, 1)));
  show('veto-only band 1 -> veto-only band 1.5', bootstrapDiff(table, penalty(A3, 0, 1), penalty(A3, 0, 1.5)));
  show('veto-only band 1.5: alpha 1/3 -> 1/2', bootstrapDiff(table, penalty(A3, 0, 1.5), penalty(0.5, 0, 1.5)));
}

if (want('B')) {
  console.log('--- B. which transcripts count as usable? (rule: penalty 1/3, τ ≤ w < τ+1.5)');
  for (const [name, extra] of [['at least 80 characters', { minLen: 80, minDistinct: 0 }], ['at least 300 characters', { minLen: 300, minDistinct: 0 }], ['at least 50 distinct words', { minDistinct: 50 }], ['at least 100 distinct words', { minDistinct: 100 }], ['no clean-up of [music] etc., at least 80 characters', { raw: true, minDistinct: 0 }]]) {
    const t = await loadTable({ ...REP, ...extra });
    const usable = new Set([...t].filter(([, x]) => x.t !== null).map(([k]) => k.split('\u0000')[0])).size;
    await row(`${name} (${usable} videos usable)`, t, penalty(A3, 0, 1.5));
  }
}

if (want('C')) {
  console.log('--- C. a better-calibrated watch score (proxy): average of the topic-side z-score and a video-side z-score against all knowledge-base topic names');
  const kb = loadKB();
  const names = kb.map((e) => e.name);
  const cohort = () => names.map((n) => E(n));
  let cohortVectors = null;
  const stats = new WeakMap();
  const videoSide = (vector) => {
    if (!stats.has(vector)) { cohortVectors ??= cohort(); const sims = cohortVectors.map((c) => dot(vector, c)); const mu = mean(sims); stats.set(vector, { mu, sd: Math.max(stddev(sims, mu), 0.03) }); }
    return stats.get(vector);
  };
  const snorm = (vector, model) => {
    const { mu, sd } = videoSide(vector);
    let name = -Infinity, term = -Infinity;
    for (const a of model.anchors) {
      const sim = dot(vector, a.vector);
      const score = 0.5 * ((sim - a.mean) / a.std) + 0.5 * ((sim - mu) / sd);
      if (a.kind === 'name') name = Math.max(name, score); else term = Math.max(term, score);
    }
    return Number.isFinite(term) ? Math.max(name, 0.6 * term + 0.4 * name) : name;
  };
  const strong = await loadTable(REP, { scoreVector: snorm, alsoEmbed: names });
  const base = await row('S-norm watch (no transcript)', strong, watch);
  const tau = base.scorer.tau;
  await row('S-norm + transcript: mix 1/3, always on', strong, (x) => (x.t === null ? x.w : (1 - A3) * x.w + A3 * x.t));
  await row('S-norm + transcript: penalty 1/3, always on', strong, penalty(A3));
  await row(`S-norm + transcript: two-sided mix 1/3, |w − ${tau.toFixed(2)}| < 1`, strong, band(A3, 1, 1, tau));
  await row(`S-norm + transcript: penalty 1/3, τ ≤ w < τ+1 (τ = ${tau.toFixed(2)})`, strong, penalty(A3, 0, 1, tau));
  await row(`S-norm + transcript: penalty 1/3, τ ≤ w < τ+1.5`, strong, penalty(A3, 0, 1.5, tau));
  show('S-norm watch -> + penalty 1/3 always on', bootstrapDiff(strong, watch, penalty(A3)));
  show('S-norm watch -> + penalty 1/3, τ ≤ w < τ+1.5', bootstrapDiff(strong, watch, penalty(A3, 0, 1.5, tau)));
  show('S-norm watch -> + mix 1/3 always on', bootstrapDiff(strong, watch, (x) => (x.t === null ? x.w : (1 - A3) * x.w + A3 * x.t)));
}

if (want('D')) {
  console.log('--- D. perfect per-topic calibration: every topic phrasing gets its own best threshold τk for the watch score;');
  console.log('       the transcript rule is then applied around τk and scored at τk (no re-tuning)');
  const tasksW = tasksFor(table, watch);
  const meanOf = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const perTopic = (ruleFor) => meanOf(tasksW.map((task) => {
    const tau = bestTau([task]).tau;
    const r = ruleFor(tau);
    const scores = task.videos.map((v) => r(table.get(`${v.videoId}\u0000${task.phrase}`)));
    return prf(scores, task.labels, tau).f1;
  }));
  console.log(`  watch at per-topic thresholds                      F1 ${pct(perTopic(() => watch))}`);
  for (const [name, f] of [['two-sided mix 1/3, |w − τk| < 1', (tau) => band(A3, 1, 1, tau)], ['penalty 1/3, τk ≤ w < τk+1', (tau) => penalty(A3, 0, 1, tau)], ['penalty 1/3, τk ≤ w < τk+1.5', (tau) => penalty(A3, 0, 1.5, tau)], ['penalty 1/2, τk ≤ w < τk+1.5', (tau) => penalty(0.5, 0, 1.5, tau)], ['rescue only mix 1/3, τk−1 ≤ w < τk', (tau) => band(A3, 1, 0, tau)]]) {
    console.log(`  ${name.padEnd(50)} F1 ${pct(perTopic(f))}`);
  }
  console.log('  (per-topic thresholds are fitted on the same ~13 positives they are scored on, so the watch number is optimistic and leaves little room)');
}
