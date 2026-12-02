// Experiment 11 — neighbour smoothing: where the 0.5 cosine cut sits, how often neighbours exist, whether the gain is
// just "same channel", and the real videos it flips (transductive run on all development videos, baseline threshold).
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { fieldsFor } from '../../lib/data.mjs';
import { E, dot, embedAll } from '../../lib/embed.mjs';
import { evaluateScorer } from '../../lib/metrics.mjs';
import { loadSplit } from '../../lib/run.mjs';
import { makeScorer } from './best.mjs';
import { adaptive } from './lib.mjs';
import { fixedThreshold } from './fixed.mjs';
import { folds, mean } from './protocol.mjs';
import * as S from './scenarios.mjs';

const data = loadSplit('dev');
const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
const text = (v) => { const f = fieldsFor(v, 'card', data.channels); return `${f.title.replace(/\s+/g, ' ').trim()} — ${f.channel.replace(/\s+/g, ' ').trim()}`; };
await embedAll(data.videos.map(text));

// 1. the cosine cut
const sims = [], sameChannel = [];
for (let i = 0; i < data.videos.length; i++) for (let j = i + 1; j < data.videos.length; j++) {
  const s = dot(E(text(data.videos[i])), E(text(data.videos[j])));
  sims.push(s);
  if (data.videos[i].channel === data.videos[j].channel) sameChannel.push(s);
}
sims.sort((a, b) => a - b); sameChannel.sort((a, b) => a - b);
const q = (xs, p) => xs[Math.min(xs.length - 1, Math.floor(p * xs.length))];
console.log(`card-pair cosine over ${sims.length} pairs: median ${q(sims, 0.5).toFixed(2)}, p90 ${q(sims, 0.9).toFixed(2)}, p95 ${q(sims, 0.95).toFixed(2)}, p99 ${q(sims, 0.99).toFixed(2)}; share ≥ 0.5: ${(sims.filter((s) => s >= 0.5).length / sims.length * 100).toFixed(1)}%, ≥ 0.4: ${(sims.filter((s) => s >= 0.4).length / sims.length * 100).toFixed(1)}%`);
console.log(`same-channel pairs (${sameChannel.length}): median ${q(sameChannel, 0.5).toFixed(2)}, share ≥ 0.5: ${(sameChannel.filter((s) => s >= 0.5).length / sameChannel.length * 100).toFixed(0)}%`);

// 2. how often does a video have neighbours? (memory = a random half; the realistic density is unknown)
const counts = [], sameCh = [];
for (const fold of folds(data.videos, [1, 2, 3, 4, 5])) for (const v of fold.test) {
  const near = fold.adapt.map((u) => ({ u, s: dot(E(text(v)), E(text(u))) })).filter((x) => x.s >= 0.5).sort((a, b) => b.s - a.s).slice(0, 5);
  counts.push(near.length);
  if (near.length) sameCh.push(near.filter((x) => x.u.channel === v.channel).length / near.length);
}
console.log(`neighbours per scored video (memory of ~107): none ${(counts.filter((c) => c === 0).length / counts.length * 100).toFixed(0)}%, 1–4 ${(counts.filter((c) => c > 0 && c < 5).length / counts.length * 100).toFixed(0)}%, all 5 ${(counts.filter((c) => c === 5).length / counts.length * 100).toFixed(0)}%; of the neighbours, ${(mean(sameCh) * 100).toFixed(0)}% are from the same channel`);
const unl = data.videos.filter((v) => Object.keys(v.labels ?? {}).length === 0);
const unlCounts = unl.map((v) => data.videos.filter((u) => u !== v && dot(E(text(v)), E(text(u))) >= 0.5).length);
console.log(`the ${unl.length} videos with no development label (the closest thing to "ordinary YouTube" here): ${(unlCounts.filter((c) => c === 0).length / unl.length * 100).toFixed(0)}% have no neighbour at all in the other 214`);

// 3. is it only a same-channel effect?  (neighbours restricted to other channels / to the same channel)
if (!process.argv.includes('--no-ablation')) {
  const restricted = (keep) => (feed) => async (ctx) => {
    const full = await adaptive(feed, {})(ctx);
    const base = await adaptive(feed, {})({ ...ctx, videos: feed, tier: 'card' });
    await embedAll(feed.map(text));
    return (video, phrase) => {
      const own = full(video, phrase);
      const near = feed.filter((u) => u.videoId !== video.videoId && keep(u, video)).map((u) => ({ u, s: dot(E(text(video)), E(text(u))) })).filter((x) => x.s >= 0.5).sort((a, b) => b.s - a.s).slice(0, 5);
      if (!near.length) return own;
      return own + 0.5 * (near.length / 5) * (mean(near.map((x) => base(x.u, phrase))) - own);
    };
  };
  await fixedThreshold([
    { name: 'baseline (static)', build: (feed) => adaptive(feed, {}) },
    { name: 'online knn', build: (feed) => adaptive(feed, { knn: { k: 5, minSim: 0.5, alpha: 0.5 } }) },
    { name: 'online knn, other channels only', build: restricted((u, v) => u.channel !== v.channel) },
    { name: 'online knn, same channel only', build: restricted((u, v) => u.channel === v.channel) },
  ], { scenario: S.natural, title: 'neighbour smoothing: same-channel ablation, feed "natural"' });
}

// 4. real flips at the baseline's threshold (transductive, all development videos)
for (const tier of ['card', 'watch']) {
  const ctx = { videos: data.videos, phrases, tier, channels: data.channels, kb: [] };
  const base = await makeBaselineScorer(ctx);
  const smooth = await makeScorer(ctx);
  const tau = evaluateScorer(base, { videos: data.videos, topics: data.topics }).tau;
  const flips = { fixedFP: [], fixedFN: [], newFP: [], newFN: [] };
  for (const topic of data.topics) for (const phrase of topic.phrasings) for (const v of data.videos) {
    const label = v.labels?.[topic.key] ?? 'no';
    if (label === 'borderline') continue;
    const before = base(v, phrase) >= tau, after = smooth(v, phrase) >= tau;
    if (before === after) continue;
    const d = smooth.detail(v, phrase);
    const row = `[${phrase}] "${v.title}" — ${v.channel}: own ${d.own.toFixed(2)} → ${d.score.toFixed(2)} (${d.neighbours} neighbours avg ${d.neighbourMean.toFixed(2)}, nearest "${d.nearest}")`;
    if (label === 'yes') (after ? flips.fixedFN : flips.newFN).push(row); else (after ? flips.newFP : flips.fixedFP).push(row);
  }
  console.log(`\n=== flips at the baseline threshold τ=${tau.toFixed(2)} (${tier}, transductive, all 3 phrasings): false positives removed ${flips.fixedFP.length}, false negatives recovered ${flips.fixedFN.length}, NEW false positives ${flips.newFP.length}, NEW false negatives ${flips.newFN.length} ===`);
  for (const [kind, rows] of Object.entries(flips)) { console.log(`  -- ${kind} (${rows.length}), first 8:`); for (const r of rows.slice(0, 8)) console.log(`     ${r}`); }
}
