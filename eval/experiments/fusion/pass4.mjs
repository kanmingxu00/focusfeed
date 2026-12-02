// Fourth pass: K (number of slots), field normalisation and per-field aggregation, across the watch tiers.
import { summarize, tasksFor, p1, data, phrases } from './evalx.mjs';
import { buildEvidence } from './lib.mjs';
import { rule } from './fuse.mjs';

const tiers = (process.argv[2] ?? 'watch,watch+comments,watch+channel,watch+transcript,watch+all').split(',');
const W = (K) => Array(K).fill(1 / K);
const WATCH = { desc: 'max', tags: 'first', chapters: 'first', hashtags: 'first' };
const VARIANTS = [
  ['title only', { fields: {}, weights: [1] }],
  ['max (K=1), raw', { fields: 'ALL:max', weights: W(1), norm: 'none' }],
  ['K=2 raw', { fields: 'ALL:top3', weights: W(2), norm: 'none' }],
  ['K=3 raw, extras top3', { fields: 'ALL:top3', weights: W(3), norm: 'none' }],
  ['K=3 raw, extras mean', { fields: 'ALL:mean', weights: W(3), norm: 'none' }],
  ['K=3 raw, extras max', { fields: 'ALL:max', weights: W(3), norm: 'none' }],
  ['K=3 shift, extras top3', { fields: 'ALL:top3', weights: W(3), norm: 'shift' }],
  ['K=3 shift, extras max', { fields: 'ALL:max', weights: W(3), norm: 'shift' }],
  ['K=3 scale, extras top3', { fields: 'ALL:top3', weights: W(3), norm: 'scale' }],
  ['K=3 scale, extras mean', { fields: 'ALL:mean', weights: W(3), norm: 'scale' }],
  ['K=3 scale, extras max', { fields: 'ALL:max', weights: W(3), norm: 'scale' }],
  ['K=2 scale, extras top3', { fields: 'ALL:top3', weights: W(2), norm: 'scale' }],
  ['K=4 scale, extras top3', { fields: 'ALL:top3', weights: W(4), norm: 'scale' }],
  ['K=4 shift, extras top3', { fields: 'ALL:top3', weights: W(4), norm: 'shift' }],
  ['K=5 scale, extras top3', { fields: 'ALL:top3', weights: W(5), norm: 'scale' }],
  ['[.4,.3,.2,.1] scale, extras top3', { fields: 'ALL:top3', weights: [0.4, 0.3, 0.2, 0.1], norm: 'scale' }],
  ['[.5,.3,.2] scale, extras top3', { fields: 'ALL:top3', weights: [0.5, 0.3, 0.2], norm: 'scale' }],
];
const table = VARIANTS.map(([label]) => [label]);
for (const tier of tiers) {
  const B = await buildEvidence({ videos: data.videos, phrases, tier, channels: data.channels });
  VARIANTS.forEach(([label, cfg], i) => {
    const extra = typeof cfg.fields === 'string' ? cfg.fields.split(':')[1] : null;
    const fields = extra ? { ...WATCH, comments: extra, channel: extra, transcript: extra === 'top3' ? 'top2' : extra } : cfg.fields;
    const r = rule({ ...cfg, fields });
    const s = summarize(tasksFor((v, p) => r(B.evidence(v, p))));
    table[i].push(`${p1(s.mAP)} ${p1(s.macroF1)} ${p1(s.cvAll)}`);
  });
}
console.log(`\n${'variant (mAP macroF1 cvAll per tier)'.padEnd(36)} ${tiers.map((t) => t.padEnd(19)).join('')}`);
for (const row of table) console.log(`${row[0].padEnd(36)} ${row.slice(1).map((c) => c.padEnd(19)).join('')}`);
