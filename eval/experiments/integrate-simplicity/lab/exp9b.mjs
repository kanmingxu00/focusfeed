import { run } from './abl.mjs';
const FULL = { handicap: 0.25, chBelow: 2.5, trTied: true, trBand: 1 };
const tiers = ['watch', 'watch+transcript'];
for (const tau of [3.5, 3.6, 3.7]) await run([
  ['cat,tags,desc h.25 (FULL)', {}, {}],
  ['tags,desc h.15', {}, { watchTexts: ['tags', 'desc'], handicap: 0.15 }],
  ['tags h0', {}, { watchTexts: ['tags'], handicap: 0 }],
  ['tags else desc h0', {}, { watchTexts: ['tagsElseDesc'], handicap: 0 }],
  ['tags else desc h.1', {}, { watchTexts: ['tagsElseDesc'], handicap: 0.1 }],
  ['tags h0 [unknown]', { unknown: true }, { watchTexts: ['tags'], handicap: 0 }],
  ['tags else desc h0 [unknown]', { unknown: true }, { watchTexts: ['tagsElseDesc'], handicap: 0 }],
  ['tags,desc h.15 [unknown]', { unknown: true }, { watchTexts: ['tags', 'desc'], handicap: 0.15 }],
  ['cat,tags,desc h.25 [unknown]', { unknown: true }, {}],
  ['merged h0 [unknown]', { unknown: true }, { watchTexts: ['merged'], handicap: 0 }],
], { tau, baseCombine: FULL, tiers });
