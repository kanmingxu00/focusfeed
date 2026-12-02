// Exploration 6: (a) prior vs proof on mixed channels, (b) does the lift transfer to a different base scorer
// (raw cosine), (c) what the higher threshold costs cards whose channel was never fetched.
// node eval/experiments/channel/explore6.mjs
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { fieldsFor } from '../../lib/data.mjs';
import { E, dot, embedAll } from '../../lib/embed.mjs';
import { evaluateScorer, prf } from '../../lib/metrics.mjs';
import { loadSplit } from '../../lib/run.mjs';
import { channelProfile, lift, makeChannelModel } from './best.mjs';
import { line, pc, quick, tasksOf } from './evalkit.mjs';

const data = loadSplit('dev');
const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
const meanOf = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
const model = await makeChannelModel({ ...data, phrases, tier: 'card+channel' });
const base = await makeBaselineScorer({ ...data, phrases, tier: 'card' });
const B = evaluateScorer(model.score, data), A = evaluateScorer(base, data);

// (a) off-topic videos from channels whose profile passes the threshold: how many stay hidden?
const tau = B.tau;
let offOn = 0, shownLift = 0, onOn = 0, onShown = 0;
const kept = [], leaked = [];
for (const t of data.topics) for (const v of data.videos) {
  const lab = v.labels?.[t.key] ?? 'no';
  if (lab === 'borderline') continue;
  const e = model.explain(v, t.phrasings[0]);
  if (e.channel === null || e.channel < tau) continue;
  if (lab === 'yes') { onOn++; if (e.score >= tau) onShown++; continue; }
  offOn++;
  if (e.score >= tau) { shownLift++; leaked.push([t.key, v.title, v.channel, e]); } else kept.push([t.key, v.title, v.channel, e]);
}
console.log(`(a) prior vs proof at tau = ${tau.toFixed(2)}, first phrasing:`);
console.log(`    videos whose CHANNEL profile passes the threshold for a topic: ${onOn} on-topic (lift shows ${onShown}), ${offOn} off-topic (lift shows ${shownLift}; "channel as proof" would show all ${offOn})`);
console.log('    off-topic uploads of on-topic channels that correctly STAY HIDDEN:');
for (const [k, title, ch, e] of kept.sort((x, y) => y[3].channel - x[3].channel).slice(0, 12)) console.log(`      [${k}] "${title.slice(0, 64)}" — ${ch} | title ${e.title.toFixed(2)} channel ${e.channel.toFixed(2)} → ${e.score.toFixed(2)}`);
console.log('    off-topic uploads that LEAK through:');
for (const [k, title, ch, e] of leaked.sort((x, y) => y[3].channel - x[3].channel).slice(0, 12)) console.log(`      [${k}] "${title.slice(0, 64)}" — ${ch} | title ${e.title.toFixed(2)} channel ${e.channel.toFixed(2)} → ${e.score.toFixed(2)}`);

// (b) transfer to another base scorer: raw cosine on "title — channel", uploads as raw cosine on titles
const F = new Map(data.videos.map((v) => [v.videoId, fieldsFor(v, 'card+channel', data.channels)]));
const cardText = (v) => { const f = F.get(v.videoId); return `${clean(f.title)} — ${clean(f.channel)}`; };
await embedAll([...phrases, ...data.videos.map(cardText), ...[...F.values()].flatMap((f) => f.channelRecent.map((r) => clean(r.title)))]);
const raw = (v, p) => dot(E(cardText(v)), E(p));
const rawProfile = (v, p, k = 3) => channelProfile(F.get(v.videoId).channelRecent.map((r) => clean(r.title)).filter(Boolean).map((t) => dot(E(t), E(p))), k);
console.log('\n(b) the same lift on a different base scorer (raw cosine, no calibration):');
console.log(line('raw cosine "title — channel"', quick(raw, data)));
console.log(line('raw cosine + lift(top3, 0.5)', quick((v, p) => lift(raw(v, p), rawProfile(v, p)), data)));
console.log(line('raw cosine + lift(top1, 0.5)', quick((v, p) => lift(raw(v, p), rawProfile(v, p, 1)), data)));
console.log(line('raw cosine + lift(top5, 0.5)', quick((v, p) => lift(raw(v, p), rawProfile(v, p, 5)), data)));

// (c) the threshold moves from 2.67 to 3.06 with the lift. Cards with no channel data keep s = b:
const f1At = (score, t) => meanOf(tasksOf(score, data).map((x) => prf(x.scores, x.labels, t).f1));
console.log(`\n(c) macroF1 of title-only scores at the baseline threshold ${A.tau.toFixed(2)}: ${pc(f1At(base, A.tau))}; at the lift's threshold ${B.tau.toFixed(2)}: ${pc(f1At(base, B.tau))}`);
console.log(`    macroF1 of lifted scores at ${A.tau.toFixed(2)}: ${pc(f1At(model.score, A.tau))}; at ${B.tau.toFixed(2)}: ${pc(f1At(model.score, B.tau))}`);
for (const t of [2.4, 2.6, 2.8, 3.0, 3.2, 3.4, 3.6]) console.log(`    tau ${t.toFixed(1)}: title-only ${pc(f1At(base, t))}   lifted ${pc(f1At(model.score, t))}`);
