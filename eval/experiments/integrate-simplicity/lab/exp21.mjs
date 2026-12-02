// "<phrase>: <term>" versus plain KB terms on the final candidate, in the lexicon-first and KB-only regimes.
import { mean, p1, personaEval, resolveMargin, scorerFor, summarize, tasksOf } from './kit.mjs';
const FO = { maxTerms: 6, trChars: 600, trMinDistinct: 0 };
const S = { watchTexts: ['tagsElseDesc'], handicap: 0, chBelow: 1, trTied: true, trBand: 0.5 };
const TIERS = ['card', 'card+channel', 'watch', 'watch+transcript'];
console.log('variant'.padEnd(30), 'per tier: mAP / F1@3.4 / F1@3.5 / F1@3.6 / cvAll / acc@3.5');
for (const [name, fo] of [['lex-first, ctx', {}], ['lex-first, plain', { kbCtx: false }], ['KB only, ctx', { lexicon: false }], ['KB only, plain', { lexicon: false, kbCtx: false }], ['KB only 12, ctx', { lexicon: false, maxTerms: 12 }], ['KB only 12, plain', { lexicon: false, maxTerms: 12, kbCtx: false }]]) {
  const cells = [];
  for (const tier of TIERS) {
    const f = [];
    let s5, acc;
    for (const tau of [3.4, 3.5, 3.6]) { const sc = await scorerFor(tier, { ...FO, ...fo }, { ...S, tau }); const s = summarize(tasksOf(sc), tau); f.push(s.fixedF1); if (tau === 3.5) { s5 = s; acc = personaEval(sc, resolveMargin, { tau }).accuracy; } }
    cells.push({ mAP: s5.mAP, f, cv: s5.cvAll, acc });
  }
  console.log(name.padEnd(30), cells.map((c) => `${p1(c.mAP)} /${c.f.map((x) => p1(x)).join('')} /${p1(c.cv)} /${p1(c.acc)}`).join(' | '), '| mean', p1(mean(cells.map((c) => c.mAP))), p1(mean(cells.flatMap((c) => c.f))), p1(mean(cells.map((c) => c.cv))), p1(mean(cells.map((c) => c.acc))));
}
