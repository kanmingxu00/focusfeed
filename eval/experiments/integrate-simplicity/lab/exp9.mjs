import { run } from './abl.mjs';
const FULL = { handicap: 0.25, chBelow: 2.5, trTied: true, trBand: 1 };
const tiers = ['watch', 'watch+transcript'];
for (const tau of [3.5, 3.6, 3.7]) await run([
  ['cat,tags,desc h.25 (FULL)', {}, {}],
  ['tags,desc h.25', {}, { watchTexts: ['tags', 'desc'] }],
  ['tags,desc h.15', {}, { watchTexts: ['tags', 'desc'], handicap: 0.15 }],
  ['tags,desc h0', {}, { watchTexts: ['tags', 'desc'], handicap: 0 }],
  ['tags h0', {}, { watchTexts: ['tags'], handicap: 0 }],
  ['tags h.1', {}, { watchTexts: ['tags'], handicap: 0.1 }],
  ['desc h0', {}, { watchTexts: ['desc'], handicap: 0 }],
  ['merged h0', {}, { watchTexts: ['merged'], handicap: 0 }],
  ['merged h.1', {}, { watchTexts: ['merged'], handicap: 0.1 }],
  ['merged h.25', {}, { watchTexts: ['merged'], handicap: 0.25 }],
  ['cat,merged h.15', {}, { watchTexts: ['cat', 'merged'], handicap: 0.15 }],
  ['cat,tags h.15', {}, { watchTexts: ['cat', 'tags'], handicap: 0.15 }],
], { tau, baseCombine: FULL, tiers });
