// Stress tests A–C,G: per phrasing, per persona half, constant perturbations, null-constant provenance, threshold stability.
import { E, dot, embedAll } from '../../../lib/embed.mjs';
import { data, EV, REPORTED, scorer, baselineScore, tasksFor, summarize, f1At, official, officialTier, nullStats, p1, avg } from './vlib.mjs';

const TIERS = ['watch', 'watch+all'];
const rec = (tier) => scorer(REPORTED, tier);
const line = (name, s, extra = '') => console.log(`${name.padEnd(58)} mAP ${p1(s.mAP)}  macroF1 ${p1(s.macroF1)}  cvAll ${p1(s.cvAll)}  tau ${s.tau.toFixed(2)} ${extra}`);

console.log('=== A. per phrasing index (official evaluateScorer + cvAll) ===');
for (const tier of TIERS) for (const i of [0, 1, 2]) {
  const cells = [];
  for (const [name, sc] of [['baseline', baselineScore(tier)], ['recommended', rec(tier)]]) {
    const o = await official(sc, { phrasings: [i] });
    const s = summarize(tasksFor(sc, { phrasings: [i] }));
    cells.push(`${name}: mAP ${p1(o.mAP)} macroF1 ${p1(o.macroF1)} cv ${p1(o.cvMacroF1)} cvAll ${p1(s.cvAll)}`);
  }
  console.log(`${tier.padEnd(10)} phrasing ${i} | ${cells.join(' | ')}`);
}

console.log('\n=== B. personas (official evaluateTier, thresholds tuned on the other half) ===');
for (const tier of ['card', ...TIERS]) for (const [name, sc] of [['baseline', baselineScore(tier)], ['recommended', rec(tier)]]) {
  const o = await officialTier(sc);
  console.log(`${tier.padEnd(10)} ${name.padEnd(12)} acc ${p1(o.persona.accuracy)} shown ${p1(o.persona.wronglyShown)} hidden ${p1(o.persona.wronglyHidden)} | half A acc ${p1(o.halfA.acc)} shown ${p1(o.halfA.shown)} hidden ${p1(o.halfA.hidden)} | half B acc ${p1(o.halfB.acc)} shown ${p1(o.halfB.shown)} hidden ${p1(o.halfB.hidden)} | by phrasing ${o.byPhrasing.map(p1).join(' ')} | cv ${p1(o.cvMacroF1)}`);
}

console.log('\n=== C. perturbations of each constant ===');
const W = (K, scale = 1) => Array(K).fill(scale / K);
const scaleNulls = (dm, ds) => Object.fromEntries(Object.entries(REPORTED.nulls).map(([f, [m, s]]) => [f, [m + dm, s * ds]]));
const VAR = {
  'recommended (K=3, reported constants)': REPORTED,
  'K=2': { ...REPORTED, K: 2 },
  'K=4': { ...REPORTED, K: 4 },
  'K=5': { ...REPORTED, K: 5 },
  'vote weight ×0.5 (1/6 each)': { ...REPORTED, weights: W(3, 0.5) },
  'vote weight ×0.75 (1/4 each)': { ...REPORTED, weights: W(3, 0.75) },
  'vote weight ×1.25': { ...REPORTED, weights: W(3, 1.25) },
  'vote weight ×1.5 (1/2 each)': { ...REPORTED, weights: W(3, 1.5) },
  'all source sd ×0.5': { ...REPORTED, nulls: scaleNulls(0, 0.5) },
  'all source sd ×0.75': { ...REPORTED, nulls: scaleNulls(0, 0.75) },
  'all source sd ×1.25': { ...REPORTED, nulls: scaleNulls(0, 1.25) },
  'all source sd ×1.5': { ...REPORTED, nulls: scaleNulls(0, 1.5) },
  'all source means −1.0': { ...REPORTED, nulls: scaleNulls(-1, 1) },
  'all source means −0.5': { ...REPORTED, nulls: scaleNulls(-0.5, 1) },
  'all source means +0.5': { ...REPORTED, nulls: scaleNulls(0.5, 1) },
  'all source means +1.0': { ...REPORTED, nulls: scaleNulls(1, 1) },
  'raw scores (no constants at all)': { ...REPORTED, nulls: null },
  'constants only for multi-piece sources (8 numbers)': { ...REPORTED, nulls: Object.fromEntries(Object.entries(REPORTED.nulls).filter(([f]) => ['desc', 'comments', 'channel', 'transcript'].includes(f))) },
  'two-sided': { ...REPORTED, twoSided: true },
  'cap 2': { ...REPORTED, cap: 2 },
};
// each constant on its own, ±50%
for (const f of Object.keys(REPORTED.nulls)) for (const [dm, ds, tag] of [[-1, 1, 'mean −1'], [1, 1, 'mean +1'], [0, 0.5, 'sd ×0.5'], [0, 1.5, 'sd ×1.5']]) {
  const n = { ...REPORTED.nulls, [f]: [REPORTED.nulls[f][0] + dm, REPORTED.nulls[f][1] * ds] };
  VAR[`only ${f}: ${tag}`] = { ...REPORTED, nulls: n };
}
// provenance of the null constants
const src = REPORTED.sources;
const pack = (n) => Object.fromEntries(Object.keys(src).map((f) => [f, n[f]]));
VAR['nulls from cohort B (58 other KB topics)'] = { ...REPORTED, nulls: pack(nullStats(src, EV.cohortB)) };
await embedAll([...EV.cohortA, ...EV.cohortB, ...EV.evalPhrases]);
const near = (name) => Math.max(...EV.evalPhrases.map((p) => dot(E(name), E(p))));
const clean = [...EV.cohortA, ...EV.cohortB].filter((n) => near(n) < 0.3);
console.log(`(cohort A∪B: ${EV.cohortA.length + EV.cohortB.length} topics; ${clean.length} have cosine < 0.3 to every evaluation phrasing; removed e.g. ${[...EV.cohortA, ...EV.cohortB].filter((n) => near(n) >= 0.3).slice(0, 14).join(', ')})`);
VAR['nulls from KB cohort with eval-related topics removed'] = { ...REPORTED, nulls: pack(nullStats(src, clean)) };
console.log('   cleaned-cohort nulls:', Object.entries(nullStats(src, clean)).map(([f, [m, s]]) => `${f} ${m.toFixed(2)}/${s.toFixed(2)}`).join('  '));
// "online": nulls from the evaluation pairs themselves
VAR['online: nulls from the evaluation topic × video pairs'] = { ...REPORTED, nulls: pack(nullStats(src, EV.evalPhrases)) };

const joint = {};
for (const [name, cfg] of Object.entries(VAR)) {
  const cells = [];
  for (const tier of TIERS) { const s = summarize(tasksFor(scorer(cfg, tier))); cells.push(`${tier}: ${p1(s.mAP)} ${p1(s.macroF1)} ${p1(s.cvAll)} τ${s.tau.toFixed(2)}`); }
  console.log(`${name.padEnd(58)} ${cells.join(' | ')}`);
}

// cross-fitted nulls: constants measured on one half of the videos, applied to the other half (and vice versa)
{
  const even = data.videos.filter((_, i) => i % 2 === 0), odd = data.videos.filter((_, i) => i % 2 === 1);
  const nE = pack(nullStats(src, EV.cohortA, even)), nO = pack(nullStats(src, EV.cohortA, odd));
  const isEven = new Set(even.map((v) => v.videoId));
  const cells = [];
  for (const tier of TIERS) {
    const a = scorer({ ...REPORTED, nulls: nO }, tier), b = scorer({ ...REPORTED, nulls: nE }, tier);
    const s = summarize(tasksFor((v, p) => (isEven.has(v.videoId) ? a(v, p) : b(v, p))));
    cells.push(`${tier}: ${p1(s.mAP)} ${p1(s.macroF1)} ${p1(s.cvAll)} τ${s.tau.toFixed(2)}`);
  }
  console.log(`${'cross-fitted nulls (other half of the videos)'.padEnd(58)} ${cells.join(' | ')}`);
}

console.log('\n=== C2. chunking / piece-count changes (reported constants kept vs constants re-measured on cohort A) ===');
const CH = {
  'description: 6 chunks of 150 (max)': { desc150: 'max' },
  'description: 2 chunks of 450 (max)': { desc450: 'max' },
  'description: first chunk only': { desc: 'first' },
  'tags: first 6': { tags6: 'first' },
  'comments: top-3 of first 10': { comments: 'top3@10' },
  'comments: top-3 of first 5': { comments: 'top3@5' },
  'channel: top-3 of first 7': { channel: 'top3@7' },
  'transcript: 10 chunks of 300 (top-2)': { transcript300: 'top2' },
  'transcript: 3 chunks of 900 (top-2)': { transcript900: 'top2' },
  'transcript: first 3 chunks of 600 (top-2)': { transcript: 'top2@3' },
};
const baseName = (f) => f.replace(/\d+$/, '');
for (const [name, change] of Object.entries(CH)) {
  const sources = { ...REPORTED.sources };
  const keep = { ...REPORTED.nulls };
  for (const [f, a] of Object.entries(change)) { delete sources[baseName(f)]; delete keep[baseName(f)]; sources[f] = a; keep[f] = REPORTED.nulls[baseName(f)]; }
  const fresh = nullStats(sources, EV.cohortA);
  const cells = [];
  for (const tier of TIERS) {
    const s1 = summarize(tasksFor(scorer({ sources, nulls: keep, K: 3 }, tier)));
    const s2 = summarize(tasksFor(scorer({ sources, nulls: fresh, K: 3 }, tier)));
    cells.push(`${tier}: stale ${p1(s1.mAP)} ${p1(s1.macroF1)} ${p1(s1.cvAll)} | re-measured ${p1(s2.mAP)} ${p1(s2.macroF1)} ${p1(s2.cvAll)}`);
  }
  console.log(`${name.padEnd(44)} ${cells.join(' || ')}`);
}

console.log('\n=== G. one threshold across tiers? ===');
const ALLT = ['card', 'watch', 'watch+comments', 'watch+channel', 'watch+transcript', 'watch+all'];
for (const [name, mk] of [['recommended', (t) => scorer(REPORTED, t)], ['raw K=3', (t) => scorer({ ...REPORTED, nulls: null }, t)], ['baseline', (t) => baselineScore(t)]]) {
  const tasks = Object.fromEntries(ALLT.map((t) => [t, tasksFor(mk(t))]));
  const own = Object.fromEntries(ALLT.map((t) => [t, summarize(tasks[t])]));
  // joint threshold: best mean macroF1 over card, watch, watch+all
  let best = { tau: 0, v: -1 };
  for (let tau = 1.5; tau <= 5; tau += 0.01) { const v = avg(['card', 'watch', 'watch+all'].map((t) => f1At(tasks[t], tau))); if (v > best.v) best = { tau, v }; }
  console.log(`${name.padEnd(12)} joint τ ${best.tau.toFixed(2)} | ` + ALLT.map((t) => `${t}: own τ ${own[t].tau.toFixed(2)} F1 ${p1(own[t].macroF1)} → at joint ${p1(f1At(tasks[t], best.tau))}`).join(' | '));
}
