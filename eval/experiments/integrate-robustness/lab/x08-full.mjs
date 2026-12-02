// Candidate final pipeline: every tier at fixed constants, regimes, margin.
import { makeScorerWith, matchedEntries, nearEntries } from './engine.mjs';
import { build, data, personas, p1, row, HEADER } from './kit.mjs';

const TAU = 3.4;
const TIERS = ['card', 'card+channel', 'watch', 'watch+transcript', 'watch+all'];
const parity = (k) => data.topics.filter((_, i) => i % 2 === k).flatMap((t) => t.phrasings);
const REGIMES = [
  ['known', null],
  ['unknown: matched entries removed', (ps, kb) => matchedEntries(ps, kb)],
  ['mixed: even topics unknown', (ps, kb) => matchedEntries(parity(0), kb)],
  ['mixed: odd topics unknown', (ps, kb) => matchedEntries(parity(1), kb)],
  ['deep unknown: cos ≥ 0.7 removed', (ps, kb) => nearEntries(ps, kb, 0.7)],
  ['deep unknown: cos ≥ 0.5 removed', (ps, kb) => nearEntries(ps, kb, 0.5)],
];
console.log(HEADER);
const want = process.argv[2];
for (const [rname, remove] of REGIMES) {
  if (want && !rname.startsWith(want)) continue;
  console.log(`-- ${rname}`);
  for (const tier of TIERS) {
    const sc = await build(makeScorerWith({ remove }), tier);
    console.log(row(tier, sc, { tau: TAU, margin: 0 }).text);
    if (rname === 'known' && (tier === 'card' || tier === 'watch')) {
      for (const margin of [0.1, 0.25, 0.5]) { const P = personas(sc, { tau: TAU, margin }); console.log(`      margin ${margin}: acc ${p1(P.acc)} sh ${p1(P.shown)} hid ${p1(P.hidden)} A ${p1(P.A.acc)} B ${p1(P.B.acc)}`); }
    }
  }
}
