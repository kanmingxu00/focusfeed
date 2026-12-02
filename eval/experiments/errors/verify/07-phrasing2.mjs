// Why does phrasing index 2 get worse with the KB fallback? Remove one KB topic at a time (the fallback then finds nothing for that phrase).
import { loadSplit, makeScorerWith, measure, prepare } from './lib.mjs';
const data = loadSplit('dev');
const drop = (...names) => ({ channelPrior: false, kbFilter: (k) => !names.includes(k.name) });
const variants = [
  ['baseline', { kbFallback: false, channelPrior: false }],
  ['KB only', { channelPrior: false }],
  ['KB only, without kb:programming', drop('programming')],
  ['KB only, without kb:Bitcoin', drop('Bitcoin')],
  ['KB only, without kb:eating challenges', drop('eating challenges')],
  ['KB only, without kb:learn Chinese', drop('learn Chinese')],
  ['KB only, without kb:learn Spanish', drop('learn Spanish')],
  ['KB only, without programming+Bitcoin', drop('programming', 'Bitcoin')],
];
for (const tier of ['card', 'watch']) for (const [name, o] of variants) {
  const cached = await prepare(makeScorerWith(o), tier, data);
  const all = measure(cached, tier, data, { multi: true });
  const r = measure(cached, tier, data, { phrasings: [2], multi: true });
  console.log(`${tier.padEnd(6)} ${name.padEnd(40)} phrasing 2: mAP ${(100 * r.scorer.mAP).toFixed(1)} cvMulti ${(100 * r.multiCv).toFixed(1)} pAcc ${(100 * r.persona.accuracy).toFixed(1)} (A ${(100 * r.persona.byHalf.A).toFixed(1)} B ${(100 * r.persona.byHalf.B).toFixed(1)}) | all phrasings: cvMulti ${(100 * all.multiCv).toFixed(1)} pAcc ${(100 * all.persona.accuracy).toFixed(1)}`);
}
