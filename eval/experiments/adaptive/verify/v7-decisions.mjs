// Read individual decisions: which (video, phrasing) decisions flip at the baseline threshold, and why.
// Also persona-level numbers with a large realistic memory at the baseline's (un-moved) parameters.
import { evaluatePersonas } from '../../../lib/metrics.mjs';
import { makeBaselineScorer, resolve } from '../../../lib/baseline.mjs';
import { fieldsFor } from '../../../lib/data.mjs';
import { E, dot } from '../../../lib/embed.mjs';
import { evaluateTier } from '../../../lib/run.mjs';
import { setup, data, base, smooth, videos, phrases, topics, channels, cardText, fromMatrix, scorerMetrics, mean, shuffledIdx, rng, f, sg, SIM, pIdx } from './common.mjs';
await setup();
const n = videos.length;
const devTexts = new Set(videos.map(cardText)); const seen = new Set(); const uploads = [];
for (const v of videos) { const fch = fieldsFor(v, 'card+channel', channels); for (const r of fch.channelRecent) { const u = { videoId: `up:${uploads.length}`, title: r.title, channel: fch.channel, _channelId: v.channelId }; const t = cardText(u); if (devTexts.has(t) || seen.has(t)) continue; seen.add(t); uploads.push(u); } }
const upScorer = await makeBaselineScorer({ videos: uploads, phrases, tier: 'card', channels });
const upScores = uploads.map((u) => phrases.map((p) => upScorer(u, p)));
const devVec = videos.map((v) => E(cardText(v))), upVec = uploads.map((u) => E(cardText(u)));
const simBoth = SIM.map((row, i) => [...row, ...upVec.map((b) => dot(devVec[i], b))]);
const pool = [...videos, ...uploads]; const poolScores = [...base.card, ...upScores]; const poolChannel = [...videos.map((v) => v.channelId), ...uploads.map((u) => u._channelId)]; const P = pool.length;

function flips(tier, M, tau) {
  const out = { fpRemoved: [], fnRecovered: [], newFp: [], newFn: [] };
  for (const topic of topics) for (const phrase of topic.phrasings) { const p = pIdx.get(phrase); videos.forEach((v, i) => {
    const lab = v.labels?.[topic.key] ?? 'no'; if (lab === 'borderline') return;
    const b = base[tier][i][p] >= tau, a = M[i][p] >= tau; if (a === b) return;
    const row = { i, p, phrase, title: v.title, channel: v.channel, own: base[tier][i][p], adj: M[i][p] };
    if (lab === 'yes') (a ? out.fnRecovered : out.newFn).push(row); else (a ? out.newFp : out.fpRemoved).push(row);
  }); }
  return out;
}
const describe = (r, memOk, sim, scores, items, k = 5, minSim = 0.5) => {
  const nb = []; for (let j = 0; j < scores.length; j++) if (memOk(r.i, j) && sim[r.i][j] >= minSim) nb.push(j);
  nb.sort((a, b) => sim[r.i][b] - sim[r.i][a]);
  return `   [${r.phrase}] "${r.title.slice(0, 70)}" (${r.channel}) ${r.own.toFixed(2)} → ${r.adj.toFixed(2)}\n` + nb.slice(0, k).map((j) => `        ~${sim[r.i][j].toFixed(2)} ${scores[j][r.p].toFixed(2)} "${items[j].title.slice(0, 60)}" (${items[j].channel})${poolChannel[j] === videos[r.i].channelId ? ' [same channel]' : ''}`).join('\n');
};

for (const tier of ['card', 'watch']) {
  const tau = scorerMetrics(base[tier]).tau;
  // counts over 20 stream orders, dev-only memory
  const tot = { fpRemoved: 0, fnRecovered: 0, newFp: 0, newFn: 0 };
  for (let s = 1; s <= 20; s++) { const order = shuffledIdx(n, 1000 + s); const rank = new Int32Array(n); order.forEach((v, r) => { rank[v] = r; }); const fl = flips(tier, smooth({ tier, mem: (i, j) => rank[j] < rank[i] }), tau); for (const k of Object.keys(tot)) tot[k] += fl[k].length / 20; }
  console.log(`\n=== ${tier} @ τ=${tau.toFixed(2)}: flips per pass over the 215 videos × 36 phrasings (stream, dev-only memory, mean of 20 orders): FP removed ${tot.fpRemoved.toFixed(1)}, FN recovered ${tot.fnRecovered.toFixed(1)}, new FP ${tot.newFp.toFixed(1)}, new FN ${tot.newFn.toFixed(1)}`);
  const Mt = smooth({ tier }); const ft = flips(tier, Mt, tau);
  console.log(`transductive dev-only memory: FP removed ${ft.fpRemoved.length}, FN recovered ${ft.fnRecovered.length}, new FP ${ft.newFp.length}, new FN ${ft.newFn.length}`);
  const memDev = (i, j) => j !== i && j < n;
  const r = rng(7 + tier.length); const pick = (xs, c) => [...xs].sort(() => r() - 0.5).slice(0, c);
  if (tier === 'card') { console.log(' sample FP removed:'); for (const x of pick(ft.fpRemoved, 4)) console.log(describe(x, memDev, simBoth, poolScores, pool)); }
  console.log(' new FP:'); for (const x of ft.newFp.slice(0, 3)) console.log(describe(x, memDev, simBoth, poolScores, pool));
  console.log(' new FN:'); for (const x of ft.newFn.slice(0, 3)) console.log(describe(x, memDev, simBoth, poolScores, pool));
  // large realistic memory
  const memAll = (i, j) => j !== i;
  const Mp = smooth({ tier, memScores: poolScores, memSim: simBoth, mem: memAll }); const fp = flips(tier, Mp, tau);
  console.log(`2,238-card memory (dev others + channel uploads): FP removed ${fp.fpRemoved.length}, FN recovered ${fp.fnRecovered.length}, new FP ${fp.newFp.length}, new FN ${fp.newFn.length}`);
  const sameShare = []; for (let i = 0; i < n; i++) { const nb = []; for (let j = 0; j < P; j++) if (j !== i && simBoth[i][j] >= 0.5) nb.push(j); nb.sort((a, b) => simBoth[i][b] - simBoth[i][a]); const top = nb.slice(0, 5); if (top.length) sameShare.push(top.filter((j) => poolChannel[j] === videos[i].channelId).length / top.length); }
  console.log(` share of the chosen neighbours that are from the video's own channel: ${f(mean(sameShare))}%`);
  console.log(' sample new FN with the large memory:'); for (const x of pick(fp.newFn, 5)) console.log(describe(x, memAll, simBoth, poolScores, pool));
  // persona level, baseline's cross-validated parameters unchanged
  const b = await evaluateTier(async () => fromMatrix(base[tier]), tier, data);
  const fixed = (M) => { const s = fromMatrix(M); const rows = b.personas.folds.map(({ testedOn, params }) => evaluatePersonas((video, per) => resolve({ allow: per.allowPhrases.map((q) => s(video, q)), block: per.blockPhrases.map((q) => s(video, q)) }, params), { videos, topics, personas: data.personas.filter((x) => x.half === testedOn) })); return `acc ${f(mean(rows.map((x) => x.accuracy)))} shown ${f(mean(rows.map((x) => x.wronglyShown)))} hidden ${f(mean(rows.map((x) => x.wronglyHidden)))}`; };
  const retuned = async (M) => { const r2 = await evaluateTier(async () => fromMatrix(M), tier, data); return `acc ${f(r2.personas.accuracy)} shown ${f(r2.personas.wronglyShown)} hidden ${f(r2.personas.wronglyHidden)}`; };
  console.log(` personas, baseline:                       ${fixed(base[tier])}`);
  console.log(` personas, 2,238 memory, slider not moved: ${fixed(Mp)}   | re-tuned: ${await retuned(Mp)}`);
  const M6 = smooth({ tier, memScores: poolScores, memSim: simBoth, mem: memAll, minSim: 0.6 });
  console.log(` personas, 2,238 memory, minSim .6:        ${fixed(M6)}   | re-tuned: ${await retuned(M6)}`);
  const Mx = smooth({ tier, memScores: poolScores, memSim: simBoth, mem: (i, j) => j !== i && poolChannel[j] !== videos[i].channelId });
  console.log(` personas, 2,238 memory, no same-channel:  ${fixed(Mx)}   | re-tuned: ${await retuned(Mx)}`);
}
