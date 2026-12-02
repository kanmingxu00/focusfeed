// Finalists: one threshold for every tier (the product has ONE strictness setting for cards, watch pages and close calls),
// plus paired bootstrap against the baseline.
import { prf } from '../../lib/metrics.mjs';
import { summarize, tasksFor, p1, data, phrases, pairedBootstrap } from './evalx.mjs';
import { buildEvidence, avg } from './lib.mjs';
import { rule } from './fuse.mjs';

const TIERS = ['card', 'watch', 'watch+comments', 'watch+channel', 'watch+transcript', 'watch+all'];
const W3 = [1 / 3, 1 / 3, 1 / 3];
export const FIELDS = { desc: 'max', tags: 'first', chapters: 'first', hashtags: 'first', comments: 'top3', channel: 'top3', transcript: 'top2' };
const maxFields = Object.fromEntries(Object.keys(FIELDS).map((f) => [f, ['desc', 'comments', 'channel', 'transcript'].includes(f) ? 'max' : 'first']));
const RULES = {
  'baseline max(title, comp)': (ev) => Math.max(ev.title[0], ev.comp?.[0] ?? -Infinity),
  'max over all fields': rule({ fields: maxFields, weights: [1], norm: 'none' }),
  'votes K=3, raw': rule({ fields: FIELDS, weights: W3, norm: 'none' }),
  'votes K=3, null-matched (FINAL)': rule({ fields: FIELDS, weights: W3, norm: 'scale' }),
  'votes K=3, null-matched, cap 3': rule({ fields: FIELDS, weights: W3, norm: 'scale', cap: 3 }),
  'votes [.5,.3,.2], null-matched': rule({ fields: FIELDS, weights: [0.5, 0.3, 0.2], norm: 'scale' }),
  'votes K=4, null-matched': rule({ fields: FIELDS, weights: [0.25, 0.25, 0.25, 0.25], norm: 'scale' }),
};
const EV = {};
for (const tier of TIERS) EV[tier] = await buildEvidence({ videos: data.videos, phrases, tier, channels: data.channels });

console.log(`\n${'rule'.padEnd(34)} ${TIERS.map((t) => t.padEnd(17)).join(' ')}| joint tau`);
console.log(`${''.padEnd(34)} ${TIERS.map(() => 'mAP  F1own F1joint').join(' ')}|`);
for (const [name, r] of Object.entries(RULES)) {
  const tasks = Object.fromEntries(TIERS.map((t) => [t, tasksFor((v, p) => r(EV[t].evidence(v, p)))]));
  const own = Object.fromEntries(TIERS.map((t) => [t, summarize(tasks[t])]));
  const joint = summarize(TIERS.flatMap((t) => tasks[t])).tau;
  const cells = TIERS.map((t) => `${p1(own[t].mAP)} ${p1(own[t].macroF1)} ${p1(avg(tasks[t].map((x) => prf(x.scores, x.labels, joint).f1)))}`);
  console.log(`${name.padEnd(34)} ${cells.join(' ')}| ${joint.toFixed(2)}  own taus: ${TIERS.map((t) => own[t].tau.toFixed(2)).join(' ')}`);
}
console.log('\npaired bootstrap over videos (300 resamples), rule − baseline(watch):');
const base = (v, p) => RULES['baseline max(title, comp)'](EV.watch.evidence(v, p));
for (const name of ['votes K=3, raw', 'votes K=3, null-matched (FINAL)', 'votes [.5,.3,.2], null-matched']) for (const tier of ['watch', 'watch+all']) {
  const b = pairedBootstrap((v, p) => RULES[name](EV[tier].evidence(v, p)), base);
  console.log(`  ${name.padEnd(34)} ${tier.padEnd(10)} ΔmAP ${(b.mAP.mean * 100).toFixed(1)} [${(b.mAP.lo * 100).toFixed(1)}, ${(b.mAP.hi * 100).toFixed(1)}] wins ${(b.mAP.pWin * 100).toFixed(0)}%   ΔmacroF1 ${(b.f1.mean * 100).toFixed(1)} [${(b.f1.lo * 100).toFixed(1)}, ${(b.f1.hi * 100).toFixed(1)}] wins ${(b.f1.pWin * 100).toFixed(0)}%`);
}
