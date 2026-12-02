// Verifier extras: per-topic effect at a common threshold, off-topic pressure (distractors, placebo profiles), lookup rates.
// node eval/experiments/channel/verify/extras.mjs
import { prf } from '../../../lib/metrics.mjs';
import { withPhrasings } from '../../../lib/personas.mjs';
import { loadSplit } from '../../../lib/run.mjs';
import { build, liftScorer, summary, line, tasksOf, f1At, meanOf, pc, mulberry32 } from './kit.mjs';

const tier = 'card+channel';
const data = loadSplit('dev');
const { videos, topics, channels, personas } = data;
const phrases = [...new Set(topics.flatMap((t) => t.phrasings))];
const F = await build({ videos, phrases, tier, channels });
const base = F.b;
const dedupe = (v) => [...new Set(F.uploadTitles(v))];
const variants = { 'k3 (recommended)': liftScorer(F, {}), 'k1': liftScorer(F, { k: 1 }), 'k1 dedupe': liftScorer(F, { k: 1, titlesOf: dedupe }), 'k3 dedupe': liftScorer(F, { titlesOf: dedupe }), 'k5': liftScorer(F, { k: 5 }), 'w1 proof': liftScorer(F, { w: 1 }) };

// --- A. per-topic precision / recall at COMMON thresholds
console.log('[A] per-topic precision/recall (mean over phrasings): baseline@2.67 | lift@2.67 | lift@3.06');
const tb = tasksOf(base, data), tr = tasksOf(variants['k3 (recommended)'], data);
for (const k of [...new Set(tb.map((t) => t.topic))]) {
  const m = (tasks, tau, f) => meanOf(tasks.filter((t) => t.topic === k).map((t) => prf(t.scores, t.labels, tau)[f]));
  const cell = (tasks, tau) => `P ${pc(m(tasks, tau, 'precision'))} R ${pc(m(tasks, tau, 'recall'))} F1 ${pc(m(tasks, tau, 'f1'))}`;
  console.log(`  ${k.padEnd(18)} ${cell(tb, 2.67)} | ${cell(tr, 2.67)} | ${cell(tr, 3.06)}`);
}

// --- B. off-topic pressure on distractor videos (measurement-only use of sourceKind)
console.log('\n[B] distractor videos (label no for every topic): share of (video, phrase) pairs shown');
const distractors = videos.filter((v) => v.sourceKind === 'distractor' && Object.keys(v.labels ?? {}).length === 0);
const shownRate = (score, tau, vs) => { let n = 0, s = 0; for (const v of vs) for (const p of phrases) { n++; if (score(v, p) >= tau) s++; } return s / n; };
console.log(`  ${distractors.length} clean distractors × ${phrases.length} phrases`);
console.log(`  baseline @2.67 ${pc(shownRate(base, 2.67, distractors))}%   @3.06 ${pc(shownRate(base, 3.06, distractors))}%`);
for (const [name, s] of Object.entries(variants)) console.log(`  ${name.padEnd(18)} @2.67 ${pc(shownRate(s, 2.67, distractors))}%   @3.06 ${pc(shownRate(s, 3.06, distractors))}%`);
// all true negatives
const negRate = (score, tau) => { const t = tasksOf(score, data); let fp = 0, n = 0; for (const x of t) x.scores.forEach((sc, i) => { if (!x.labels[i]) { n++; if (sc >= tau) fp++; } }); return fp / n; };
console.log(`  all label=no pairs: baseline @2.67 ${pc(negRate(base, 2.67))}% @3.06 ${pc(negRate(base, 3.06))}%`);
for (const [name, s] of Object.entries(variants)) console.log(`    ${name.padEnd(18)} @2.67 ${pc(negRate(s, 2.67))}%  @3.06 ${pc(negRate(s, 3.06))}%`);

// --- C. placebo: wrong channel profile (mean over 10 shuffles) — how costly is a misleading profile, by k and w?
console.log('\n[C] placebo profiles (each channel gets another channel\'s uploads; mean over 10 shuffles)');
const ids = [...new Set(videos.map((v) => v.channelId))].sort();
const firstVideoOf = new Map();
for (const v of videos) if (!firstVideoOf.has(v.channelId)) firstVideoOf.set(v.channelId, v);
for (const [name, opt] of [['k1 w0.5', { k: 1 }], ['k3 w0.5', { k: 3 }], ['k5 w0.5', { k: 5 }], ['k3 w0.25', { k: 3, w: 0.25 }], ['k3 w1', { k: 3, w: 1 }]]) {
  const acc = { mAP: [], macroF1: [], f267: [], f306: [] };
  for (let seed = 1; seed <= 10; seed++) {
    const rand = mulberry32(seed);
    const perm = [...ids];
    for (let i = perm.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
    const donorOf = new Map(ids.map((id, i) => [id, perm[i] === id ? perm[(i + 1) % perm.length] : perm[i]]));
    const s = liftScorer(F, { ...opt, titlesOf: (v) => F.uploadTitles(firstVideoOf.get(donorOf.get(v.channelId))) });
    const r = summary(s, data);
    acc.mAP.push(r.mAP); acc.macroF1.push(r.macroF1); acc.f267.push(f1At(r.tasks, 2.67)); acc.f306.push(f1At(r.tasks, 3.06));
  }
  console.log(`  ${name.padEnd(10)} mAP ${pc(meanOf(acc.mAP))}  best macroF1 ${pc(meanOf(acc.macroF1))}  macroF1@2.67 ${pc(meanOf(acc.f267))}  @3.06 ${pc(meanOf(acc.f306))}   (baseline 87.0 / 76.9 / 77.0 / 75.2)`);
}

// --- D. lookup rate per persona under the fetch band, and how many distinct channels that is
console.log('\n[D] share of cards needing a channel lookup (tau − delta ≤ b < tau for a listed topic that could change the outcome)');
for (const tau of [2.67, 3.06]) for (const delta of [2, 2.5, 3]) {
  const rates = [], chans = [];
  for (const persona of withPhrasings(personas, topics)) {
    const listed = [...persona.allowPhrases, ...persona.blockPhrases];
    const hit = videos.filter((v) => listed.some((p) => { const b = base(v, p); return b >= tau - delta && b < tau; }));
    rates.push(hit.length / videos.length);
    chans.push(new Set(hit.map((v) => v.channelId)).size / new Set(videos.map((v) => v.channelId)).size);
  }
  console.log(`  tau ${tau} delta ${delta}: cards ${pc(meanOf(rates))}% (min ${pc(Math.min(...rates))}, max ${pc(Math.max(...rates))}) | distinct channels ${pc(meanOf(chans))}%`);
}

// --- E. simplified candidates, full summary
console.log('\n[E] simplified candidates');
console.log(line('baseline', summary(base, data)));
for (const [name, s] of Object.entries(variants)) console.log(line(name, summary(s, data)));

// --- F. distribution of the channel profile c for on-topic vs off-topic pairs (first phrasing)
console.log('\n[F] channel profile c (top3) by label, first phrasing: quantiles 10/50/90');
const q = (xs, p) => [...xs].sort((a, b) => a - b)[Math.floor(p * (xs.length - 1))];
const cy = [], cn = [];
for (const t of topics) for (const v of videos) {
  const lab = v.labels?.[t.key] ?? 'no'; if (lab === 'borderline') continue;
  const ups = F.u(v, t.phrasings[0]).map((x) => x.score).sort((a, b) => b - a).slice(0, 3); if (!ups.length) continue;
  (lab === 'yes' ? cy : cn).push(meanOf(ups));
}
console.log(`  on-topic  n=${cy.length}: ${[0.1, 0.5, 0.9].map((p) => q(cy, p).toFixed(2)).join(' / ')}`);
console.log(`  off-topic n=${cn.length}: ${[0.1, 0.5, 0.9, 0.99].map((p) => q(cn, p).toFixed(2)).join(' / ')}  share ≥ 3.06: ${pc(cn.filter((x) => x >= 3.06).length / cn.length)}%  ≥ 5.56: ${pc(cn.filter((x) => x >= 5.56).length / cn.length)}%`);
