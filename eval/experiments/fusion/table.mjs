// The results table for NOTES.md: official harness metrics (evaluateTier) + the all-splits cv + worst single-field attack.
import { evaluateTier } from '../../lib/run.mjs';
import { summarize, tasksFor, data, phrases } from './evalx.mjs';
import { buildEvidence, avg, topk, max } from './lib.mjs';
import { rule, fieldValues, AGG } from './fuse.mjs';
import { attack } from './attack.mjs';

const W = (K) => Array(K).fill(1 / K);
const FIELDS = { desc: 'max', tags: 'first', chapters: 'first', hashtags: 'first', comments: 'top3', channel: 'top3', transcript: 'top2' };
const FINAL = { fields: FIELDS, weights: W(3), norm: 'scale' };
const raw = (ev) => fieldValues(ev, { fields: FIELDS, norm: 'none' }).map((x) => x.value);
const sig = (x) => 1 / (1 + Math.exp(-x));
const fitted = { watch: { tags: 0.5, desc: 0.25, chapters: 0.15 }, 'watch+all': { tags: 0.3, transcript: 0.3, channel: 0.27, comments: 0.17 } };
const VARIANTS = (tier) => ({
  'title only': (ev) => ev.title[0],
  'baseline: max(title, composite text)': (ev) => Math.max(ev.title[0], ev.comp?.[0] ?? -Infinity),
  'max over title + fields': (ev) => Math.max(ev.title[0], ...Object.keys(FIELDS).filter((f) => ev[f]?.length).map((f) => max(ev[f]))),
  'mean over title + fields': (ev) => avg([ev.title[0], ...raw(ev)]),
  'top-3 mean over title + fields': (ev) => avg(topk([ev.title[0], ...raw(ev)], 3)),
  'second best of title + fields': (ev) => { const xs = [ev.title[0], ...raw(ev)]; return xs.length > 1 ? topk(xs, 2)[1] : xs[0]; },
  'noisy-OR (mu=3, T=1)': (ev) => { let q = 1; for (const z of [ev.title[0], ...raw(ev)]) q *= 1 - sig(z - 3); const P = Math.min(1 - 1e-9, Math.max(1e-9, 1 - q)); return 3 + Math.log(P / (1 - P)); },
  'title + capped bonus from best field (w=1, cap 1.5)': (ev) => { const t = ev.title[0]; return t + Math.min(1.5, Math.max(0, Math.max(...raw(ev), t) - t)); },
  'fitted per-field weights, one-sided (in-sample)': (ev) => { const t = ev.title[0]; let b = 0; for (const [f, w] of Object.entries(fitted[tier])) if (ev[f]?.length) b += w * Math.max(0, AGG[f === 'transcript' ? 'max' : FIELDS[f]](ev[f]) - t); return t + b; },
  'votes K=3, two-sided': (ev) => { const t = ev.title[0]; return t + topk(fieldValues(ev, FINAL).map((x) => x.value - t), 3).reduce((a, b) => a + b, 0) / 3; },
  'votes K=3, raw (no null-matching)': rule({ ...FINAL, norm: 'none' }),
  'votes K=2, null-matched': rule({ ...FINAL, weights: W(2) }),
  'votes K=4, null-matched': rule({ ...FINAL, weights: W(4) }),
  'votes K=3, null-matched  ← recommended': rule(FINAL),
});
const pc = (x) => (x * 100).toFixed(1).padStart(5);
const json = [];
for (const tier of ['watch', 'watch+all']) {
  const B = await buildEvidence({ videos: data.videos, phrases, tier, channels: data.channels });
  const atk = Object.keys(FIELDS).filter((f) => data.videos.some((v) => B.pieces(v)[f]));
  console.log(`\n=== ${tier} ===\n${'variant'.padEnd(54)}  mAP macF1  cvF1 cvAll oracl | p.acc shown hiddn | worst flip`);
  for (const [name, r] of Object.entries(VARIANTS(tier))) {
    const e = await evaluateTier(async () => (v, p) => r(B.evidence(v, p)), tier, data);
    const s = summarize(tasksFor((v, p) => r(B.evidence(v, p))));
    const a = name.startsWith('title only') || name.startsWith('baseline') ? null : attack(r, B, s.tau, atk);
    console.log(`${name.padEnd(54)} ${pc(e.scorer.mAP)} ${pc(e.scorer.macroF1)} ${pc(e.scorer.cvMacroF1)} ${pc(s.cvAll)} ${pc(e.scorer.oracleMacroF1)} | ${pc(e.personas.accuracy)} ${pc(e.personas.wronglyShown)} ${pc(e.personas.wronglyHidden)} | ${a ? pc(a.worst) : '  n/a'}`);
    json.push({ variant: name, tier, mAP: +pc(e.scorer.mAP), macroF1: +pc(e.scorer.macroF1), cvMacroF1: +pc(e.scorer.cvMacroF1), cvAll: +pc(s.cvAll), personaAccuracy: +pc(e.personas.accuracy), wronglyShown: +pc(e.personas.wronglyShown), wronglyHidden: +pc(e.personas.wronglyHidden), worstFlip: a ? +pc(a.worst) : null });
  }
}
console.log('\n' + JSON.stringify(json));
