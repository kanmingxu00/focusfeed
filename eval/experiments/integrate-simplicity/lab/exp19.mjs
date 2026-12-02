// Choosing the default threshold: F1 and persona accuracy at each fixed tau, per tier, known and unknown regimes.
import { data, mean, p1, personaEval, resolveMargin, scorerFor, summarize, tasksOf } from './kit.mjs';
const FO = { maxTerms: 6, trChars: 600, trMinDistinct: 0 };
const S = { watchTexts: ['tagsElseDesc'], handicap: 0, chBelow: 1, trTied: true, trBand: 0.5 };
const TIERS = ['card', 'card+channel', 'watch', 'watch+transcript'];
const taus = [3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8];
const half = (k) => data.topics.filter((_, i) => i % 2 === k).flatMap((t) => t.phrasings);
console.log(''.padEnd(34), 'F1@tau', taus.map((t) => String(t).padStart(6)).join(''), ' | persona acc@tau', taus.map((t) => String(t).padStart(6)).join(''), '| tuned tau: all, mean over 462 half-splits');
const tot = {};
for (const [regime, unknown] of [['known', false], ['half A unknown', half(0)], ['half B unknown', half(1)], ['all unknown', true]]) {
  for (const tier of TIERS) {
    const f = [], a = []; let s0;
    for (const tau of taus) { const sc = await scorerFor(tier, { ...FO, ...(unknown ? { unknown } : {}) }, { ...S, tau }); const s = summarize(tasksOf(sc), tau); f.push(s.fixedF1); a.push(personaEval(sc, resolveMargin, { tau }).accuracy); if (tau === 3.5) s0 = s; }
    console.log(`${regime} ${tier}`.padEnd(34), '      ', f.map((x) => p1(x, 6)).join(''), ' |                ', a.map((x) => p1(x, 6)).join(''), `| ${s0.tau.toFixed(2)} ${s0.cvTauMean.toFixed(2)}`);
    (tot[regime] ??= { f: [], a: [] }); tot[regime].f.push(f); tot[regime].a.push(a);
  }
}
const avg = (rows) => taus.map((_, j) => mean(rows.map((r) => r[j])));
for (const [regime, t] of Object.entries(tot)) console.log(`MEAN ${regime}`.padEnd(34), '      ', avg(t.f).map((x) => p1(x, 6)).join(''), ' |                ', avg(t.a).map((x) => p1(x, 6)).join(''));
const allF = Object.values(tot).flatMap((t) => t.f), allA = Object.values(tot).flatMap((t) => t.a);
console.log('MEAN over regimes and tiers'.padEnd(34), '      ', avg(allF).map((x) => p1(x, 6)).join(''), ' |                ', avg(allA).map((x) => p1(x, 6)).join(''));
