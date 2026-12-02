import { run } from './abl.mjs';
const FO = { maxTerms: 6, kbCtx: false, hashtags: false, maxTags: 999, trChars: 600, trMinDistinct: 0 };
const S = { watchTexts: ['tagsElseDesc'], handicap: 0, chBelow: 1, trTied: true, trBeta: 1 / 3, trBand: 0.5 };
const which = process.argv[2] ?? 'misc';
if (which === 'misc') await run([
  ['FINAL candidate', {}, {}],
  ['no hashtags in the tag list', { hashtags: false }, {}],
  ['all tags (no cap of 40)', { maxTags: 999 }, {}],
  ['12 tags', { maxTags: 12 }, {}],
  ['description 300', { descChars: 300 }, {}],
  ['channel top 1', {}, { chTopK: 1 }],
  ['channel top 5', {}, { chTopK: 5 }],
  ['channel weight .3', {}, { chWeight: 0.3 }],
  ['channel weight .7', {}, { chWeight: 0.7 }],
  ['channel 8 uploads', { uploads: 8 }, {}],
  ['channel band 1.5', {}, { chBelow: 1.5 }],
  ['hint .5', { hint: 0.5 }, {}],
  ['hint .7', { hint: 0.7 }, {}],
  ['KB terms plain', { kbCtx: false }, {}],
  ['no plural fold', { kbFold: false }, {}],
  ['lexicon exact only', { lexNearest: 1 }, {}],
  ['lexicon ctx too', { lexCtx: true }, {}],
], { tau: 3.5, base: FO, baseCombine: S });
if (which === 'comments') {
  const tiers = ['watch+comments', 'watch+all'];
  await run([
    ['no comments (watch / +transcript)', {}, {}],
    ['comments avg, band .5', {}, { comments: 'avg' }],
    ['comments avg, band .5, offset 1', {}, { comments: 'avg', cmOffset: 1 }],
    ['comments avg, band .5, offset 1.5', {}, { comments: 'avg', cmOffset: 1.5 }],
    ['comments rescue, band .5', {}, { comments: 'rescue' }],
    ['comments rescue, band .5, offset 1', {}, { comments: 'rescue', cmOffset: 1 }],
    ['comments rescue, band .5, offset 1.5', {}, { comments: 'rescue', cmOffset: 1.5 }],
    ['comments rescue, band 1, offset 1', {}, { comments: 'rescue', cmOffset: 1, cmBand: 1 }],
    ['comments rescue, band 1, offset 1.5', {}, { comments: 'rescue', cmOffset: 1.5, cmBand: 1 }],
    ['comments rescue, band 1, offset 2', {}, { comments: 'rescue', cmOffset: 2, cmBand: 1 }],
  ], { tau: 3.5, base: FO, baseCombine: S, tiers });
}
