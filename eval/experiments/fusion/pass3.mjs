// Third pass: the one-sided additive family suggested by the fit. score = t + min(cap, Σ w·relu(s − t)).
import { evidenceFor, summarize, tasksFor, p1, data, pairedBootstrap } from './evalx.mjs';
import { max, avg, topk } from './lib.mjs';

const tier = process.argv[2] ?? 'watch';
const B = await evidenceFor(tier);
const keys = data.topics.map((t) => t.key);
const AGG = {};
const fs = (ev, f) => (ev[f]?.length ? (AGG[f] ?? max)(ev[f]) : null);

/** field weights: bonus = Σ_f β_f · relu(s_f − t) */
export const byField = (beta, cap = Infinity) => (ev) => {
  const t = ev.title[0]; let b = 0;
  for (const [f, w] of Object.entries(beta)) { const s = fs(ev, f); if (s !== null && s > t) b += w * (s - t); }
  return t + Math.min(cap, b);
};
/** rank weights: bonus = Σ_i a_i · (i-th largest positive gap) over the given fields */
export const byRank = (fields, a, cap = Infinity) => (ev) => {
  const t = ev.title[0];
  const gaps = fields.map((f) => fs(ev, f)).filter((s) => s !== null && s > t).map((s) => s - t).sort((x, y) => y - x);
  let b = 0; for (let i = 0; i < Math.min(a.length, gaps.length); i++) b += a[i] * gaps[i];
  return t + Math.min(cap, b);
};
const title = (ev) => ev.title[0];
const baseline = (ev) => Math.max(ev.title[0], ev.comp?.[0] ?? -Infinity);
const S = (rule) => (v, p) => rule(B.evidence(v, p));

console.log(`\n=== ${tier} ===\n${'rule'.padEnd(52)}  mAP  macF1 cvAll   tau | natFP lift>cap`);
function show(label, rule, boot = false) {
  const tasks = tasksFor(S(rule));
  const s = summarize(tasks);
  // "natural" false positives created from weak titles: negatives shown although the title alone is ≥1.5 below the title-only threshold
  let nat = 0, negs = 0;
  for (const t of tasks) t.videos.forEach((v, i) => { if (!t.labels[i]) { negs++; if (t.scores[i] >= s.tau && B.evidence(v, t.phrase).title[0] < TAU_TITLE - 1.5) nat++; } });
  let line = `${label.padEnd(52)} ${p1(s.mAP)} ${p1(s.macroF1)} ${p1(s.cvAll)} ${s.tau.toFixed(2).padStart(5)} | ${String(nat).padStart(4)}`;
  if (boot) { const b = pairedBootstrap(S(rule), S(baseline)); line += `  | vs baseline: ΔmAP ${(b.mAP.mean * 100).toFixed(1)} [${(b.mAP.lo * 100).toFixed(1)}, ${(b.mAP.hi * 100).toFixed(1)}] win ${(b.mAP.pWin * 100).toFixed(0)}%  ΔF1 ${(b.f1.mean * 100).toFixed(1)} [${(b.f1.lo * 100).toFixed(1)}, ${(b.f1.hi * 100).toFixed(1)}] win ${(b.f1.pWin * 100).toFixed(0)}%`; }
  console.log(line);
  return s;
}
const TAU_TITLE = summarize(tasksFor(S(title))).tau;
show('title only', title, true);
show('baseline max(title, comp)', baseline);
console.log('--- comp as the single supporting field ---');
for (const w of [1, 0.85, 0.7, 0.5]) for (const cap of [Infinity, 3, 2]) show(`comp β=${w} cap=${cap}`, byField({ comp: w }, cap), cap === Infinity && w === 0.85);
console.log('--- bare fields, field weights (rounded CV fit: tags .5, desc .25, chapters .15) ---');
const FW = { tags: 0.5, desc: 0.25, chapters: 0.15 };
for (const cap of [Infinity, 4, 3, 2, 1.5, 1]) show(`fieldW cap=${cap}`, byField(FW, cap), cap === Infinity || cap === 3);
show('fieldW equal .3/.3/.3', byField({ tags: 0.3, desc: 0.3, chapters: 0.3 }));
show('fieldW +hashtags .15', byField({ ...FW, hashtags: 0.15 }));
console.log('--- bare fields (desc, tags, chapters, hashtags), rank weights ---');
const F = ['desc', 'tags', 'chapters', 'hashtags'];
for (const a of [[1], [0.5], [0.5, 0.5], [0.5, 0.25], [0.5, 0.3, 0.2], [0.6, 0.3, 0.1], [0.4, 0.3, 0.2, 0.1], [0.34, 0.33, 0.33]]) show(`rankW [${a}]`, byRank(F, a), a.length === 3 && a[0] === 0.5);
for (const cap of [3, 2, 1.5]) show(`rankW [0.5,0.3,0.2] cap=${cap}`, byRank(F, [0.5, 0.3, 0.2], cap));
console.log('--- prefixed fields ---');
show('fieldW ttags .7 tdesc .4 tchapters .12 (sum>1)', byField({ ttags: 0.7, tdesc: 0.4, tchapters: 0.12 }));
show('fieldW ttags .5 tdesc .3 tchapters .1', byField({ ttags: 0.5, tdesc: 0.3, tchapters: 0.1 }), true);
show('rankW prefixed [0.5,0.3,0.2]', byRank(['tdesc', 'ttags', 'tchapters', 'hashtags'], [0.5, 0.3, 0.2]));
console.log('--- comp + bare ---');
show('fieldW comp .4 tags .4 desc .1 chapters .1', byField({ comp: 0.4, tags: 0.4, desc: 0.1, chapters: 0.1 }), true);
show('rankW comp+bare [0.5,0.3,0.2]', byRank([...F, 'comp'], [0.5, 0.3, 0.2]), true);
show('rankW comp+bare [0.5,0.25,0.15,0.1]', byRank([...F, 'comp'], [0.5, 0.25, 0.15, 0.1]));
console.log('--- description aggregation inside fieldW (tags .5, desc .25, chapters .15) ---');
for (const [n, a] of Object.entries({ first: (xs) => xs[0], mean: avg, max, top2: (xs) => avg(topk(xs, 2)) })) { AGG.desc = a; show(`desc agg = ${n}`, byField(FW)); }
delete AGG.desc;
