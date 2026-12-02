// Lab 12: the default threshold with every other constant final — known and unknown regimes, all tiers.
import { compact, compactHeader, evalAll, merge, sumErrors, TIERS } from './pipe.mjs';
import { FINAL_P, FINAL_ST } from './cmp.mjs';
import { devData, f1 } from './evalkit.mjs';
import { withoutTopics as wt } from './unknown.mjs';
import { kbIndex as _ki, kbLookup as _kl, lexiconLookup as _ll } from './core.mjs';
const withoutTopics = (kb, topics) => wt(kb, topics, { lexicon: (p, lex) => _ll(p, lex)?.entry ?? null, kb: (p, k) => _kl(p, k, _ki(k))?.entry ?? null });
const data = devData();
const unk = await withoutTopics(data.kb, data.topics);
console.log(compactHeader());
for (const [regime, st, opts] of [['known', FINAL_ST, {}], ['unknown', { ...FINAL_ST, lexicon: unk.lexicon }, { kb: unk.kb, tag: 'unknown' }]]) {
  console.log(`-- ${regime}`);
  for (const tau of [3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8]) {
    const r = await evalAll(st, merge(FINAL_P, { tau }), opts);
    console.log(compact(`tau ${tau}`, r) + `  Σerr ${sumErrors(r)}  meanF1 ${f1(TIERS.reduce((a, t) => a + r[t].fixedF1, 0) / TIERS.length)}` + `  shown/hidden card ${f1(r.card.persona.wronglyShown, 4)}/${f1(r.card.persona.wronglyHidden, 4)} watch ${f1(r.watch.persona.wronglyShown, 4)}/${f1(r.watch.persona.wronglyHidden, 4)}`);
  }
}
