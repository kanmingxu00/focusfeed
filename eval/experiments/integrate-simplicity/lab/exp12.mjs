import { run } from './abl.mjs';
const S = { watchTexts: ['tagsElseDesc'], handicap: 0, chBelow: 2.5, trTied: true, trBand: 1 };
const V = (extra) => [
  ['lex+KB', { ...extra }, {}],
  ['lex+KB6', { ...extra, maxTerms: 6 }, {}],
  ['lexOnly', { ...extra, kbTerms: false }, {}],
  ['KBonly', { ...extra, lexicon: false }, {}],
  ['KB6only', { ...extra, lexicon: false, maxTerms: 6 }, {}],
  ['none', { ...extra, lexicon: false, kbTerms: false }, {}],
];
for (const [label, extra, taus] of [['termCal none', {}, [3.4, 3.6]], ['termCal drift', { termCal: 'drift' }, [3.2, 3.4]], ['termCal drift x.5', { termCal: 'drift', driftScale: 0.5 }, [3.3, 3.5]], ['termCal topic ceiling', { termCal: 'topic' }, [3.2, 3.4]]]) {
  for (const tau of taus) { console.log(`\n##### ${label}`); await run(V(extra), { tau, baseCombine: S }); }
}
