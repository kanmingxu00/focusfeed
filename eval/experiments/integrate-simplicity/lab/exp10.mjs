import { run } from './abl.mjs';
const S = { watchTexts: ['tagsElseDesc'], handicap: 0, chBelow: 2.5, trTied: true, trBand: 1 };
for (const tau of [3.5, 3.6]) await run([
  ['S (ctx KB terms, 12)', {}, {}],
  ['KB plain', { kbCtx: false }, {}],
  ['KB plain, max 6', { kbCtx: false, maxTerms: 6 }, {}],
  ['KB ctx, max 6', { maxTerms: 6 }, {}],
  ['KB ctx, max 8', { maxTerms: 8 }, {}],
  ['KB only ctx', { lexicon: false }, {}],
  ['KB only plain', { lexicon: false, kbCtx: false }, {}],
  ['KB only ctx max 6', { lexicon: false, maxTerms: 6 }, {}],
  ['KB only plain max 6', { lexicon: false, kbCtx: false, maxTerms: 6 }, {}],
  ['lexicon only', { kbTerms: false }, {}],
  ['lex ctx + KB ctx', { lexCtx: true }, {}],
  ['no terms', { kbTerms: false, lexicon: false }, {}],
  ['S [unknown]', { unknown: true }, {}],
], { tau, baseCombine: S });
