// Exploratory only (not part of their recommendation): does a parameter-light guard on KB terms remove the
// single-generic-term false matches ("tech stack", "debugging", "Bitcoin ETF") without losing the mukbang gain?
import { loadSplit, makeScorerWith, measure, prepare, row } from './lib.mjs';
const data = loadSplit('dev');
const variants = [
  ['KB only, no guard', { channelPrior: false }, 'card', 'watch'],
  ['KB only, guard name>=0 (kb terms)', { channelPrior: false, termGuard: 0 }, 'card', 'watch'],
  ['KB only, guard name>=1 (kb terms)', { channelPrior: false, termGuard: 1 }, 'card', 'watch'],
  ['KB only, guard name>=0 (all terms)', { channelPrior: false, termGuard: 0, guardScope: 'all' }, 'card', 'watch'],
  ['both, guard name>=0 (kb terms)', { termGuard: 0 }, 'card+channel', 'watch+channel'],
  ['both, guard name>=1 (kb terms)', { termGuard: 1 }, 'card+channel', 'watch+channel'],
];
for (const [name, o, ...tiers] of variants) for (const tier of tiers) {
  const cached = await prepare(makeScorerWith(o), tier, data);
  console.log(row(name, measure(cached, tier, data, { multi: true })));
  console.log('      ' + [[0], [1], [2]].map((phr) => { const r = measure(cached, tier, data, { phrasings: phr }); return `phrasing ${phr[0]}: cv ${(100 * r.scorer.cvMacroF1).toFixed(1)} pAcc ${(100 * r.persona.accuracy).toFixed(1)}`; }).join(' | '));
}
