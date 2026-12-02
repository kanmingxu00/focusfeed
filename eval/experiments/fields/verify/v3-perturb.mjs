// Each constant perturbed; simpler alternatives; bootstrap over topics (the report's bootstrap resampled videos only).
import { build, recipe, REC, data, tasksOf, bestTau, f1At, repeatedCv, loto, personaCv, summary, tauGrid, p1 } from './vlib.mjs';
const W = await build('watch');
const C = await build('card');
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const cardTasks = tasksOf(recipe(C, []));
const cardTau = bestTau(cardTasks).tau;
const base = recipe(W, ['base2']);
const baseTasks = tasksOf(base); const baseRcv = repeatedCv(baseTasks);

function topicBootstrap(tasksA, tasksB, rounds = 1000) {
  // resample the 12 topics with replacement; macroF1 at each system's own best threshold within the resample
  const keys = [...new Set(tasksA.map((t) => t.topic))];
  const gA = tauGrid(tasksA), gB = tauGrid(tasksB);
  const fA = new Map(keys.map((k) => [k, gA.map((tau) => f1At(tasksA.filter((t) => t.topic === k), tau))]));
  const fB = new Map(keys.map((k) => [k, gB.map((tau) => f1At(tasksB.filter((t) => t.topic === k), tau))]));
  let seed = 77; const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
  const d = [];
  for (let r = 0; r < rounds; r++) {
    const pick = keys.map(() => keys[Math.floor(rand() * keys.length)]);
    const best = (f, g) => Math.max(...g.map((_, j) => mean(pick.map((k) => f.get(k)[j]))));
    d.push(best(fB, gB) - best(fA, gA));
  }
  d.sort((a, b) => a - b);
  return { mean: mean(d), lo: d[Math.floor(0.05 * rounds)], hi: d[Math.floor(0.95 * rounds)], pPos: d.filter((x) => x > 0).length / rounds };
}

console.log(`card tau ${cardTau.toFixed(2)}`);
console.log('variant                                  emb  mAP   mF1   cvF1  tau   rcvF1  Δrcv  win%  LOTO  F1@cardTau | topic-bootstrap ΔmF1 vs baseline [90%]  | pAcc  shown hidden');
function line(name, others, h, emb) {
  const sc = recipe(W, others, h);
  const r = summary(sc); const tasks = tasksOf(sc); const rcv = repeatedCv(tasks); const d = rcv.map((x, i) => x - baseRcv[i]);
  const l = mean([...loto(tasks).values()]);
  const tb = topicBootstrap(baseTasks, tasks);
  const pc = personaCv(sc);
  console.log(`${name.padEnd(40)} ${String(emb).padStart(3)} ${p1(r.mAP)} ${p1(r.macroF1)} ${p1(r.cvMacroF1)} ${r.tau.toFixed(2)}  ${p1(mean(rcv))} ${p1(mean(d))} ${String(Math.round(d.filter((x) => x > 0).length / d.length * 100)).padStart(4)}  ${p1(l)}  ${p1(f1At(tasks, cardTau))}      | ${p1(tb.mean)} [${p1(tb.lo)}, ${p1(tb.hi)}] P>0 ${tb.pPos.toFixed(2)} | ${p1((pc.A.accuracy + pc.B.accuracy) / 2)} ${p1((pc.A.wronglyShown + pc.B.wronglyShown) / 2)} ${p1((pc.A.wronglyHidden + pc.B.wronglyHidden) / 2)}`);
}
line('baseline (card + base2)', ['base2'], 0, 2);
line('REC: cat|tags40|desc600 h=0.5', REC, 0.5, 4);
console.log('-- handicap');
for (const h of [0, 0.25, 0.375, 0.625, 0.75, 1.0]) line(`REC h=${h}`, REC, h, 4);
console.log('-- description chars (h=0.5)');
for (const n of [300, 450, 900]) line(`desc${n}`, ['cat', 'tags40', `desc${n}`], 0.5, 4);
console.log('-- tags kept (h=0.5)');
for (const n of [12, 20, 30]) line(`tags${n}`, ['cat', `tags${n}`, 'desc600'], 0.5, 4);
line('tags40 no hashtags', ['cat', 'tags40nohash', 'desc600'], 0.5, 4);
console.log('-- leave one text out (h=0.5)');
line('no category', ['tags40', 'desc600'], 0.5, 3);
line('no tags', ['cat', 'desc600'], 0.5, 3);
line('no description', ['cat', 'tags40'], 0.5, 3);
console.log('-- simpler: one watch-only text');
for (const h of [0, 0.25, 0.5]) line(`card + merged600 (tags+hash+desc600) h=${h}`, ['merged600'], h, 2);
for (const h of [0, 0.25, 0.5]) line(`card + merged300 h=${h}`, ['merged300'], h, 2);
for (const h of [0, 0.5]) line(`card + cat-prefixed merged600 h=${h}`, ['catmerged600'], h, 2);
for (const h of [0, 0.5]) line(`card + cat + merged600 h=${h}`, ['cat', 'merged600'], h, 3);
line('baseline + handicap 0.25', ['base2'], 0.25, 2);
line('baseline + handicap 0.5', ['base2'], 0.5, 2);
