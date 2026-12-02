// (1) Embedding noise: the quantized model returns slightly different vectors per batch (cosine ≈ 0.998, see v1).
//     Perturb every video-text vector to cosine ≈ 0.998 with its original and re-measure. Is the gain still there?
// (2) Paired topic bootstrap: recommended 4 texts versus simpler 3-text and 2-text recipes.
// (3) Nested choice of the handicap: pick h on half of the topics (F1 at the card threshold chosen on the same half), test on the other.
import { scoreAgainst } from '../../../lib/baseline.mjs';
import { E } from '../../../lib/embed.mjs';
import { build, recipe, REC, data, tasksOf, bestTau, f1At, repeatedCv, tauGrid, p1 } from './vlib.mjs';
const W = await build('watch');
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); };

let seed = 2024; const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed + 0.5) / 2 ** 32; };
const gauss = () => Math.sqrt(-2 * Math.log(rand())) * Math.cos(2 * Math.PI * rand());
function jitter(v, cosTarget) {
  // v' = normalise(v + e), |e| chosen so that cos(v, v') ≈ cosTarget
  const eps = Math.sqrt(1 / cosTarget ** 2 - 1) / Math.sqrt(v.length);
  const out = new Float32Array(v.length); let n = 0;
  for (let i = 0; i < v.length; i++) { out[i] = v[i] + eps * gauss(); n += out[i] * out[i]; }
  n = Math.sqrt(n); for (let i = 0; i < v.length; i++) out[i] /= n; return out;
}
const NAMES = ['card', 'base2', 'cat', 'tags40', 'desc600', 'merged600'];
function noisyBuild(cosTarget) {
  const vec = new Map(); // text → noisy vector (same text ⇒ same vector within a draw)
  const memo = new Map();
  const s = (video, phrase, name) => {
    const text = W.texts(video)[name]; if (!text) return null;
    if (!vec.has(text)) vec.set(text, jitter(E(text), cosTarget));
    const key = `${text}\u0000${phrase}`;
    if (!memo.has(key)) memo.set(key, scoreAgainst(vec.get(text), W.models.get(phrase)));
    return memo.get(key);
  };
  return { s };
}
console.log('(1) embedding jitter, 12 draws: macroF1 / repeated-CV F1 (60 splits) / F1 at tau=2.67');
for (const cosT of [0.998, 0.99]) {
  const acc = { base: [], rec: [], nocat: [], merged: [] };
  for (let d = 0; d < 12; d++) {
    const N = noisyBuild(cosT);
    const variants = { base: recipe(N, ['base2']), rec: recipe(N, REC, 0.5), nocat: recipe(N, ['tags40', 'desc600'], 0.5), merged: recipe(N, ['merged600'], 0.25) };
    for (const [k, sc] of Object.entries(variants)) { const t = tasksOf(sc); acc[k].push({ mf1: bestTau(t).f1, rcv: mean(repeatedCv(t, 60)), at: f1At(t, 2.67) }); }
  }
  console.log(`  jitter to cosine ${cosT}`);
  for (const [k, xs] of Object.entries(acc)) console.log(`    ${k.padEnd(7)} macroF1 ${p1(mean(xs.map((x) => x.mf1)))} ±${(sd(xs.map((x) => x.mf1)) * 100).toFixed(1)}   rcvF1 ${p1(mean(xs.map((x) => x.rcv)))} ±${(sd(xs.map((x) => x.rcv)) * 100).toFixed(1)}   F1@2.67 ${p1(mean(xs.map((x) => x.at)))} ±${(sd(xs.map((x) => x.at)) * 100).toFixed(1)}`);
  const d = acc.rec.map((x, i) => x.rcv - acc.base[i].rcv);
  console.log(`    rec − base rcvF1: mean ${p1(mean(d))}, min ${p1(Math.min(...d))}, max ${p1(Math.max(...d))};  rec − merged: mean ${p1(mean(acc.rec.map((x, i) => x.rcv - acc.merged[i].rcv)))}, min ${p1(Math.min(...acc.rec.map((x, i) => x.rcv - acc.merged[i].rcv)))};  rec − nocat: mean ${p1(mean(acc.rec.map((x, i) => x.rcv - acc.nocat[i].rcv)))}`);
}

function topicBootstrap(tasksA, tasksB, rounds = 1000, fixedTau = null) {
  const keys = [...new Set(tasksA.map((t) => t.topic))];
  const gA = fixedTau === null ? tauGrid(tasksA) : [fixedTau], gB = fixedTau === null ? tauGrid(tasksB) : [fixedTau];
  const fA = new Map(keys.map((k) => [k, gA.map((tau) => f1At(tasksA.filter((t) => t.topic === k), tau))]));
  const fB = new Map(keys.map((k) => [k, gB.map((tau) => f1At(tasksB.filter((t) => t.topic === k), tau))]));
  let s2 = 77; const r2 = () => { s2 = (s2 * 1664525 + 1013904223) >>> 0; return s2 / 2 ** 32; };
  const d = [];
  for (let r = 0; r < rounds; r++) { const pick = keys.map(() => keys[Math.floor(r2() * keys.length)]); const best = (f, g) => Math.max(...g.map((_, j) => mean(pick.map((k) => f.get(k)[j])))); d.push(best(fB, gB) - best(fA, gA)); }
  d.sort((a, b) => a - b);
  return `${p1(mean(d))} [${p1(d[Math.floor(0.05 * rounds)])}, ${p1(d[Math.floor(0.95 * rounds)])}] P>0 ${(d.filter((x) => x > 0).length / rounds).toFixed(2)}`;
}
console.log('\n(2) paired topic bootstrap, B − A, macroF1 (own best tau | fixed tau 2.67)');
const T = (others, h) => tasksOf(recipe(W, others, h));
const rec = T(REC, 0.5);
const pairs = { 'REC − baseline': [T(['base2'], 0), rec], 'REC − 3 texts no category (h 0.5)': [T(['tags40', 'desc600'], 0.5), rec], 'REC − card+merged600 (h 0.25)': [T(['merged600'], 0.25), rec], 'REC − card+merged600 (h 0)': [T(['merged600'], 0), rec], 'REC − card+cat+merged600 (h 0.5)': [T(['cat', 'merged600'], 0.5), rec], 'card+merged600 (h 0.25) − baseline': [T(['base2'], 0), T(['merged600'], 0.25)] };
for (const [k, [a, b]] of Object.entries(pairs)) console.log(`  ${k.padEnd(38)} ${topicBootstrap(a, b)}  |  ${topicBootstrap(a, b, 1000, 2.67)}`);

console.log('\n(3) nested choice of the handicap (train topics choose h by F1 at the card threshold tuned on the same topics; 200 random 6/6 splits)');
const C = await build('card');
const cardTasks = tasksOf(recipe(C, []));
const HS = [0, 0.25, 0.375, 0.5, 0.625, 0.75, 1];
const byH = HS.map((h) => T(REC, h));
const baseT = T(['base2'], 0);
const keys = data.topics.map((t) => t.key);
let s3 = 99; const r3 = () => { s3 = (s3 * 1664525 + 1013904223) >>> 0; return s3 / 2 ** 32; };
const cardGrid = tauGrid(cardTasks);
const chosen = {}; const test = [], testBase = [], testFixed = [];
for (let r = 0; r < 200; r++) {
  const sh = keys.map((k) => [r3(), k]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  const A = new Set(sh.slice(0, 6));
  for (const train of [A, new Set(keys.filter((k) => !A.has(k)))]) {
    const inTrain = (t) => train.has(t.topic);
    const tau = bestTau(cardTasks.filter(inTrain), cardGrid).tau;
    let bi = 0, bv = -1; byH.forEach((tasks, i) => { const v = f1At(tasks.filter(inTrain), tau); if (v > bv) { bv = v; bi = i; } });
    chosen[HS[bi]] = (chosen[HS[bi]] ?? 0) + 1;
    test.push(f1At(byH[bi].filter((t) => !inTrain(t)), tau));
    testFixed.push(f1At(byH[3].filter((t) => !inTrain(t)), tau));
    testBase.push(f1At(baseT.filter((t) => !inTrain(t)), tau));
  }
}
console.log(`  handicap chosen (count over 400 folds): ${JSON.stringify(chosen)}`);
console.log(`  held-out watch F1 at the card threshold: nested-h ${p1(mean(test))} | fixed h=0.5 ${p1(mean(testFixed))} | baseline ${p1(mean(testBase))}`);
