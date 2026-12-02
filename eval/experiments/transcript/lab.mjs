// Runs named groups of transcript variants on the watch+transcript tier and prints one row each.
// Usage: node eval/experiments/transcript/lab.mjs <group> [<group> ...]
import { evaluateTier, loadSplit } from '../../lib/run.mjs';
import { pct } from '../../lib/metrics.mjs';
import { transcriptScorer } from './common.mjs';

const data = loadSplit('dev');
const C5 = { chars: 3000, chunk: 600, pool: 'max' };
const MAX = { kind: 'max', delta: 0 };

const groups = {
  // how to cut the transcript (fusion fixed to plain max, always on)
  representation: [
    ['first 500 chars, one text', { rep: { chars: 500, chunk: 0 } }],
    ['first 1000 chars, one text', { rep: { chars: 1000, chunk: 0 } }],
    ['first 3000 chars, one text (model truncates)', { rep: { chars: 3000, chunk: 0 } }],
    ['first 6000 chars, one text (model truncates)', { rep: { chars: 6000, chunk: 0 } }],
    ['600-char chunks, first 600, max', { rep: { ...C5, chars: 600 } }],
    ['600-char chunks, first 1200, max', { rep: { ...C5, chars: 1200 } }],
    ['600-char chunks, first 3000, max', { rep: C5 }],
    ['600-char chunks, first 6000, max', { rep: { ...C5, chars: 6000 } }],
    ['600-char chunks, first 3000, top-2 mean', { rep: { ...C5, pool: 'top2' } }],
    ['600-char chunks, first 3000, top-3 mean', { rep: { ...C5, pool: 'top3' } }],
    ['600-char chunks, first 3000, mean', { rep: { ...C5, pool: 'mean' } }],
    ['600-char chunks, first 6000, top-2 mean', { rep: { ...C5, chars: 6000, pool: 'top2' } }],
    ['600-char chunks, first 6000, top-3 mean', { rep: { ...C5, chars: 6000, pool: 'top3' } }],
    ['300-char chunks, first 3000, max', { rep: { ...C5, chunk: 300 } }],
    ['300-char chunks, first 3000, top-3 mean', { rep: { ...C5, chunk: 300, pool: 'top3' } }],
    ['1200-char chunks, first 3000, max', { rep: { ...C5, chunk: 1200 } }],
  ],
  title: [
    ['title + first 500, one text', { rep: { chars: 500, chunk: 0, prefix: 'title' } }],
    ['title + first 1000, one text', { rep: { chars: 1000, chunk: 0, prefix: 'title' } }],
    ['title + 600-char chunks, first 600, max', { rep: { ...C5, chars: 600, prefix: 'title' } }],
    ['title + 600-char chunks, first 1200, max', { rep: { ...C5, chars: 1200, prefix: 'title' } }],
    ['title + 600-char chunks, first 3000, max', { rep: { ...C5, prefix: 'title' } }],
    ['title + 600-char chunks, first 6000, max', { rep: { ...C5, chars: 6000, prefix: 'title' } }],
    ['title + 600-char chunks, first 3000, top-2 mean', { rep: { ...C5, prefix: 'title', pool: 'top2' } }],
    ['title + 600-char chunks, first 3000, top-3 mean', { rep: { ...C5, prefix: 'title', pool: 'top3' } }],
    ['title + 600-char chunks, first 3000, mean', { rep: { ...C5, prefix: 'title', pool: 'mean' } }],
    ['title + 600-char chunks, first 6000, top-3 mean', { rep: { ...C5, chars: 6000, prefix: 'title', pool: 'top3' } }],
  ],
};

const fusionGroup = (label, rep) => [
  [`${label} | max`, { rep, fusion: MAX }],
  [`${label} | max, delta 0.5`, { rep, fusion: { kind: 'max', delta: 0.5 } }],
  [`${label} | max, delta 1`, { rep, fusion: { kind: 'max', delta: 1 } }],
  [`${label} | mix alpha 0.25`, { rep, fusion: { kind: 'mix', alpha: 0.25 } }],
  [`${label} | mix alpha 0.5`, { rep, fusion: { kind: 'mix', alpha: 0.5 } }],
  [`${label} | mix alpha 0.75`, { rep, fusion: { kind: 'mix', alpha: 0.75 } }],
  [`${label} | mix alpha 1 (transcript replaces watch)`, { rep, fusion: { kind: 'mix', alpha: 1 } }],
  [`${label} | boost beta 0.5`, { rep, fusion: { kind: 'boost', beta: 0.5 } }],
];
groups.fusion = [
  ...fusionGroup('one text 3000', { chars: 3000, chunk: 0 }),
  ...fusionGroup('one text 1000', { chars: 1000, chunk: 0 }),
  ...fusionGroup('chunks x5 centroid', { ...C5, pool: 'centroid' }),
  ...fusionGroup('chunks x5 max', C5),
  ...fusionGroup('chunks x5 top-2', { ...C5, pool: 'top2' }),
  ...fusionGroup('chunks x5 mean', { ...C5, pool: 'mean' }),
  ...fusionGroup('title+chunks x5 top-2', { ...C5, prefix: 'title', pool: 'top2' }),
  ...fusionGroup('title+chunks x5 mean', { ...C5, prefix: 'title', pool: 'mean' }),
];

export async function row(name, config, tier = 'watch+transcript') {
  const r = await evaluateTier(transcriptScorer(config), tier, data, {});
  console.log(`${name.padEnd(58)} ${pct(r.scorer.mAP).padStart(6)}  ${pct(r.scorer.macroF1).padStart(6)}  ${pct(r.scorer.cvMacroF1).padStart(6)}  ${pct(r.scorer.oracleMacroF1).padStart(6)} | ${pct(r.personas.accuracy).padStart(6)}  ${pct(r.personas.wronglyShown).padStart(6)}  ${pct(r.personas.wronglyHidden).padStart(6)}  tau ${r.scorer.tau.toFixed(2)}`);
  return r;
}

if (process.argv[1].endsWith('lab.mjs')) {
  console.log(`${'variant'.padEnd(58)} ${'mAP'.padStart(6)}  ${'macF1'.padStart(6)}  ${'cvF1'.padStart(6)}  ${'orcF1'.padStart(6)} | ${'p.acc'.padStart(6)}  ${'shown'.padStart(6)}  ${'hidden'.padStart(6)}`);
  await row('watch (baseline, no transcript)', {}, 'watch');
  for (const g of process.argv.slice(2)) {
    console.log(`--- ${g}`);
    for (const [name, config] of groups[g]) await row(name, config);
  }
}
