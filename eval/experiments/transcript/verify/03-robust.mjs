// Per phrasing, all topic-half splits, leave-one-topic-out, product-faithful gate (centre = applied threshold), bootstrap, nested CV of constants.
import { evaluateScorer } from '../../../lib/metrics.mjs';
import { DATA, buildTables, rule, tasksFor, macroF1At, prf, meanOf } from './lib.mjs';

const tb = await buildTables({ rec: {} });
const t = tb.t('rec');
const rec = (opt = {}) => (v, p) => rule(tb.w(v, p), t(v, p), opt);
const P = (x) => (x * 100).toFixed(1);
const { videos, topics } = DATA;

console.log('== per phrasing index (scorer metrics; threshold re-tuned per row)');
for (const ph of [[0], [1], [2]]) {
  const a = evaluateScorer(tb.w, { videos, topics, phrasings: ph }), b = evaluateScorer(rec(), { videos, topics, phrasings: ph });
  console.log(`  phrasing ${ph[0]}: watch mAP ${P(a.mAP)} macroF1 ${P(a.macroF1)} cv ${P(a.cvMacroF1)}  ->  rec mAP ${P(b.mAP)} macroF1 ${P(b.macroF1)} cv ${P(b.cvMacroF1)}   (d macroF1 ${(100 * (b.macroF1 - a.macroF1)).toFixed(1)}, d cv ${(100 * (b.cvMacroF1 - a.cvMacroF1)).toFixed(1)})`);
}

// --- every 6/6 split of the 12 topics for the cross-validated threshold
const taus = []; for (let x = 1.5; x <= 4.5001; x += 0.05) taus.push(+x.toFixed(2));
const keys = topics.map((x) => x.key);
function cvAllSplits(tasks, f1AtTau /* (task, tau) => f1 */) {
  const table = new Map(tasks.map((task) => [task, taus.map((tau) => f1AtTau(task, tau))]));
  const byTopic = new Map(keys.map((k) => [k, tasks.filter((x) => x.topic === k)]));
  const out = [];
  for (let mask = 0; mask < 1 << 12; mask++) {
    let bits = 0; for (let i = 0; i < 12; i++) if (mask >> i & 1) bits++;
    if (bits !== 6 || !(mask & 1)) continue; // each unordered split once
    const A = keys.filter((_, i) => mask >> i & 1).flatMap((k) => byTopic.get(k)), B = keys.filter((_, i) => !(mask >> i & 1)).flatMap((k) => byTopic.get(k));
    const fit = (train, test) => { let best = -1, bi = 0; taus.forEach((_, i) => { const m = meanOf(train.map((x) => table.get(x)[i])); if (m > best) { best = m; bi = i; } }); return meanOf(test.map((x) => table.get(x)[bi])); };
    out.push((fit(A, B) + fit(B, A)) / 2);
  }
  return out;
}
const q = (xs, p) => [...xs].sort((a, b) => a - b)[Math.floor(p * (xs.length - 1))];
const tw = tasksFor(tb.w), tr = tasksFor(rec());
const fixedF1 = (task, tau) => prf(task.scores, task.labels, tau).f1;
// product-faithful: the gate is centred on the threshold that is actually applied
const idx = new Map(tr.map((task) => [task, task.videos.map((v) => ({ w: tb.w(v, task.phrase), t: t(v, task.phrase) }))]));
const faithful = (opt = {}) => (task, tau) => prf(idx.get(task).map((x) => rule(x.w, x.t, { ...opt, centre: tau })), task.labels, tau).f1;
const cw = cvAllSplits(tw, fixedF1), cr = cvAllSplits(tr, fixedF1), cf = cvAllSplits(tr, faithful()), cfa = cvAllSplits(tr, faithful({ side: 'above' })), cfi = cvAllSplits(tr, faithful({ band: Infinity }));
const diff = (a, b) => a.map((x, i) => x - b[i]);
const summ = (name, xs) => console.log(`  ${name.padEnd(52)} mean ${P(meanOf(xs))}  5%..95% ${P(q(xs, 0.05))}..${P(q(xs, 0.95))}  min ${P(Math.min(...xs))}`);
console.log(`== cross-validated macroF1 over all ${cw.length} topic-half splits (threshold grid 1.5..4.5 step 0.05)`);
summ('watch', cw); summ('rec, gate fixed at 2.8 (as in best.mjs)', cr); summ('rec, gate centred on the applied threshold', cf); summ('rec above-only, gate centred on applied threshold', cfa); summ('always on (no gate)', cfi);
summ('GAIN rec(2.8) - watch', diff(cr, cw)); summ('GAIN rec(faithful) - watch', diff(cf, cw)); summ('GAIN above-only(faithful) - watch', diff(cfa, cw));
console.log(`  share of splits where rec(faithful) > watch: ${P(diff(cf, cw).filter((x) => x > 0).length / cw.length)}%; gain > 1.5pt: ${P(diff(cf, cw).filter((x) => x > 0.015).length / cw.length)}%`);

console.log('== fixed-threshold macroF1, gate centred on the applied threshold (no re-tuning at all)');
for (const tau of [2.0, 2.4, 2.6, 2.8, 3.0, 3.2, 3.6, 4.0]) {
  const a = meanOf(tw.map((x) => fixedF1(x, tau))), b = meanOf(tr.map((x) => faithful()(x, tau))), c = meanOf(tr.map((x) => faithful({ side: 'above' })(x, tau))), d = meanOf(tr.map((x) => faithful({ band: Infinity })(x, tau)));
  console.log(`  tau ${tau.toFixed(1)}: watch ${P(a)}  rec ${P(b)} (${(100 * (b - a)).toFixed(1)})  above-only ${P(c)} (${(100 * (c - a)).toFixed(1)})  always-on ${P(d)}`);
}

console.log('== per topic F1 at ONE fixed threshold 2.8 for both (their per-topic table compares 2.80 with 3.06)');
const perTopic = (tasks, f) => { const m = new Map(); for (const x of tasks) { const a = m.get(x.topic) ?? []; a.push(f(x)); m.set(x.topic, a); } return m; };
const pw = perTopic(tw, (x) => prf(x.scores, x.labels, 2.8)), pr = perTopic(tr, (x) => prf(idx.get(x).map((y) => rule(y.w, y.t)), x.labels, 2.8));
const gains = [];
for (const k of keys) {
  const a = pw.get(k), b = pr.get(k); const s = (xs, f) => xs.reduce((u, x) => u + x[f], 0);
  const g = meanOf(b.map((x) => x.f1)) - meanOf(a.map((x) => x.f1)); gains.push([k, g]);
  console.log(`  ${k.padEnd(18)} F1 ${P(meanOf(a.map((x) => x.f1))).padStart(5)} -> ${P(meanOf(b.map((x) => x.f1))).padStart(5)} (${(100 * g).toFixed(1).padStart(5)})   fp ${s(a, 'fp')} -> ${s(b, 'fp')}   fn ${s(a, 'fn')} -> ${s(b, 'fn')}   (summed over 3 phrasings)`);
}
console.log(`  macro gain at tau 2.8: ${(100 * meanOf(gains.map((x) => x[1]))).toFixed(1)}; topics improved >1pt: ${gains.filter((x) => x[1] > 0.01).length}, worse >1pt: ${gains.filter((x) => x[1] < -0.01).length}`);

console.log('== leave one topic out (macroF1 at re-tuned global threshold, over the remaining 11 topics)');
for (const k of keys) {
  const sub = topics.filter((x) => x.key !== k);
  const a = evaluateScorer(tb.w, { videos, topics: sub }), b = evaluateScorer(rec(), { videos, topics: sub });
  console.log(`  without ${k.padEnd(18)} watch ${P(a.macroF1)} cv ${P(a.cvMacroF1)} -> rec ${P(b.macroF1)} cv ${P(b.cvMacroF1)}   d ${(100 * (b.macroF1 - a.macroF1)).toFixed(1)} / cv ${(100 * (b.cvMacroF1 - a.cvMacroF1)).toFixed(1)}`);
}
{ const drop = ['programming', 'learn-chinese', 'learn-spanish']; const sub = topics.filter((x) => !drop.includes(x.key));
  const a = evaluateScorer(tb.w, { videos, topics: sub }), b = evaluateScorer(rec(), { videos, topics: sub });
  console.log(`  without ${drop.join('+')}: watch ${P(a.macroF1)} cv ${P(a.cvMacroF1)} -> rec ${P(b.macroF1)} cv ${P(b.cvMacroF1)}`); }

console.log('== paired bootstrap (500 resamples), macroF1 at fixed tau 2.8, gate at 2.8');
let seed = 777; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const f1Of = (rows) => { let tp = 0, fp = 0, fn = 0; for (const [s, l, n] of rows) { if (!n) continue; if (s && l) tp += n; else if (s) fp += n; else if (l) fn += n; } const p = tp + fp ? tp / (tp + fp) : 1, r = tp + fn ? tp / (tp + fn) : 1; return p + r ? 2 * p * r / (p + r) : 0; };
function boot(resampleTopics) {
  const ds = [];
  for (let b = 0; b < 500; b++) {
    const count = new Map(); for (let i = 0; i < videos.length; i++) { const v = videos[Math.floor(rnd() * videos.length)].videoId; count.set(v, (count.get(v) ?? 0) + 1); }
    const tk = resampleTopics ? keys.map(() => keys[Math.floor(rnd() * keys.length)]) : keys;
    let dsum = 0, n = 0;
    for (const k of tk) for (const task of tr.filter((x) => x.topic === k)) {
      const ix = idx.get(task);
      const a = f1Of(task.videos.map((v, i) => [ix[i].w >= 2.8, task.labels[i], count.get(v.videoId) ?? 0]));
      const c = f1Of(task.videos.map((v, i) => [rule(ix[i].w, ix[i].t) >= 2.8, task.labels[i], count.get(v.videoId) ?? 0]));
      dsum += c - a; n++;
    }
    ds.push(dsum / n);
  }
  return ds;
}
for (const [name, rt] of [['videos resampled', false], ['videos AND topics resampled', true]]) { const d = boot(rt); console.log(`  ${name}: mean ${(100 * meanOf(d)).toFixed(1)}  90% [${(100 * q(d, 0.05)).toFixed(1)}, ${(100 * q(d, 0.95)).toFixed(1)}]  positive in ${P(d.filter((x) => x > 0).length / d.length)}%`); }

console.log('== nested CV: (beta, neutral, tau) chosen on one topic half, applied to the other (harness halves), gate centred on tau, band 1');
const halfA = new Set(keys.filter((_, i) => i % 2 === 0));
const A = tr.filter((x) => halfA.has(x.topic)), B = tr.filter((x) => !halfA.has(x.topic));
const grid = []; for (const beta of [0, 0.25, 0.5, 0.75, 1]) for (const neutral of [1, 1.5, 2, 2.5, 3]) for (const tau of taus) grid.push({ beta, neutral, tau });
const f1cfg = (tasks, g) => meanOf(tasks.map((x) => prf(idx.get(x).map((y) => rule(y.w, y.t, { beta: g.beta, neutral: g.neutral, centre: g.tau })), x.labels, g.tau).f1));
const fitOn = (train) => grid.map((g) => ({ g, f: f1cfg(train, g) })).sort((a, b) => b.f - a.f)[0].g;
const fitTau = (train) => taus.map((tau) => ({ tau, f: meanOf(train.map((x) => fixedF1({ scores: idx.get(x).map((y) => y.w), labels: x.labels }, tau))) })).sort((a, b) => b.f - a.f)[0].tau;
const gA = fitOn(A), gB = fitOn(B), tA = fitTau(A), tB = fitTau(B);
const wCV = (meanOf(B.map((x) => prf(idx.get(x).map((y) => y.w), x.labels, tA).f1)) + meanOf(A.map((x) => prf(idx.get(x).map((y) => y.w), x.labels, tB).f1))) / 2;
console.log(`  fitted on A: ${JSON.stringify(gA)} -> on B ${P(f1cfg(B, gA))};  fitted on B: ${JSON.stringify(gB)} -> on A ${P(f1cfg(A, gB))};  nested cv ${P((f1cfg(B, gA) + f1cfg(A, gB)) / 2)}  vs watch cv ${P(wCV)} (tau ${tA}, ${tB})`);
const dflt = (tau) => ({ beta: 0.5, neutral: 2, tau });
const tauRecA = taus.map((tau) => ({ tau, f: f1cfg(A, dflt(tau)) })).sort((a, b) => b.f - a.f)[0].tau, tauRecB = taus.map((tau) => ({ tau, f: f1cfg(B, dflt(tau)) })).sort((a, b) => b.f - a.f)[0].tau;
console.log(`  defaults (0.5, 2.0), only tau cross-fitted: tauA ${tauRecA} -> B ${P(f1cfg(B, dflt(tauRecA)))}; tauB ${tauRecB} -> A ${P(f1cfg(A, dflt(tauRecB)))}; cv ${P((f1cfg(B, dflt(tauRecA)) + f1cfg(A, dflt(tauRecB))) / 2)}`);
