// E/F/H: simpler alternatives, paired bootstrap, score inflation with the number of sources, close-call cascade.
import { averagePrecision, prf } from '../../../lib/metrics.mjs';
import { data, EV, REPORTED, TITLE, evidence, fuse, agg, baselineScore, tasksFor, summarize, f1At, officialTier, p1, avg, sdOf, rng } from './vlib.mjs';

const N = REPORTED.nulls, S = REPORTED.sources;
const votes = (cfg) => (tier) => (v, p) => fuse(evidence(v, p, tier), cfg).score;
const pickN = (fs) => Object.fromEntries(fs.map((f) => [f, N[f]]));
const pickS = (fs) => Object.fromEntries(fs.map((f) => [f, S[f]]));
// merged tags+hashtags: one source = the better of the two (both are single pieces with near-title nulls)
const merged = (cfg) => (tier) => (v, p) => { const ev = { ...evidence(v, p, tier) }; const th = [...(ev.tags ?? []), ...(ev.hashtags ?? [])]; delete ev.tags; delete ev.hashtags; if (th.length) ev.tags = [Math.max(...th)]; return fuse(ev, cfg).score; };
// baseline-anchored: keep today's watch score, let only the fetched extras vote on top of it
const baseAnch = (cfg) => (tier) => (v, p) => { const ev = evidence(v, p, tier); const b = Math.max(ev.title[0], ...(ev.comp ?? [])); return fuse({ ...ev, title: [b] }, cfg).score; };
const EX = ['comments', 'channel', 'transcript'];
const RULES = {
  'baseline (today)': (tier) => baselineScore(tier),
  'RECOMMENDED: K=3, 14 constants': votes(REPORTED),
  'K=4, 14 constants': votes({ ...REPORTED, K: 4 }),
  'S1 raw K=3, 0 constants': votes({ ...REPORTED, nulls: null }),
  'S2 K=3, constants for multi-piece sources only (8)': votes({ ...REPORTED, nulls: pickN(['desc', 'comments', 'channel', 'transcript']) }),
  'S3 K=3, description = first chunk, extras null-matched (6)': votes({ sources: { ...S, desc: 'first' }, nulls: pickN(EX), K: 3 }),
  'S4 K=3, tags+hashtags merged into one source': merged(REPORTED),
  'S5 K=3 merged tags+hashtags, desc first chunk, extras matched (6)': merged({ sources: { ...S, desc: 'first' }, nulls: pickN(EX), K: 3 }),
  'S6 baseline score + votes from extras only (K=3, 6 constants)': baseAnch({ sources: pickS(EX), nulls: pickN(EX), K: 3 }),
  'S7 baseline score + votes from all 7 sources (K=3)': baseAnch(REPORTED),
};

const quickAttack = (score, tier, tau, makeEvScore) => 0;
console.log('rule'.padEnd(64) + ' | watch: mAP macroF1 cvAll ownτ F1@2.67 F1@2.93 | watch+all: mAP macroF1 cvAll ownτ F1@2.67 F1@2.93');
const M = {};
for (const [name, mk] of Object.entries(RULES)) {
  const cells = [];
  for (const tier of ['watch', 'watch+all']) {
    const sc = mk(tier); const tasks = tasksFor(sc); const s = summarize(tasks);
    M[`${name}|${tier}`] = { sc, tasks, s };
    cells.push(`${p1(s.mAP)} ${p1(s.macroF1)} ${p1(s.cvAll)} ${s.tau.toFixed(2)} ${p1(f1At(tasks, 2.67))} ${p1(f1At(tasks, 2.93))}`);
  }
  console.log(`${name.padEnd(64)} | ${cells.join(' | ')}`);
}

console.log('\n=== personas (official, cross-validated across halves) ===');
for (const name of ['baseline (today)', 'RECOMMENDED: K=3, 14 constants', 'S1 raw K=3, 0 constants', 'S4 K=3, tags+hashtags merged into one source', 'S5 K=3 merged tags+hashtags, desc first chunk, extras matched (6)', 'S6 baseline score + votes from extras only (K=3, 6 constants)', 'K=4, 14 constants']) for (const tier of ['watch', 'watch+all']) {
  const o = await officialTier(M[`${name}|${tier}`].sc);
  console.log(`${name.padEnd(64)} ${tier.padEnd(10)} cv ${p1(o.cvMacroF1)} | acc ${p1(o.persona.accuracy)} shown ${p1(o.persona.wronglyShown)} hidden ${p1(o.persona.wronglyHidden)} | A ${p1(o.halfA.acc)} B ${p1(o.halfB.acc)}`);
}

console.log('\n=== paired bootstrap over videos (500 resamples, 90% interval); F1 at each rule\'s full-sample threshold ===');
function boot(a, b, B = 500) {
  const rand = rng(11);
  const ta = a.tasks, tb = b.tasks; // same task order and same usable videos per task
  const dAP = [], dF1 = [];
  const idxOf = new Map(data.videos.map((v, i) => [v.videoId, i]));
  for (let k = 0; k < B; k++) {
    const count = new Array(data.videos.length).fill(0);
    for (let i = 0; i < data.videos.length; i++) count[Math.floor(rand() * data.videos.length)]++;
    const one = (t, tau) => { const sc = [], lb = []; t.videos.forEach((v, i) => { for (let c = count[idxOf.get(v.videoId)]; c > 0; c--) { sc.push(t.scores[i]); lb.push(t.labels[i]); } }); return lb.some(Boolean) ? [averagePrecision(sc, lb), prf(sc, lb, tau).f1] : null; };
    const ra = ta.map((t) => one(t, a.s.tau)), rb = tb.map((t) => one(t, b.s.tau));
    const ok = ra.map((x, i) => x && rb[i]).map(Boolean);
    dAP.push(avg(ra.filter((_, i) => ok[i]).map((x) => x[0])) - avg(rb.filter((_, i) => ok[i]).map((x) => x[0])));
    dF1.push(avg(ra.filter((_, i) => ok[i]).map((x) => x[1])) - avg(rb.filter((_, i) => ok[i]).map((x) => x[1])));
  }
  const q = (xs, p) => [...xs].sort((x, y) => x - y)[Math.floor(p * (xs.length - 1))];
  const f = (xs) => `${(avg(xs) * 100).toFixed(1)} [${(q(xs, 0.05) * 100).toFixed(1)}, ${(q(xs, 0.95) * 100).toFixed(1)}] win ${(100 * xs.filter((x) => x > 0).length / xs.length).toFixed(0)}%`;
  return `ΔmAP ${f(dAP)} | ΔmacroF1 ${f(dF1)}`;
}
const R = 'RECOMMENDED: K=3, 14 constants';
for (const tier of ['watch', 'watch+all']) {
  console.log(`${tier}: recommended − baseline: ${boot(M[`${R}|${tier}`], M[`baseline (today)|${tier}`])}`);
  for (const alt of ['S1 raw K=3, 0 constants', 'S4 K=3, tags+hashtags merged into one source', 'S5 K=3 merged tags+hashtags, desc first chunk, extras matched (6)', 'S6 baseline score + votes from extras only (K=3, 6 constants)', 'K=4, 14 constants'])
    console.log(`${tier}: recommended − [${alt}]: ${boot(M[`${R}|${tier}`], M[`${alt}|${tier}`])}`);
}

console.log('\n=== score inflation: unrelated (cohort A) topic × video pairs, label-free ===');
for (const [name, cfg] of [['recommended', REPORTED], ['raw K=3', { ...REPORTED, nulls: null }]]) {
  for (const tier of ['card', 'watch', 'watch+all']) {
    const xs = []; for (const v of data.videos) for (const p of EV.cohortA) xs.push(fuse(evidence(v, p, tier), cfg).score);
    xs.sort((a, b) => a - b);
    console.log(`${name.padEnd(12)} ${tier.padEnd(10)} mean ${avg(xs).toFixed(2)} sd ${sdOf(xs).toFixed(2)} p95 ${xs[Math.floor(0.95 * xs.length)].toFixed(2)} p99 ${xs[Math.floor(0.99 * xs.length)].toFixed(2)} | share ≥2.67: ${p1(xs.filter((x) => x >= 2.67).length / xs.length)}  ≥2.93: ${p1(xs.filter((x) => x >= 2.93).length / xs.length)}`);
  }
}
{
  const by = {};
  for (const v of data.videos) for (const p of EV.cohortA) { const ev = evidence(v, p, 'watch+all'); const n = Object.keys(S).filter((f) => ev[f]?.length).length; (by[n] ??= []).push(fuse(ev, REPORTED).score - ev.title[0]); }
  console.log('recommended, watch+all: mean bonus over the title by number of sources present:', Object.entries(by).map(([n, xs]) => `${n} sources (${xs.length / EV.cohortA.length} videos): +${avg(xs).toFixed(2)}`).join('  '));
  const byW = {};
  for (const v of data.videos) for (const p of EV.cohortA) { const ev = evidence(v, p, 'watch'); const n = Object.keys(S).filter((f) => ev[f]?.length).length; (byW[n] ??= []).push(fuse(ev, REPORTED).score - ev.title[0]); }
  console.log('recommended, watch    : mean bonus over the title by number of sources present:', Object.entries(byW).map(([n, xs]) => `${n} sources (${xs.length / EV.cohortA.length} videos): +${avg(xs).toFixed(2)}`).join('  '));
}
// evaluation negatives: false-positive rate at a fixed threshold per tier
for (const tau of [2.67, 2.93]) console.log(`eval pairs at τ=${tau}: ` + ['card', 'watch', 'watch+all'].map((tier) => { const t = tasksFor((v, p) => fuse(evidence(v, p, tier), REPORTED).score); let fp = 0, n = 0, tp = 0, pn = 0; for (const x of t) x.scores.forEach((s, i) => { if (x.labels[i]) { pn++; if (s >= tau) tp++; } else { n++; if (s >= tau) fp++; } }); return `${tier}: FPR ${(100 * fp / n).toFixed(2)}% recall ${p1(tp / pn)}`; }).join(' | '));

console.log('\n=== close-call cascade: watch score, replaced by the watch+all score when within ±band of τ ===');
const sW = M[`${R}|watch`].sc, sA = M[`${R}|watch+all`].sc, bW = M['baseline (today)|watch'].sc, s6 = M['S6 baseline score + votes from extras only (K=3, 6 constants)|watch+all'].sc;
const phrases = EV.evalPhrases;
for (const tau of [2.67, 2.93]) for (const band of [0, 0.5, 1, 1.5, 99]) {
  const out = [];
  for (const [name, first, second] of [['votes→votes+extras', sW, sA], ['baseline→baseline+extra votes (S6)', bW, s6]]) {
    const sc = (v, p) => (Math.abs(first(v, p) - tau) <= band ? second(v, p) : first(v, p));
    const tasks = tasksFor(sc); let hit = 0, n = 0; const vids = new Set();
    for (const v of data.videos) for (const p of phrases) { n++; if (Math.abs(first(v, p) - tau) <= band) { hit++; vids.add(v.videoId); } }
    // a realistic user has ~3 topics: share of videos that need a fetch for at least one of 3 random phrasings ≈ estimated from first-phrasing triples
    out.push(`${name}: F1 ${p1(f1At(tasks, tau))} mAP ${p1(summarize(tasks).mAP)} pairs ${p1(hit / n)}%`);
  }
  console.log(`τ ${tau} band ±${band}: ${out.join(' | ')}`);
}
