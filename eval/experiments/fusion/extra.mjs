// Two follow-ups to the recommended rule:
//  (1) cascade: fetch comments / channel uploads / transcript only for close calls. Which trigger, how often, how much of the gain?
//  (2) how sensitive is the rule to the null constants? ("online" = constants measured on the evaluation pairs themselves, label-free)
import { prf } from '../../lib/metrics.mjs';
import { summarize, tasksFor, p1, data, phrases } from './evalx.mjs';
import { buildEvidence, avg } from './lib.mjs';
import { fuse, fieldValues, rule, NULLS, TITLE_NULL, AGG } from './fuse.mjs';

const FIELDS = { desc: 'max', tags: 'first', chapters: 'first', hashtags: 'first', comments: 'top3', channel: 'top3', transcript: 'top2' };
const FINAL = { fields: FIELDS, weights: [1 / 3, 1 / 3, 1 / 3], norm: 'scale' };
const W = await buildEvidence({ videos: data.videos, phrases, tier: 'watch', channels: data.channels });
const A = await buildEvidence({ videos: data.videos, phrases, tier: 'watch+all', channels: data.channels });
const r = rule(FINAL);
const sW = (v, p) => r(W.evidence(v, p)), sA = (v, p) => r(A.evidence(v, p));
const TAU = 2.93; // the single threshold that is best jointly for card, watch and watch+all (finalists.mjs)

console.log('\n=== (1) cascade: watch score, upgraded to watch+all only when triggered (threshold fixed at 2.93) ===');
console.log(`${'trigger'.padEnd(52)} fetch rate (pairs)  videos fetched for ≥1 of 12 topics |  mAP macroF1@2.93 cvAll`);
const lone = (v, p) => { const ev = W.evidence(v, p); return sW(v, p) < TAU && Math.max(-Infinity, ...fieldValues(ev, FINAL).map((x) => x.value)) >= TAU; };
const band = (d) => (v, p) => Math.abs(sW(v, p) - TAU) <= d;
const TRIGGERS = {
  'never (watch only)': () => false,
  'within ±0.5 of the threshold': band(0.5),
  'within ±1 of the threshold': band(1),
  'within ±1.5 of the threshold': band(1.5),
  'lone vote: hidden, but one source alone ≥ threshold': lone,
  'lone vote OR within ±0.5': (v, p) => lone(v, p) || band(0.5)(v, p),
  'lone vote OR within ±1': (v, p) => lone(v, p) || band(1)(v, p),
  'always (watch+all)': () => true,
};
for (const [name, trig] of Object.entries(TRIGGERS)) {
  const score = (v, p) => (trig(v, p) ? sA(v, p) : sW(v, p));
  const tasks = tasksFor(score), s = summarize(tasks);
  let n = 0, hit = 0; const vids = new Set();
  for (const v of data.videos) for (const p of phrases) { n++; if (trig(v, p)) { hit++; vids.add(v.videoId); } }
  console.log(`${name.padEnd(52)} ${p1(hit / n).padStart(8)}%          ${p1(vids.size / data.videos.length).padStart(8)}%                  | ${p1(s.mAP)} ${p1(avg(tasks.map((t) => prf(t.scores, t.labels, TAU).f1)))}       ${p1(s.cvAll)}`);
}

console.log('\n=== (2) sensitivity to the null constants (watch+all) ===');
const show = (label, score) => { const s = summarize(tasksFor(score)); console.log(`${label.padEnd(60)} mAP ${p1(s.mAP)}  macroF1 ${p1(s.macroF1)}  cvAll ${p1(s.cvAll)}  tau ${s.tau.toFixed(2)}`); };
show('shipped constants (60 unrelated KB topics × dev videos)', sA);
// "online": field means / sds measured on the very pairs being scored (no labels) — what running statistics would converge to
const stats = {};
for (const f of ['title', ...Object.keys(FIELDS)]) {
  const xs = [];
  for (const v of data.videos) for (const p of phrases) { const ev = A.evidence(v, p); if (ev[f]?.length) xs.push(f === 'title' ? ev.title[0] : AGG[FIELDS[f]](ev[f])); }
  const m = avg(xs); stats[f] = { mean: m, sd: Math.sqrt(avg(xs.map((x) => (x - m) ** 2))) };
}
const withNulls = (nulls, tnull) => (v, p) => {
  const ev = A.evidence(v, p), t = ev.title[0];
  const gaps = Object.entries(FIELDS).filter(([f]) => ev[f]?.length).map(([f, a]) => tnull.mean + ((AGG[a](ev[f]) - nulls[f].mean) * tnull.sd) / nulls[f].sd - t).filter((g) => g > 0).sort((a, b) => b - a).slice(0, 3);
  return t + gaps.reduce((a, b) => a + b, 0) / 3;
};
show('online constants (measured on the evaluation pairs, no labels)', withNulls(stats, stats.title));
const shipped = Object.fromEntries(Object.entries(FIELDS).map(([f, a]) => [f, NULLS[`${f}.${a}`]]));
for (const [dm, ds] of [[0.3, 1], [-0.3, 1], [0, 1.15], [0, 0.85]]) show(`shipped constants, every field mean ${dm >= 0 ? '+' : ''}${dm}, sd ×${ds}`, withNulls(Object.fromEntries(Object.entries(shipped).map(([f, n]) => [f, { mean: n.mean + dm, sd: n.sd * ds }])), TITLE_NULL));
console.log('online stats:', Object.entries(stats).map(([f, s]) => `${f} ${s.mean.toFixed(2)}/${s.sd.toFixed(2)}`).join('  '));
