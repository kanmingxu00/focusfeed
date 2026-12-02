// Verifier: persona-level checks (halves, phrasings, block-list behaviour, gated product variant, simpler variants).
// node eval/experiments/channel/verify/persona.mjs [card+channel|watch+channel]
import { resolve } from '../../../lib/baseline.mjs';
import { evaluatePersonas } from '../../../lib/metrics.mjs';
import { defaultGrid, loadSplit } from '../../../lib/run.mjs';
import { build, liftScorer, summary, line, meanOf, pc, bestTau, tasksOf } from './kit.mjs';

const tier = process.argv[2] ?? 'card+channel';
const data = loadSplit('dev');
const { videos, topics, channels, personas } = data;
const phrases = [...new Set(topics.flatMap((t) => t.phrasings))];
const F = await build({ videos, phrases, tier, channels });
const base = F.b;

/** Same protocol as eval/lib/run.mjs (tune on one persona half, test on the other), but allow and block scorers may differ. */
function personaCV(allowScore, blockScore, tauCenter, fixed = null) {
  const decideWith = (params) => (video, persona) => resolve({ allow: persona.allowPhrases.map((p) => allowScore(video, p)), block: persona.blockPhrases.map((p) => blockScore(video, p)) }, params);
  const run = (subset, params) => evaluatePersonas(decideWith(params), { videos, topics, personas: subset });
  if (fixed) { const r = run(personas, fixed); return { ...r, folds: [] }; }
  const grid = defaultGrid(tauCenter);
  const tune = (subset) => grid.map((params) => ({ params, accuracy: run(subset, params).accuracy })).sort((a, b) => b.accuracy - a.accuracy)[0].params;
  const folds = ['A', 'B'].map((h) => { const params = tune(personas.filter((p) => p.half !== h)); return { half: h, params, result: run(personas.filter((p) => p.half === h), params) }; });
  const avg = (f) => meanOf(folds.map((x) => f(x.result)));
  return { accuracy: avg((r) => r.accuracy), wronglyShown: avg((r) => r.wronglyShown), wronglyHidden: avg((r) => r.wronglyHidden), perPersona: folds.flatMap((f) => f.result.perPersona), folds };
}

const tauOf = (score) => bestTau(tasksOf(score, data)).tau;
const show = (name, r) => {
  const byHalf = (h) => meanOf(r.perPersona.filter((p) => p.half === h).map((p) => p.accuracy));
  const byPhr = (i) => meanOf(r.perPersona.filter((p) => p.phrasing === i).map((p) => p.accuracy));
  console.log(`${name.padEnd(44)} acc ${pc(r.accuracy)} shown ${pc(r.wronglyShown)} hidden ${pc(r.wronglyHidden)} | half A ${pc(byHalf('A'))} B ${pc(byHalf('B'))} | phrasing0 ${pc(byPhr(0))} 1 ${pc(byPhr(1))} 2 ${pc(byPhr(2))}${r.folds.length ? ' | params ' + r.folds.map((f) => `${f.half}:tau${f.params.tau.toFixed(2)}/b${f.params.tauBlock.toFixed(2)}/m${f.params.margin}`).join(' ') : ''}`);
};

console.log(`\n##### persona checks, tier ${tier} #####`);
const rec = liftScorer(F, {});
const tB = tauOf(base), tR = tauOf(rec);
const pB = personaCV(base, base, tB), pR = personaCV(rec, rec, tR);
show('baseline (cv)', pB);
show('lift k3 w0.5 (cv)', pR);
show('lift on ALLOW topics only (cv)', personaCV(rec, base, tR));
show('lift on BLOCK topics only (cv)', personaCV(base, rec, tB));
for (const [name, opt] of [['lift top1', { k: 1 }], ['lift top5', { k: 5 }], ['lift w0.25', { w: 0.25 }], ['lift w0.375', { w: 0.375 }], ['lift w0.625', { w: 0.625 }], ['lift w0.75', { w: 0.75 }], ['lift 8 uploads', { n: 8 }], ['lift 10 uploads', { n: 10 }]]) {
  const s = liftScorer(F, opt);
  show(`${name} (cv)`, personaCV(s, s, tauOf(s)));
}

console.log('\nfixed parameters, no tuning (tauBlock = tau, margin = 0):');
for (const tau of [2.67, 2.9, 3.06, 3.3]) {
  show(`baseline @${tau}`, personaCV(base, base, 0, { tau, tauBlock: tau, margin: 0 }));
  show(`lift     @${tau}`, personaCV(rec, rec, 0, { tau, tauBlock: tau, margin: 0 }));
  const g = liftScorer(F, { gate: { tau, delta: 2.5 } });
  show(`lift gated d2.5 @${tau}`, personaCV(g, g, 0, { tau, tauBlock: tau, margin: 0 }));
}

// per-persona table
console.log('\nper persona (cv; mean over 3 phrasings) baseline → lift');
const names = [...new Set(pB.perPersona.map((p) => p.persona))];
for (const n of names) {
  const m = (r, f) => meanOf(r.perPersona.filter((p) => p.persona === n).map(f));
  console.log(`  ${n.padEnd(24)} acc ${pc(m(pB, (p) => p.accuracy))} → ${pc(m(pR, (p) => p.accuracy))}   wrongly shown ${pc(m(pB, (p) => p.wronglyShown))} → ${pc(m(pR, (p) => p.wronglyShown))}   wrongly hidden ${pc(m(pB, (p) => p.wronglyHidden))} → ${pc(m(pR, (p) => p.wronglyHidden))}`);
}

// --- duplicate upload titles: does de-duplicating before the top-k matter?
const dedupe = (v) => [...new Set(F.uploadTitles(v))];
let dupChannels = 0; const seen = new Set();
for (const v of videos) { if (seen.has(v.channelId)) continue; seen.add(v.channelId); const t = F.uploadTitles(v); if (new Set(t).size < t.length) dupChannels++; }
console.log(`\nchannels whose feed repeats a title: ${dupChannels} of ${seen.size}`);
const dd = liftScorer(F, { titlesOf: dedupe });
console.log(line('lift, titles de-duplicated', summary(dd, data)));
show('lift, titles de-duplicated (cv)', personaCV(dd, dd, tauOf(dd)));
