import { run } from './abl.mjs';
import { data } from './kit.mjs';
import { fieldsFor } from '../../../lib/data.mjs';
const lens = data.videos.map((v) => (fieldsFor(v, 'watch+transcript', data.channels).transcript ?? '').replace(/\s+/g, ' ').trim().length);
console.log('transcripts: none', lens.filter((n) => n === 0).length, '| 1..599 chars', lens.filter((n) => n > 0 && n < 600).length, '| 600..1199', lens.filter((n) => n >= 600 && n < 1200).length, '| >=1200', lens.filter((n) => n >= 1200).length);
const S = { watchTexts: ['tagsElseDesc'], handicap: 0, chBelow: 1, trTied: true, trBand: 0.5 };
for (const tau of [3.4, 3.5, 3.6]) await run([
  ['600 chars, no filter', { trChars: 600, trMinDistinct: 0 }, {}],
  ['600 chars, needs >= 600 chars', { trChars: 600, trMinDistinct: 0, trMinChars: 600 }, {}],
  ['600 chars, min 50 words', { trChars: 600 }, {}],
  ['500 chars, needs >= 500', { trChars: 500, trChunk: 500, trMinDistinct: 0, trMinChars: 500 }, {}],
  ['800 chars one text, needs >= 800', { trChars: 800, trChunk: 800, trMinDistinct: 0, trMinChars: 800 }, {}],
], { tau, base: { maxTerms: 6 }, baseCombine: S, tiers: ['watch+transcript'] });
