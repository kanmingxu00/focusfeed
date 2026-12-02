// What the memory contains matters more than the constants. Stress the memory:
//  - label-shaped feeds (experiment design only): topic absent, ONLY the topic, only unlabeled videos
//  - a realistic, much larger, unlabeled memory disjoint from the evaluation set: the ~2,000 real recent uploads of
//    the same channels (public RSS titles, read through fieldsFor(v, 'card+channel')), alone and added to the dev feed
//  - a static memory: knowledge-base example titles (no online state at all)
import { makeBaselineScorer } from '../../../lib/baseline.mjs';
import { fieldsFor } from '../../../lib/data.mjs';
import { E, dot, embedAll } from '../../../lib/embed.mjs';
import { loadKB } from '../../../lib/run.mjs';
import { setup, base, smooth, videos, phrases, channels, topics, topicOfPhrase, cardText, scorerMetrics, f1At, mean, sd, shuffledIdx, f, sg, SIM } from './common.mjs';
await setup();
const n = videos.length;
const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
const lab = (v, key) => v.labels?.[key] ?? 'no';
const keyOfP = phrases.map((p) => topicOfPhrase.get(p));

function line(name, tier, M) {
  const b = scorerMetrics(base[tier]), m = scorerMetrics(M);
  const fx = f1At(M, b.tau), fb = f1At(base[tier], b.tau);
  console.log(`${tier.padEnd(6)} ${name.padEnd(52)} cover ${String(M.stats?.withNeighbour ?? '').padStart(3)}/${n}  ΔmAP ${sg(m.mAP - b.mAP)}  Δcv ${sg(m.cvMacroF1 - b.cvMacroF1)}  Δmacro ${sg(m.macroF1 - b.macroF1)}  ΔF1@τ ${sg(fx.f1 - fb.f1)}  P ${f(fb.p)}→${f(fx.p)}  R ${f(fb.r)}→${f(fx.r)}`);
}

console.log('=== label-shaped memories (transductive: all other dev videos that pass the filter) ===');
for (const tier of ['card', 'watch']) {
  line('all other dev videos (their transductive run)', tier, smooth({ tier }));
  line('topic absent (no yes/borderline of the scored topic)', tier, smooth({ tier, perPhrase: true, mem: (i, j, p) => lab(videos[j], keyOfP[p]) === 'no' }));
  line('ONLY the topic (yes/borderline of the scored topic)', tier, smooth({ tier, perPhrase: true, mem: (i, j, p) => lab(videos[j], keyOfP[p]) !== 'no' }));
  line('ONLY the topic, yes only', tier, smooth({ tier, perPhrase: true, mem: (i, j, p) => lab(videos[j], keyOfP[p]) === 'yes' }));
  line('only videos with no dev label (33)', tier, smooth({ tier, mem: (i, j) => Object.keys(videos[j].labels ?? {}).length === 0 }));
  line('other channels only', tier, smooth({ tier, mem: (i, j) => videos[j].channelId !== videos[i].channelId }));
  line('same channel only', tier, smooth({ tier, mem: (i, j) => videos[j].channelId === videos[i].channelId }));
}

// ---- channel uploads as a large realistic memory ----
const devTexts = new Set(videos.map(cardText));
const seen = new Set(); const uploads = [];
for (const v of videos) {
  const fch = fieldsFor(v, 'card+channel', channels);
  for (const r of fch.channelRecent) {
    const pseudo = { videoId: `up:${uploads.length}`, title: r.title, channel: fch.channel, _channelId: v.channelId };
    const text = cardText(pseudo);
    if (devTexts.has(text) || seen.has(text)) continue; // never the evaluation videos themselves
    seen.add(text); uploads.push(pseudo);
  }
}
const upScorer = await makeBaselineScorer({ videos: uploads, phrases, tier: 'card', channels });
const upScores = uploads.map((u) => phrases.map((p) => upScorer(u, p)));
const devVec = videos.map((v) => E(cardText(v)));
const upVec = uploads.map((u) => E(cardText(u)));
const simUp = devVec.map((a) => upVec.map((b) => dot(a, b)));
console.log(`\n=== memory = ${uploads.length} real recent uploads of the dev channels (unlabeled, none is an evaluation video) ===`);
const simBoth = SIM.map((row, i) => [...row, ...simUp[i]]);
for (const tier of ['card', 'watch']) {
  line('uploads only', tier, smooth({ tier, memScores: upScores, memSim: simUp }));
  line('uploads only, other channels', tier, smooth({ tier, memScores: upScores, memSim: simUp, mem: (i, j) => uploads[j]._channelId !== videos[i].channelId }));
  line('uploads only, same channel', tier, smooth({ tier, memScores: upScores, memSim: simUp, mem: (i, j) => uploads[j]._channelId === videos[i].channelId }));
  line('dev others + uploads (2,300-card memory)', tier, smooth({ tier, memScores: [...base.card, ...upScores], memSim: simBoth, mem: (i, j) => j !== i }));
  line('dev others + other-channel uploads', tier, smooth({ tier, memScores: [...base.card, ...upScores], memSim: simBoth, mem: (i, j) => j !== i && (j < n || uploads[j - n]._channelId !== videos[i].channelId) }));
  for (const minSim of [0.4, 0.6]) line(`uploads only, minSim ${minSim}`, tier, smooth({ tier, memScores: upScores, memSim: simUp, minSim }));
  line('uploads only, no fade', tier, smooth({ tier, memScores: upScores, memSim: simUp, fade: false }));
}
// how dense is the upload memory compared with the dev set?
const nbCount = (simRow, self) => simRow.filter((s, j) => j !== self && s >= 0.5).length;
console.log(`neighbours >= 0.5 per dev video: among dev ${mean(SIM.map((r, i) => nbCount(r, i))).toFixed(1)}, among uploads ${mean(simUp.map((r) => nbCount(r, -1))).toFixed(1)}, among other-channel uploads ${mean(simUp.map((r, i) => r.filter((s, j) => s >= 0.5 && uploads[j]._channelId !== videos[i].channelId).length)).toFixed(1)}`);

// ---- static memory: knowledge-base example titles ----
if (process.argv.includes('--kb')) {
  const kb = loadKB();
  const ex = []; const seenEx = new Set();
  kb.forEach((e, ei) => { for (const t of e.examples ?? []) { const title = clean(t); if (title && !seenEx.has(title)) { seenEx.add(title); ex.push({ videoId: `kb:${ex.length}`, title, channel: '', entry: ei }); } } });
  const kbScorer = await makeBaselineScorer({ videos: ex, phrases, tier: 'card', channels });
  const kbScores = ex.map((u) => phrases.map((p) => kbScorer(u, p)));
  const kbVec = ex.map((u) => E(cardText(u)));
  const simKb = devVec.map((a) => kbVec.map((b) => dot(a, b)));
  // entries that match an evaluated topic: name/alias equals a phrasing, or the entry name is very close to a phrasing
  const lower = new Set(phrases.map((p) => p.toLowerCase()));
  const matching = new Set(); kb.forEach((e, ei) => { if ([e.name, ...(e.aliases ?? [])].some((x) => lower.has(clean(x).toLowerCase()))) matching.add(ei); });
  console.log(`\n=== static memory = ${ex.length} knowledge-base example titles; ${matching.size} entries match an evaluated phrasing: ${[...matching].map((i) => kb[i].name).join(', ')} ===`);
  for (const tier of ['card', 'watch']) {
    line('KB examples', tier, smooth({ tier, memScores: kbScores, memSim: simKb }));
    line('KB examples, minSim 0.4', tier, smooth({ tier, memScores: kbScores, memSim: simKb, minSim: 0.4 }));
    line('KB examples minus entries matching dev topics', tier, smooth({ tier, memScores: kbScores, memSim: simKb, mem: (i, j) => !matching.has(ex[j].entry) }));
    line('KB minus matching, minSim 0.4', tier, smooth({ tier, memScores: kbScores, memSim: simKb, minSim: 0.4, mem: (i, j) => !matching.has(ex[j].entry) }));
  }
}
