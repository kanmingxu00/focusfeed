// Transcript: w + beta (t + d - w) inside the band. Does a small label-free offset d make the tier less sensitive to tau?
import { data, fx, mean, p1, personaEval, resolveMargin, summarize, tasksOf } from './kit.mjs';
const FO = { maxTerms: 6, kbCtx: false, hashtags: false, maxTags: 999, trChars: 600, trMinDistinct: 0 };
const half = (k) => data.topics.filter((_, i) => i % 2 === k).flatMap((t) => t.phrasings);
const taus = [3.4, 3.5, 3.6, 3.7, 3.8];
console.log('F1@tau (persona acc@tau) at tau', taus.join(', '));
const REG = [['known', false], ['half A unknown', half(0)], ['half B unknown', half(1)], ['all unknown', true]];
const RULES = [['no transcript', null], ...[0, 0.15, 0.3, 0.45].flatMap((d) => [1 / 3, 0.5].map((beta) => [`beta ${beta.toFixed(2)} d ${d}`, { beta, d }])), ['beta 0.25 d 0', { beta: 0.25, d: 0 }], ['beta 0.25 d 0.15', { beta: 0.25, d: 0.15 }]];
const total = new Map();
for (const [regime, unknown] of REG) {
  const f = await fx('watch+transcript', { ...FO, ...(unknown ? { unknown } : {}) });
  for (const [name, r] of RULES) {
    const cells = taus.map((tau) => {
      const memo = new Map();
      const m = (v, ph) => { const k = v.videoId + '|' + ph; if (!memo.has(k)) { const x = f.feat(v, ph); const w = Math.max(x.card, x.tagsElseDesc ?? -Infinity); memo.set(k, r && x.tr !== null && Math.abs(w - tau) < 0.5 ? w + r.beta * (x.tr + r.d - w) : w); } return memo.get(k); };
      return { f: summarize(tasksOf(m), tau).fixedF1, a: personaEval(m, resolveMargin, { tau }).accuracy };
    });
    console.log(`${regime.padEnd(15)} ${name.padEnd(18)} ${cells.map((c) => `${p1(c.f)} (${p1(c.a)})`).join('  ')}`);
    if (!total.has(name)) total.set(name, []);
    total.get(name).push(cells);
  }
}
console.log('\nMEAN over the four regimes');
for (const [name, rows] of total) console.log(`${''.padEnd(15)} ${name.padEnd(18)} ${taus.map((_, j) => `${p1(mean(rows.map((r) => r[j].f)))} (${p1(mean(rows.map((r) => r[j].a)))})`).join('  ')}`);
