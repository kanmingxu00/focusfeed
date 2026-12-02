// Per-phrasing F1 at the fixed tau: what does the KB fallback do, phrase by phrase?
import { p1, scorerFor, tasksOf } from './kit.mjs';
import { prf, averagePrecision } from '../../../lib/metrics.mjs';
const tau = Number(process.argv[2] ?? 3.6);
const S = { watchTexts: ['tagsElseDesc'], handicap: 0, chBelow: 2.5, trTied: true, trBand: 1, tau };
const V = [['S', {}], ['lexOnly', { kbTerms: false }], ['kb6', { maxTerms: 6 }], ['none', { kbTerms: false, lexicon: false }]];
for (const tier of ['card', 'watch']) {
  const T = [];
  for (const [, fo] of V) T.push(tasksOf(await scorerFor(tier, fo, S)));
  console.log(`\n${tier}: F1@${tau} (AP)   ${V.map(([n]) => n.padEnd(14)).join('')}`);
  T[0].forEach((t, i) => {
    const cells = T.map((ts) => `${p1(prf(ts[i].scores, ts[i].labels, tau).f1)} (${p1(averagePrecision(ts[i].scores, ts[i].labels))})`);
    const differs = cells[0] !== cells[1] ? '*' : ' ';
    console.log(`${differs} ${t.phrase.padEnd(28)} ${cells.join(' ')}`);
  });
}
