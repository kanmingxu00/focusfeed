// Constant perturbation, simpler variants, placebo (comments of another video), all balanced topic-half splits.
import { evaluatePersonas } from '../../../lib/metrics.mjs';
import { data, prepare, rule, tasks, fixBreak, f1Table, bestIdx, meanOf, TAUS, resolve, pc, DEFAULTS } from './kit.mjs';

const ctx = await prepare();
const ts = tasks();
const keys = [...new Set(ts.map((t) => t.topic))];
// all balanced splits of the 12 topics (462 unordered)
const splits = [];
(function rec(start, chosen) { if (chosen.length === 6) { if (chosen[0] === 0) splits.push(new Set(chosen.map((i) => keys[i]))); return; } for (let i = start; i < keys.length; i++) rec(i + 1, [...chosen, i]); })(0, []);
const cvAll = (tab) => splits.map((A) => { const a = tab.filter((r) => A.has(r.topic)), b = tab.filter((r) => !A.has(r.topic)); const ia = bestIdx(a).i, ib = bestIdx(b).i; return (meanOf(b.map((r) => r.f1[ia])) + meanOf(a.map((r) => r.f1[ib]))) / 2; });
const baseTab = f1Table(ctx.W, ts), baseCv = cvAll(baseTab), baseBest = bestIdx(baseTab);
const personaAt = (s, tau) => evaluatePersonas((video, persona) => resolve({ allow: persona.allowPhrases.map((p) => s(video, p)), block: persona.blockPhrases.map((p) => s(video, p)) }, { tau }), { videos: data.videos, topics: data.topics, personas: data.personas });
const pBase = Object.fromEntries([3.0, 3.5].map((t) => [t, personaAt(ctx.W, t)]));
const f1At = (tab, tau) => meanOf(tab.map((r) => r.f1[TAUS.indexOf(tau)]));
console.log(`splits ${splits.length}. baseline: mAP ${pc(meanOf(baseTab.map((r) => r.ap)))} bestF1 ${pc(baseBest.f1)} @${TAUS[baseBest.i]} F1@2.5 ${pc(f1At(baseTab, 2.5))} F1@3.0 ${pc(f1At(baseTab, 3))} F1@3.5 ${pc(f1At(baseTab, 3.5))} meanCV(462 splits) ${pc(meanOf(baseCv))}; persona acc@3.0 ${pc(pBase[3].accuracy)} @3.5 ${pc(pBase[3.5].accuracy)}`);
console.log('variant'.padEnd(34) + 'dmAP  dBestF1 dF1@2.5 dF1@3.0 dF1@3.5 | dCV(mean over 462) %splits>0 | fix/brk@3.0 (distinct)  @3.5 | dAcc@3.0 dAcc@3.5');
function show(name, score) {
  const tab = f1Table(score, ts), cv = cvAll(tab), b = bestIdx(tab);
  const d = cv.map((x, i) => x - baseCv[i]);
  const fb3 = fixBreak(ctx.W, score, ts, 3.0), fb35 = fixBreak(ctx.W, score, ts, 3.5);
  const sg = (x) => (x >= 0 ? '+' : '') + (100 * x).toFixed(1);
  console.log(name.padEnd(34) + `${sg(meanOf(tab.map((r) => r.ap)) - meanOf(baseTab.map((r) => r.ap))).padEnd(6)}${sg(b.f1 - baseBest.f1).padEnd(8)}${sg(f1At(tab, 2.5) - f1At(baseTab, 2.5)).padEnd(8)}${sg(f1At(tab, 3) - f1At(baseTab, 3)).padEnd(8)}${sg(f1At(tab, 3.5) - f1At(baseTab, 3.5)).padEnd(8)}| ${sg(meanOf(d)).padEnd(8)} ${pc(d.filter((x) => x > 0).length / d.length).padEnd(6)} (min ${sg(Math.min(...d))} max ${sg(Math.max(...d))}) | ${fb3.fix}/${fb3.brk} (${fb3.dfix}/${fb3.dbrk})  ${fb35.fix}/${fb35.brk} (${fb35.dfix}/${fb35.dbrk}) | ${sg(personaAt(score, 3).accuracy - pBase[3].accuracy)} ${sg(personaAt(score, 3.5).accuracy - pBase[3.5].accuracy)}`);
}
show('best.mjs defaults', rule(ctx));
console.log('-- FLOOR (default 3.5)');
for (const floor of [1.75, 2.625, 3.0, 3.25, 3.75, 4.0, 4.375, 5.25]) show(`floor ${floor}`, rule(ctx, { floor }));
console.log('-- WATCH_MIN (default 2.0)');
for (const wmin of [-99, 1.0, 1.5, 2.5, 3.0]) show(`wmin ${wmin}`, rule(ctx, { wmin }));
console.log('-- TAKE (default 12)');
for (const take of [6, 9, 15, 18, 20]) show(`take ${take}`, rule(ctx, { take }));
console.log('-- TOP (default 3)');
for (const top of [1, 2, 4, 5]) show(`top ${top}`, rule(ctx, { top }));
console.log('-- CAP (default 1.5)');
for (const cap of [0.75, 1.0, 2.25, Infinity]) show(`cap ${cap}`, rule(ctx, { cap }));
console.log('-- MIN_COMMENTS (default 3)');
for (const minC of [1, 2, 5]) show(`minC ${minC}`, rule(ctx, { minC }));
console.log('-- simpler variants');
show('no cap, no minC', rule(ctx, { cap: Infinity, minC: 1 }));
show('no cap, no minC, no wmin', rule(ctx, { cap: Infinity, minC: 1, wmin: -99 }));
show('max of 12 (top1), floor 4.5', rule(ctx, { top: 1, floor: 4.5, cap: Infinity, minC: 1 }));
show('max of 12 (top1), floor 4.0', rule(ctx, { top: 1, floor: 4.0, cap: Infinity, minC: 1 }));
show('one param: wmin=floor=3.0?', rule(ctx, { floor: 3.0, wmin: 3.0 }));
show('top3 of 8, floor 3.5', rule(ctx, { take: 8 }));
console.log('-- placebo: comments taken from another video (5 seeded permutations)');
let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
for (let k = 0; k < 5; k++) {
  const perm = data.videos.map((_, i) => i); for (let i = perm.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  const pctx = await prepare({ permute: perm });
  show(`placebo ${k}`, (v, p) => rule({ W: ctx.W, CS: pctx.CS })(v, p));
}
