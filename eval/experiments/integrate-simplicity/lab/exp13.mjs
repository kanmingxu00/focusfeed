// Number of KB terms x fixed tau: mean over the four tiers of F1@tau (and cvAll, persona acc).
import { mean, p1, personaEval, resolveMargin, scorerFor, summarize, tasksOf } from './kit.mjs';
const S = { watchTexts: ['tagsElseDesc'], handicap: 0, chBelow: 2.5, trTied: true, trBand: 1 };
const TIERS = ['card', 'card+channel', 'watch', 'watch+transcript'];
const taus = [3.3, 3.4, 3.5, 3.6, 3.7];
console.log('mean over 4 tiers: F1@tau'.padEnd(34), taus.map((t) => String(t).padStart(6)).join(''), ' | acc@tau', taus.map((t) => String(t).padStart(6)).join(''), ' | cvAll  mAP');
for (const [name, fo] of [
  ...[3, 4, 6, 8, 12].map((n) => [`lex + KB first ${n}`, { maxTerms: n }]),
  ['lex only', { kbTerms: false }],
  ...[3, 4, 6, 8, 12].map((n) => [`KB only first ${n}`, { maxTerms: n, lexicon: false }]),
  ['no terms', { kbTerms: false, lexicon: false }],
  ['lex + KB6 [unknown]', { maxTerms: 6, unknown: true }],
]) {
  const f = [], a = []; let cv = 0, map = 0;
  for (const tau of taus) {
    const fs = [], as = [];
    for (const tier of TIERS) { const sc = await scorerFor(tier, fo, { ...S, tau }); const s = summarize(tasksOf(sc), tau); fs.push(s.fixedF1); as.push(personaEval(sc, resolveMargin, { tau }).accuracy); if (tau === 3.5) { cv += s.cvAll / 4; map += s.mAP / 4; } }
    f.push(mean(fs)); a.push(mean(as));
  }
  console.log(name.padEnd(34), f.map((x) => p1(x, 6)).join(''), ' |        ', a.map((x) => p1(x, 6)).join(''), ' |', p1(cv), p1(map));
}
