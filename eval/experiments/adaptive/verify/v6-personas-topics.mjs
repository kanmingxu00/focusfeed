// Persona halves and phrasings (re-tuned and with the baseline's parameters = "slider not moved"), per-topic deltas,
// leave-one-topic-out, and a bootstrap over videos.
import { evaluatePersonas, prf } from '../../../lib/metrics.mjs';
import { resolve } from '../../../lib/baseline.mjs';
import { evaluateTier } from '../../../lib/run.mjs';
import { setup, data, base, smooth, videos, topics, fromMatrix, scorerMetrics, tasksOf, f1At, mean, sd, shuffledIdx, rng, f, sg } from './common.mjs';
await setup();
const n = videos.length;
const streamM = (tier, seed, o = {}) => { const order = shuffledIdx(n, 1000 + seed); const rank = new Int32Array(n); order.forEach((v, r) => { rank[v] = r; }); return smooth({ tier, ...o, mem: (i, j) => rank[j] < rank[i] }); };

async function persona(M, tier, fixedFolds) {
  const r = await evaluateTier(async () => fromMatrix(M), tier, data);
  const p = r.personas;
  const acc = (pred) => mean(p.perPersona.filter(pred).map((x) => x.accuracy));
  const out = { acc: p.accuracy, shown: p.wronglyShown, hidden: p.wronglyHidden, A: acc((x) => x.half === 'A'), B: acc((x) => x.half === 'B'), ph: [0, 1, 2].map((i) => acc((x) => x.phrasing === i)), folds: p.folds };
  if (fixedFolds) { // the baseline's cross-validated parameters, applied unchanged
    const s = fromMatrix(M);
    const rows = fixedFolds.map(({ testedOn, params }) => evaluatePersonas((video, per) => resolve({ allow: per.allowPhrases.map((q) => s(video, q)), block: per.blockPhrases.map((q) => s(video, q)) }, params), { videos, topics, personas: data.personas.filter((x) => x.half === testedOn) }));
    out.fixed = { acc: mean(rows.map((x) => x.accuracy)), shown: mean(rows.map((x) => x.wronglyShown)), hidden: mean(rows.map((x) => x.wronglyHidden)) };
  }
  return out;
}
const avg = (rows, get) => mean(rows.map(get));
for (const tier of ['card', 'watch']) {
  const b = await persona(base[tier], tier);
  const show = (name, rows) => console.log(`${tier.padEnd(6)} ${name.padEnd(30)} acc ${f(avg(rows, (r) => r.acc))} shown ${f(avg(rows, (r) => r.shown))} hidden ${f(avg(rows, (r) => r.hidden))} | half A ${f(avg(rows, (r) => r.A))} B ${f(avg(rows, (r) => r.B))} | phrasing ${[0, 1, 2].map((i) => f(avg(rows, (r) => r.ph[i]))).join(' ')}${rows[0].fixed ? ` | slider not moved: acc ${f(avg(rows, (r) => r.fixed.acc))} shown ${f(avg(rows, (r) => r.fixed.shown))} hidden ${f(avg(rows, (r) => r.fixed.hidden))}` : ''}`);
  console.log(`\n=== personas, ${tier} ===`);
  show('baseline', [b]);
  show('transductive (214 memory)', [await persona(smooth({ tier }), tier, b.folds)]);
  const st = []; for (let s = 1; s <= 10; s++) st.push(await persona(streamM(tier, s), tier, b.folds));
  show('stream, 10 orders', st);
  const st6 = []; for (let s = 1; s <= 10; s++) st6.push(await persona(streamM(tier, s, { minSim: 0.6 }), tier, b.folds));
  show('stream, minSim .6', st6);
}

console.log('\n=== per topic: F1 at the baseline threshold, baseline → stream (mean of 20 orders), and leave-one-topic-out macro delta ===');
for (const tier of ['card', 'watch']) {
  const bm = scorerMetrics(base[tier]); const tb = tasksOf(base[tier]);
  const per = new Map(); const perB = new Map();
  for (const t of tb) { if (!perB.has(t.topic)) perB.set(t.topic, []); perB.get(t.topic).push(prf(t.scores, t.labels, bm.tau).f1); }
  for (let s = 1; s <= 20; s++) for (const t of tasksOf(streamM(tier, s))) { if (!per.has(t.topic)) per.set(t.topic, []); per.get(t.topic).push(prf(t.scores, t.labels, bm.tau).f1); }
  const deltas = [...per.keys()].map((k) => ({ k, b: mean(perB.get(k)), s: mean(per.get(k)) }));
  const total = mean(deltas.map((d) => d.s - d.b));
  console.log(`${tier}: macro Δ ${sg(total)}`);
  for (const d of deltas) console.log(`   ${d.k.padEnd(20)} ${f(d.b)} → ${f(d.s)} (${sg(d.s - d.b)})   macro Δ without this topic ${sg(mean(deltas.filter((x) => x.k !== d.k).map((x) => x.s - x.b)))}`);
}

console.log('\n=== bootstrap over videos (2,000 resamples): Δ macro-F1 at the baseline threshold ===');
for (const tier of ['card', 'watch']) {
  const bm = scorerMetrics(base[tier]);
  for (const [name, M] of [['transductive', smooth({ tier })], ['stream order 1', streamM(tier, 1)], ['stream order 2', streamM(tier, 2)]]) {
    const tb = tasksOf(base[tier]), tm = tasksOf(M);
    const r = rng(42); const ds = [];
    const idxOf = new Map(videos.map((v, i) => [v.videoId, i]));
    for (let it = 0; it < 2000; it++) {
      const w = new Float64Array(n); for (let i = 0; i < n; i++) w[Math.floor(r() * n)]++;
      const macro = (tasks) => mean(tasks.map((t) => { let tp = 0, fp = 0, fn = 0; t.usable.forEach((v, q) => { const c = w[idxOf.get(v.videoId)]; if (!c) return; const shown = t.scores[q] >= bm.tau; if (shown && t.labels[q]) tp += c; else if (shown) fp += c; else if (t.labels[q]) fn += c; }); const p = tp + fp ? tp / (tp + fp) : 1, rc = tp + fn ? tp / (tp + fn) : 1; return p + rc ? 2 * p * rc / (p + rc) : 0; }));
      ds.push(macro(tm) - macro(tb));
    }
    ds.sort((a, b) => a - b);
    console.log(`${tier.padEnd(6)} ${name.padEnd(16)} Δ ${sg(mean(ds))}  95% interval [${sg(ds[50])}, ${sg(ds[1949])}]  share of resamples > 0: ${(100 * ds.filter((x) => x > 0).length / ds.length).toFixed(0)}%`);
  }
}
