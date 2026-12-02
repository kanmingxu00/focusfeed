/**
 * Step 4: constants perturbed by about 30% both ways, and the threshold slider (bands follow the threshold),
 * all on final.mjs (makeScorerWith accepts any PARAMS override).
 */
import { loadKB, loadSplit } from '../../../lib/run.mjs';
import { E, embedAll } from '../../../lib/embed.mjs';
import { fieldsFor } from '../../../lib/data.mjs';
import { PARAMS, makeScorerWith, resolve, transcriptText } from '../final.mjs';
import { allPhrases, bestTauOf, cvAll, f, f1At, mean, personasAt, sg, tasksOf } from './vlib.mjs';

const data = loadSplit('dev');
const kb = loadKB();
const phrases = allPhrases(data.topics);
const TIERS4 = ['card', 'card+channel', 'watch', 'watch+transcript'];
const halfTopics = (h) => { const keys = new Set(data.personas.filter((x) => x.half === h).flatMap((x) => [...x.allow, ...x.block])); return data.topics.filter((t) => keys.has(t.key)); };

async function measure(options, tau = options.tau ?? PARAMS.tau, { cv = true } = {}) {
  const cells = [];
  for (const tier of TIERS4) {
    const score = await makeScorerWith(options)({ videos: data.videos, phrases, tier, channels: data.channels, kb });
    const t = tasksOf(score, data); const p = personasAt(score, data, resolve, tau);
    cells.push({ tier, tasks: t, f1: f1At(t, tau), cv: cv ? cvAll(t) : NaN, acc: p.accuracy, shown: p.wronglyShown, hidden: p.wronglyHidden,
      byIndex: [0, 1, 2].map((i) => f1At(t.filter((x) => x.index === i), tau)), byHalf: ['A', 'B'].map((h) => { const keys = new Set(halfTopics(h).map((x) => x.key)); return f1At(t.filter((x) => keys.has(x.topic)), tau); }) });
  }
  return { cells, f1: mean(cells.map((c) => c.f1)), cv: mean(cells.map((c) => c.cv)), acc: mean(cells.map((c) => c.acc)), shown: mean(cells.map((c) => c.shown)), hidden: mean(cells.map((c) => c.hidden)) };
}
const line = (name, m, base) => console.log(`${name.padEnd(40)} ${m.cells.map((c, i) => `${f(c.f1)} (${sg(c.f1 - base.cells[i].f1)})`).join('  ')} | F1 ${f(m.f1)} (${sg(m.f1 - base.f1)})  cv ${f(m.cv)} (${sg(m.cv - base.cv)})  acc ${f(m.acc)} (${sg(m.acc - base.acc)})  shown ${f(m.shown)}  hidden ${f(m.hidden)}`);

console.log('=== A. each constant perturbed (final.mjs; F1 at the FIXED tau 3.5 per tier, then the mean of four tiers) ===');
console.log(`${''.padEnd(40)} ${TIERS4.map((t) => t.padEnd(14)).join('  ')}`);
const base = await measure({});
line('FINAL', base, base);

// are the perturbed transcript texts already embedded? (avoid adding to the shared cache)
await embedAll([]);
const cachedTranscript = (n) => data.videos.every((v) => { const t = transcriptText(fieldsFor(v, 'watch+all', data.channels), { transcriptChars: n }); if (!t) return true; try { return Boolean(E(t)); } catch { return false; } });

const VARIANTS = [
  ['ceilingK 2', { ceilingK: 2 }], ['ceilingK 4', { ceilingK: 4 }],
  ['crowdK 7', { crowdK: 7 }], ['crowdK 13', { crowdK: 13 }],
  ['termWeight 0.42', { termWeight: 0.42 }], ['termWeight 0.78', { termWeight: 0.78 }],
  ['maxTerms 4', { maxTerms: 4 }], ['maxTerms 8', { maxTerms: 8 }],
  ['lexiconMinSim 0.60', { lexiconMinSim: 0.6 }], ['lexiconMinSim 0.80', { lexiconMinSim: 0.8 }], ['lexiconMinSim 0.90', { lexiconMinSim: 0.9 }], ['lexicon exact only (1.01)', { lexiconMinSim: 1.01 }],
  ['descriptionChars 420', { descriptionChars: 420 }], ['descriptionChars 780', { descriptionChars: 780 }],
  ['channelBand 0.7', { channelBand: 0.7 }], ['channelBand 1.3', { channelBand: 1.3 }],
  ['channelTopK 2', { channelTopK: 2 }], ['channelTopK 4', { channelTopK: 4 }],
  ['channelUploads 10', { channelUploads: 10 }], ['channelUploads 5', { channelUploads: 5 }],
  ['channelWeight 0.35', { channelWeight: 0.35 }], ['channelWeight 0.65', { channelWeight: 0.65 }],
  ['transcriptBand 0.35', { transcriptBand: 0.35 }], ['transcriptBand 0.65', { transcriptBand: 0.65 }],
  ['transcriptWeight 0.233', { transcriptWeight: 0.7 / 3 }], ['transcriptWeight 0.433', { transcriptWeight: 1.3 / 3 }],
  ...[300, 420, 780, 900].filter(cachedTranscript).map((n) => [`transcriptChars ${n}`, { transcriptChars: n }]),
];
for (const [name, options] of VARIANTS) line(name, await measure(options), base);

console.log('\n--- constants that move the score scale: at the fixed tau 3.5, and re-centred at their own best tau (bands follow) ---');
for (const [name, options] of [['localWeight 0.35', { localWeight: 0.35 }], ['localWeight 0.65', { localWeight: 0.65 }], ['termWeight 0.42', { termWeight: 0.42 }], ['termWeight 0.78', { termWeight: 0.78 }]]) {
  const fixed = await measure(options, PARAMS.tau, { cv: false });
  const best = bestTauOf(fixed.cells.flatMap((c) => c.tasks), 2, 7, 0.05).tau;
  line(`${name} @3.5`, { ...fixed, cv: NaN }, base);
  line(`${name} @own tau ${best}`, await measure({ ...options, tau: best }, best), base);
}

console.log('\n=== B. the threshold slider: bands centred on the threshold in force (as PIPELINE.md specifies for the product) ===');
console.log('tau    | F1 at tau: card, card+channel (gain), watch, watch+transcript (gain) | persona accuracy per tier | wrongly hidden per tier');
for (const unknown of [false, true]) {
  console.log(unknown ? '--- unknown topics (final.mjs switch) ---' : '--- known topics ---');
  for (const tau of [3.0, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 4.0]) {
    const m = await measure({ tau, unknown }, tau, { cv: false });
    const [c, cc, w, wt] = m.cells;
    console.log(`${tau.toFixed(1)}    | ${f(c.f1)}  ${f(cc.f1)} (${sg(cc.f1 - c.f1)})  ${f(w.f1)}  ${f(wt.f1)} (${sg(wt.f1 - w.f1)}) | ${m.cells.map((x) => f(x.acc)).join(' ')} | ${m.cells.map((x) => f(x.hidden)).join(' ')}`);
  }
}

console.log('\n=== C. close-call gains by phrasing index and by persona half (F1 at tau 3.5; persona accuracy) ===');
{
  const per = {};
  for (const tier of TIERS4) {
    const score = await makeScorerWith({})({ videos: data.videos, phrases, tier, channels: data.channels, kb });
    const p = personasAt(score, data, resolve, PARAMS.tau);
    per[tier] = { cell: base.cells.find((c) => c.tier === tier), rows: p.perPersona };
  }
  const acc = (tier, test) => mean(per[tier].rows.filter(test).map((r) => r.accuracy));
  for (const [a, b] of [['card', 'card+channel'], ['watch', 'watch+transcript'], ['card', 'watch']]) {
    console.log(`${a} → ${b}`);
    console.log(`  F1 by phrasing index: ${[0, 1, 2].map((i) => sg(per[b].cell.byIndex[i] - per[a].cell.byIndex[i])).join(' ')}   by half A/B: ${[0, 1].map((i) => sg(per[b].cell.byHalf[i] - per[a].cell.byHalf[i])).join(' ')}`);
    console.log(`  persona accuracy by phrasing index: ${[0, 1, 2].map((i) => sg(acc(b, (r) => r.phrasing === i) - acc(a, (r) => r.phrasing === i))).join(' ')}   by half A/B: ${['A', 'B'].map((h) => sg(acc(b, (r) => r.half === h) - acc(a, (r) => r.half === h))).join(' ')}`);
    const names = [...new Set(per[a].rows.map((r) => r.persona))];
    console.log(`  per persona (mean of 3 phrasings): ${names.map((n) => `${n} ${sg(acc(b, (r) => r.persona === n) - acc(a, (r) => r.persona === n), 0)}`).join('; ')}`);
  }
}
