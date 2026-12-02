// Band width vs request rate vs quality, at the fixed tau.
import { withPhrasings } from '../../../lib/personas.mjs';
import { data, mean, p1, personaEval, resolveMargin, scorerFor, summarize, tasksOf, phrases } from './kit.mjs';
const tau = Number(process.argv[2] ?? 3.5);
const FO = { maxTerms: 6 };
const S = { watchTexts: ['tagsElseDesc'], handicap: 0, trTied: true, tau };
const personas = withPhrasings(data.personas, data.topics);
const rate = (base, inBand) => {
  // share of video-by-persona decisions for which at least one listed topic is inside the band
  const per = personas.map((p) => mean(data.videos.map((v) => ([...p.allowPhrases, ...p.blockPhrases].some((ph) => inBand(base(v, ph))) ? 1 : 0))));
  const pairs = mean(data.videos.flatMap((v) => phrases.map((ph) => (inBand(base(v, ph)) ? 1 : 0))));
  return `${p1(mean(per))}% of decisions (max persona ${p1(Math.max(...per))}), ${p1(pairs)}% of pairs`;
};
console.log(`tau ${tau}\n-- channel band [tau - below, tau)`);
const card = await scorerFor('card', FO, { ...S });
for (const below of [0.5, 1, 1.5, 2, 2.5, 3, 99]) {
  const sc = await scorerFor('card+channel', FO, { ...S, chBelow: below });
  const s = summarize(tasksOf(sc), tau), p = personaEval(sc, resolveMargin, { tau });
  console.log(`below ${String(below).padEnd(4)} F1 ${p1(s.fixedF1)} acc ${p1(p.accuracy)} shown ${p1(p.wronglyShown)} hidden ${p1(p.wronglyHidden)} | ${rate(card, (b) => b >= tau - below && b < tau)}`);
}
console.log('-- channel band two-sided [tau - 1.5, tau + above)');
for (const above of [0.5, 1, 99]) {
  const sc = await scorerFor('card+channel', FO, { ...S, chBelow: 1.5, chAbove: above });
  const s = summarize(tasksOf(sc), tau), p = personaEval(sc, resolveMargin, { tau });
  console.log(`above ${String(above).padEnd(4)} F1 ${p1(s.fixedF1)} acc ${p1(p.accuracy)} shown ${p1(p.wronglyShown)} hidden ${p1(p.wronglyHidden)} | ${rate(card, (b) => b >= tau - 1.5 && b < tau + above)}`);
}
console.log('-- transcript band |w - tau| < band   (tied: s = (w + t)/2)');
const watch = await scorerFor('watch', FO, { ...S });
for (const band of [0.25, 0.5, 0.75, 1, 1.5, 99]) {
  const sc = await scorerFor('watch+transcript', FO, { ...S, trBand: band });
  const s = summarize(tasksOf(sc), tau), p = personaEval(sc, resolveMargin, { tau });
  console.log(`band ${String(band).padEnd(5)} F1 ${p1(s.fixedF1)} acc ${p1(p.accuracy)} shown ${p1(p.wronglyShown)} hidden ${p1(p.wronglyHidden)} | ${rate(watch, (w) => Math.abs(w - tau) < band)}`);
}
console.log('-- transcript, asymmetric: only above / only below (band 0.5)');
{
  const { fx } = await import('./kit.mjs');
  const f = await fx('watch+transcript', FO);
  for (const [name, test] of [['above only [tau, tau+.5)', (w) => w >= tau && w < tau + 0.5], ['below only [tau-.5, tau)', (w) => w < tau && w >= tau - 0.5], ['above 1 [tau, tau+1)', (w) => w >= tau && w < tau + 1]]) {
    const sc = (v, ph) => { const x = f.feat(v, ph); const w = Math.max(x.card, x.tagsElseDesc ?? -Infinity); return test(w) && x.tr !== null ? (w + x.tr) / 2 : w; };
    const s = summarize(tasksOf(sc), tau), p = personaEval(sc, resolveMargin, { tau });
    console.log(`${name.padEnd(26)} F1 ${p1(s.fixedF1)} acc ${p1(p.accuracy)} shown ${p1(p.wronglyShown)} hidden ${p1(p.wronglyHidden)} | ${rate(watch, test)}`);
  }
}
