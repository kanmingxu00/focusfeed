// What errors/best.mjs still gets wrong (each tier at its own best global threshold), with the debug label.
//   node eval/experiments/errors/remaining.mjs [tier] [--list]
import { evaluateTier, loadSplit } from '../../lib/run.mjs';
import { errorsOf } from './diff.mjs';
import { makeScorer } from './best.mjs';
const tier = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'card+channel';
const data = loadSplit('dev');
let scorer;
const r = await evaluateTier(async (ctx) => (scorer = await makeScorer(ctx)), tier, data);
const errors = [...errorsOf(r, data).values()];
const count = (f) => errors.filter(f).length;
console.log(`${tier}: tau ${r.scorer.tau.toFixed(2)}, wrongly hidden ${count((e) => e.kind === 'FN')}, wrongly shown ${count((e) => e.kind === 'FP')}`);
const tally = (rows, key) => Object.entries(rows.reduce((a, e) => { const k = key(e); a[k] = (a[k] ?? 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ');
console.log('  hidden by phrasing: ' + tally(errors.filter((e) => e.kind === 'FN'), (e) => e.phrase));
console.log('  shown by (topic <- what the video is): ' + tally(errors.filter((e) => e.kind === 'FP'), (e) => `${e.topic} <- ${Object.entries(e.video.labels ?? {}).filter(([, v]) => v === 'yes').map(([k]) => k).join('+') || 'other'}`));
if (process.argv.includes('--list')) for (const e of errors) { const x = scorer.explain(e.video, e.phrase); console.log(`  ${e.kind === 'FN' ? 'HIDDEN' : 'SHOWN '} ${e.phrase.padEnd(26)} ${x.score.toFixed(2).padStart(5)} | ${e.video.title.slice(0, 64)} — ${e.video.channel.slice(0, 18)} | ${x.label}`); }
