// Gain as a function of memory size and composition, with a realistic pool: the other dev videos plus ~2,000 real
// uploads of the same channels. Random memories of a given size are drawn from the pool (10 draws each).
// Also: does it matter that similarity is computed on "title — channel" (same-channel cards look alike by construction)?
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeBaselineScorer } from '../../../lib/baseline.mjs';
import { fieldsFor } from '../../../lib/data.mjs';
import { E, dot, embedAll, ROOT } from '../../../lib/embed.mjs';
import { setup, base, smooth, videos, phrases, channels, cardText, scorerMetrics, f1At, mean, sd, rng, f, sg, SIM } from './common.mjs';
await setup();
const n = videos.length;
const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
const devTexts = new Set(videos.map(cardText));
const seen = new Set(); const uploads = [];
for (const v of videos) { const fch = fieldsFor(v, 'card+channel', channels); for (const r of fch.channelRecent) { const u = { videoId: `up:${uploads.length}`, title: r.title, channel: fch.channel, _channelId: v.channelId }; const t = cardText(u); if (devTexts.has(t) || seen.has(t)) continue; seen.add(t); uploads.push(u); } }
const upScorer = await makeBaselineScorer({ videos: uploads, phrases, tier: 'card', channels });
const upScores = uploads.map((u) => phrases.map((p) => upScorer(u, p)));
const devVec = videos.map((v) => E(cardText(v))), upVec = uploads.map((u) => E(cardText(u)));
const simBoth = SIM.map((row, i) => [...row, ...upVec.map((b) => dot(devVec[i], b))]);
const poolScores = [...base.card, ...upScores];
const poolChannel = [...videos.map((v) => v.channelId), ...uploads.map((u) => u._channelId)];
const P = poolScores.length;

// title-only similarity, only if every bare title is already in the cache (no new embeddings are created here)
const keys = new Set(); for (const file of readdirSync(join(ROOT, 'eval/cache')).filter((x) => x.endsWith('.keys'))) for (const k of readFileSync(join(ROOT, 'eval/cache', file), 'utf8').split('\n')) if (k) keys.add(k);
const bare = [...videos, ...uploads].map((v) => clean(v.title));
const allBareCached = bare.every((t) => keys.has(createHash('sha1').update(t).digest('hex')));
let simTitle = null;
if (allBareCached) { await embedAll(bare); const tv = bare.map((t) => E(t)); simTitle = videos.map((_, i) => tv.map((b) => dot(tv[i], b))); }
console.log(`pool ${P} cards (${n} dev + ${uploads.length} uploads); bare titles all cached: ${allBareCached}`);
{ // how much does the shared channel name inflate similarity?
  const same = [], other = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < P; j++) if (j !== i) (poolChannel[j] === videos[i].channelId ? same : other).push(simBoth[i][j]);
  console.log(`"title — channel" cosine: same-channel pairs mean ${mean(same).toFixed(2)}, share >= 0.5 ${(100 * same.filter((x) => x >= 0.5).length / same.length).toFixed(0)}% | other-channel pairs mean ${mean(other).toFixed(2)}, share >= 0.5 ${(100 * other.filter((x) => x >= 0.5).length / other.length).toFixed(1)}%`);
  if (simTitle) { const s2 = [], o2 = []; for (let i = 0; i < n; i++) for (let j = 0; j < P; j++) if (j !== i) (poolChannel[j] === videos[i].channelId ? s2 : o2).push(simTitle[i][j]); console.log(`bare-title cosine:        same-channel pairs mean ${mean(s2).toFixed(2)}, share >= 0.5 ${(100 * s2.filter((x) => x >= 0.5).length / s2.length).toFixed(0)}% | other-channel pairs mean ${mean(o2).toFixed(2)}, share >= 0.5 ${(100 * o2.filter((x) => x >= 0.5).length / o2.length).toFixed(1)}%`); }
}

const variants = [
  ['RECOMMENDED', {}],
  ['exclude same-channel neighbours', { xc: true }],
  ['minSim .60', { minSim: 0.6 }],
  ['minSim .60 + exclude same channel', { minSim: 0.6, xc: true }],
  ['alpha .25', { alpha: 0.25 }],
  ['down only', { dir: 'down' }],
  ['k=3', { k: 3 }],
  ...(simTitle ? [['similarity on bare title', { title: true }], ['bare title, minSim .40', { title: true, minSim: 0.4 }], ['bare title, minSim .60', { title: true, minSim: 0.6 }]] : []),
];
const sizes = [100, 214, 500, 1000, P];
for (const tier of ['card', 'watch']) {
  const b = scorerMetrics(base[tier]); const fb = f1At(base[tier], b.tau);
  console.log(`\n=== ${tier}: mean over 10 random memories drawn from the pool; Δ vs static baseline (cv 73.8/74.9 etc.) ===`);
  console.log(`${'variant'.padEnd(34)} ${sizes.map((s) => `mem ${String(s).padStart(4)}: Δcv  ΔF1@τ   ΔR `.padEnd(24)).join('| ')}`);
  for (const [name, o] of variants) {
    const cells = [];
    for (const size of sizes) {
      const d = { cv: [], fx: [], r: [], cover: [] };
      for (let seed = 1; seed <= (size === P ? 1 : 10); seed++) {
        const r = rng(seed * 7919 + size); const inMem = new Uint8Array(P);
        if (size === P) inMem.fill(1); else { const order = [...Array(P).keys()]; for (let i = P - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; } for (let i = 0; i < size; i++) inMem[order[i]] = 1; }
        const M = smooth({ tier, k: o.k ?? 5, minSim: o.minSim ?? 0.5, alpha: o.alpha ?? 0.5, dir: o.dir ?? 'both', memScores: poolScores, memSim: o.title ? simTitle : simBoth, mem: (i, j) => j !== i && inMem[j] === 1 && !(o.xc && poolChannel[j] === videos[i].channelId) });
        const m = scorerMetrics(M); const fx = f1At(M, b.tau);
        d.cv.push(m.cvMacroF1 - b.cvMacroF1); d.fx.push(fx.f1 - fb.f1); d.r.push(fx.r - fb.r); d.cover.push(M.stats.withNeighbour / n);
      }
      cells.push(`${sg(mean(d.cv))} ${sg(mean(d.fx))} ${sg(mean(d.r))} c${Math.round(100 * mean(d.cover))}%`.padEnd(24));
    }
    console.log(`${name.padEnd(34)} ${cells.join('| ')}`);
  }
}
