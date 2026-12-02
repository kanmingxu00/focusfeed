import { run } from './abl.mjs';
const S = { watchTexts: ['tagsElseDesc'], handicap: 0, chBelow: 1, trTied: true, trBand: 0.5 };
for (const tau of [3.4, 3.5, 3.6]) await run([
  ['1200 chars, 2x600 centroid, min 50 words', {}, {}],
  ['600 chars (1 embedding), min 50', { trChars: 600 }, {}],
  ['600 chars, no min-words filter', { trChars: 600, trMinDistinct: 0 }, {}],
  ['1200 chars, no min-words filter', { trMinDistinct: 0 }, {}],
  ['1800 chars, 3x600', { trChars: 1800 }, {}],
  ['1000 chars, one text', { trChars: 1000, trChunk: 1000 }, {}],
  ['1200 chars, min 25 words', { trMinDistinct: 25 }, {}],
  ['beta .35 (tied)', {}, { trBeta: 0.35 }],
  ['beta .65 (tied)', {}, { trBeta: 0.65 }],
  ['no transcript', {}, { transcript: false }],
], { tau, base: { maxTerms: 6 }, baseCombine: S, tiers: ['watch+transcript'] });
