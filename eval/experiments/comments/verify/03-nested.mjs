// Honest estimate: constants (floor, wmin, top, take) AND threshold chosen on one set of topics, tested on the others.
import { data, prepare, rule, tasks, f1Table, bestIdx, meanOf, TAUS, pc } from './kit.mjs';
const ctx = await prepare();
const ts = tasks();
const keys = [...new Set(ts.map((t) => t.topic))];
const configs = [];
for (const floor of [3.0, 3.25, 3.5, 3.75, 4.0, 4.5]) for (const wmin of [1.5, 2.0, 2.5]) for (const top of [1, 2, 3, 5]) for (const take of [8, 12, 20]) configs.push({ floor, wmin, top, take });
const baseTab = f1Table(ctx.W, ts);
const tabs = configs.map((c) => f1Table(rule(ctx, c), ts));
const defIdx = configs.findIndex((c) => c.floor === 3.5 && c.wmin === 2 && c.top === 3 && c.take === 12);
const sub = (tab, set, inside) => tab.filter((r) => set.has(r.topic) === inside);
const sg = (x) => (x >= 0 ? '+' : '') + (100 * x).toFixed(1);

function experiment(name, folds, fixedTau = null) {
  // folds: [{train:Set, test:Set}]
  const dSel = [], dDef = [], chosen = new Map();
  for (const { train } of folds) {
    const ti = fixedTau === null ? null : TAUS.indexOf(fixedTau);
    const trainScore = (tab) => { const a = sub(tab, train, true); return ti === null ? bestIdx(a) : { i: ti, f1: meanOf(a.map((r) => r.f1[ti])) }; };
    const b = trainScore(baseTab);
    let best = { f1: b.f1, i: b.i, k: -1 };
    tabs.forEach((tab, k) => { const s = trainScore(tab); if (s.f1 > best.f1 + 1e-12) best = { ...s, k }; });
    const testF1 = (tab, i) => meanOf(sub(tab, train, false).map((r) => r.f1[i]));
    const baseTest = testF1(baseTab, b.i);
    dSel.push((best.k < 0 ? baseTest : testF1(tabs[best.k], best.i)) - baseTest);
    const d = trainScore(tabs[defIdx]);
    dDef.push(testF1(tabs[defIdx], d.i) - baseTest);
    const key = best.k < 0 ? 'baseline' : JSON.stringify(configs[best.k]); chosen.set(key, (chosen.get(key) ?? 0) + 1);
  }
  const top = [...chosen.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => `${k} x${n}`).join('; ');
  const q = (xs, p) => [...xs].sort((a, b) => a - b)[Math.floor(p * (xs.length - 1))];
  console.log(`${name.padEnd(46)} selected-on-train: mean ${sg(meanOf(dSel))} (p10 ${sg(q(dSel, 0.1))}, p90 ${sg(q(dSel, 0.9))}, >0 in ${pc(dSel.filter((x) => x > 0).length / dSel.length)}%) | fixed defaults: mean ${sg(meanOf(dDef))} (>0 in ${pc(dDef.filter((x) => x > 0).length / dDef.length)}%)\n      most chosen: ${top}`);
}
const halves = [];
(function rec(start, chosen) { if (chosen.length === 6) { const A = new Set(chosen.map((i) => keys[i])); halves.push({ train: A }); return; } for (let i = start; i < keys.length; i++) rec(i + 1, [...chosen, i]); })(0, []);
const loto = keys.map((k) => ({ train: new Set(keys.filter((x) => x !== k)) }));
console.log('test-topic macroF1 minus baseline (baseline threshold also chosen on the training topics)');
experiment('924 topic halves, tau tuned on train', halves);
experiment('leave-one-topic-out, tau tuned on train', loto);
for (const tau of [2.5, 3.0, 3.5]) { experiment(`924 topic halves, fixed tau ${tau}`, halves, tau); experiment(`leave-one-topic-out, fixed tau ${tau}`, loto, tau); }

// leave-one-topic-out of the DEFAULT rule's gain at best global tau: which topics carry it?
console.log('\ndefault rule: gain in best-threshold macroF1 when one topic is removed from the evaluation');
for (const k of [null, ...keys]) {
  const keep = new Set(keys.filter((x) => x !== k));
  const b = bestIdx(sub(baseTab, keep, true)), r = bestIdx(sub(tabs[defIdx], keep, true));
  const at = (tau) => { const i = TAUS.indexOf(tau); return meanOf(sub(tabs[defIdx], keep, true).map((x) => x.f1[i])) - meanOf(sub(baseTab, keep, true).map((x) => x.f1[i])); };
  console.log(`  without ${(k ?? '(nothing)').padEnd(18)} dBestF1 ${sg(r.f1 - b.f1)}  dF1@3.0 ${sg(at(3))}  dF1@3.5 ${sg(at(3.5))}`);
}
