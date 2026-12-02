// Ablations around the recommended rule, on watch and watch+all: accuracy and the worst single-field attack.
import { summarize, tasksFor, p1, data, phrases } from './evalx.mjs';
import { buildEvidence } from './lib.mjs';
import { rule, fieldValues } from './fuse.mjs';
import { attack } from './attack.mjs';

const W = (K) => Array(K).fill(1 / K);
const FIELDS = { desc: 'max', tags: 'first', chapters: 'first', hashtags: 'first', comments: 'top3', channel: 'top3', transcript: 'top2' };
const FINAL = { fields: FIELDS, weights: W(3), norm: 'scale' };
const without = (f) => { const { [f]: _, ...rest } = FIELDS; return rest; };
const twoSided = (cfg) => (ev) => { const t = ev.title[0]; const vals = fieldValues(ev, cfg).map((x) => x.value - t).sort((a, b) => b - a).slice(0, cfg.weights.length); return t + vals.reduce((a, g, i) => a + cfg.weights[i] * g, 0); };
const chunksAsVotes = (ev) => { const out = { ...ev }; (ev.desc ?? []).forEach((s, i) => { out[`desc${i}`] = [s]; }); delete out.desc; return out; };
const V = [
  ['FINAL: K=3, null-matched', rule(FINAL)],
  ['no null-matching (raw scores)', rule({ ...FINAL, norm: 'none' })],
  ['shift only (no rescale)', rule({ ...FINAL, norm: 'shift' })],
  ['K=1 (max)', rule({ ...FINAL, weights: W(1) })],
  ['K=2', rule({ ...FINAL, weights: W(2) })],
  ['K=4', rule({ ...FINAL, weights: W(4) })],
  ['weights .5/.3/.2', rule({ ...FINAL, weights: [0.5, 0.3, 0.2] })],
  ['cap total bonus at 3', rule({ ...FINAL, cap: 3 })],
  ['cap total bonus at 2', rule({ ...FINAL, cap: 2 })],
  ['two-sided (fields may lower the score)', twoSided(FINAL)],
  ['description chunks vote separately', (ev) => rule({ ...FINAL, fields: { ...without('desc'), desc0: 'first', desc1: 'first', desc2: 'first' } })(chunksAsVotes(ev))],
  ['+ composite text as a voter', rule({ ...FINAL, fields: { ...FIELDS, comp: 'first' } })],
  ['+ category as a voter', rule({ ...FINAL, fields: { ...FIELDS, category: 'first' } })],
  ...Object.keys(FIELDS).map((f) => [`− ${f}`, rule({ ...FINAL, fields: without(f) })]),
  ['desc: first chunk only', rule({ ...FINAL, fields: { ...FIELDS, desc: 'first' } })],
  ['desc: mean of chunks', rule({ ...FINAL, fields: { ...FIELDS, desc: 'mean' } })],
  ['desc: top-2 mean', rule({ ...FINAL, fields: { ...FIELDS, desc: 'top2' } })],
  ['comments: max', rule({ ...FINAL, fields: { ...FIELDS, comments: 'max' } })],
  ['comments: mean', rule({ ...FINAL, fields: { ...FIELDS, comments: 'mean' } })],
  ['comments: top-3 of first 8', rule({ ...FINAL, fields: { ...FIELDS, comments: 'top3@8' } })],
  ['channel: max', rule({ ...FINAL, fields: { ...FIELDS, channel: 'max' } })],
  ['channel: mean', rule({ ...FINAL, fields: { ...FIELDS, channel: 'mean' } })],
  ['transcript: first chunk', rule({ ...FINAL, fields: { ...FIELDS, transcript: 'first' } })],
  ['transcript: max', rule({ ...FINAL, fields: { ...FIELDS, transcript: 'max' } })],
  ['transcript: mean', rule({ ...FINAL, fields: { ...FIELDS, transcript: 'mean' } })],
  ['transcript: top-3 mean', rule({ ...FINAL, fields: { ...FIELDS, transcript: 'top3' } })],
];
const tiers = ['watch', 'watch+all'];
const rows = V.map(([label]) => [label]);
for (const tier of tiers) {
  const B = await buildEvidence({ videos: data.videos, phrases, tier, channels: data.channels });
  const atk = Object.keys(FIELDS).filter((f) => data.videos.some((v) => B.pieces(v)[f]));
  V.forEach(([, r], i) => {
    const s = summarize(tasksFor((v, p) => r(B.evidence(v, p))));
    const a = attack(r, B, s.tau, atk);
    rows[i].push(`${p1(s.mAP)} ${p1(s.macroF1)} ${p1(s.cvAll)} ${p1(a.worst)}`);
  });
}
console.log(`\n${'ablation'.padEnd(40)} ${tiers.map((t) => `${t}: mAP macF1 cvAll worstFlip`.padEnd(34)).join('')}`);
for (const r of rows) console.log(`${r[0].padEnd(40)} ${r.slice(1).map((c) => c.padEnd(34)).join('')}`);
