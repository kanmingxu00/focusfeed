// Lab 17: transcript settings re-checked on the final scorer (narrow development topics), incl. the unknown regime and slider positions.
import { kbLookup, lexiconLookup, makeScorerWith, PARAMS, resolve } from './final.mjs';
import { ctxFor, devData, f1, memoize, personasAt, summarize, tasksOf } from './evalkit.mjs';
import { withoutTopics } from './unknown.mjs';
const data = devData();
const unk = await withoutTopics(data.kb, data.topics, { lexicon: (p, lex) => lexiconLookup(p, lex, PARAMS.LEXICON_MIN_SIM), kb: kbLookup });
const run = async (overrides, sw = {}, unknown = false) => {
  const P = { ...PARAMS, ...overrides };
  const score = memoize(await makeScorerWith(overrides, unknown ? { ...sw, lexicon: unk.lexicon } : sw)(ctxFor('watch+transcript', data, unknown ? unk.kb : data.kb)));
  const sum = summarize(tasksOf(score), P.tau), per = personasAt(score, resolve, P);
  return `${f1(sum.cvAll)} ${f1(sum.fixedF1)} ${f1(per.accuracy)} ${String(per.errors).padStart(4)}`;
};
console.log('setting'.padEnd(30) + 'known: cvAll F1@tau acc errs  | unknown: cvAll F1@tau acc errs');
console.log('transcript off'.padEnd(30) + await run({}, { noTranscript: true }) + '  |  ' + await run({}, { noTranscript: true }, true));
for (const neutral of [2.8, 3.0, 3.1, 3.2, 3.3, 3.4, 3.5]) for (const beta of [0.35, 0.5]) console.log(`neutral ${neutral} beta ${beta}`.padEnd(30) + await run({ TRANSCRIPT_NEUTRAL: neutral, TRANSCRIPT_WEIGHT: beta }) + '  |  ' + await run({ TRANSCRIPT_NEUTRAL: neutral, TRANSCRIPT_WEIGHT: beta }, {}, true));
console.log('\nslider positions (band recentred), neutral 3.2 vs 3.5 vs off: F1@tau acc errs');
for (const tau of [3.0, 3.25, 3.5, 3.75, 4.0, 4.25]) {
  const cells = [];
  for (const n of ['off', 3.2, 3.5]) { const r = await run(n === 'off' ? { tau } : { tau, TRANSCRIPT_NEUTRAL: n }, n === 'off' ? { noTranscript: true } : {}); cells.push(`${String(n).padEnd(4)} ${r.slice(6)}`); }
  console.log(`tau ${tau}`.padEnd(10) + cells.join('   |   '));
}
