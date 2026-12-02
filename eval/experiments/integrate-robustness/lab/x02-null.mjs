// Label-free scale facts on the null cohort (dev videos × 300 random knowledge-base topics).
import { E } from '../../../lib/embed.mjs';
import { makeScorerWith } from './engine.mjs';
import { data } from './kit.mjs';
import { nullCtx, nullPhrases, quantile, sortNum } from './null.mjs';

const NP = nullPhrases(300, 7);
const QS = [0.5, 0.9, 0.95, 0.98, 0.99, 0.995, 0.998, 0.999];
const show = (name, xs) => { const s = sortNum(xs); console.log(`${name.padEnd(46)} n=${String(s.length).padStart(6)} ${QS.map((q) => `p${(q * 100).toFixed(1)} ${quantile(s, q).toFixed(2)}`).join('  ')}`); return s; };

const off = { channel: false, transcript: true, trBand: 0, handicap: 0 };
console.log('-- card score by topic representation (same 300 topics)');
const full = await makeScorerWith(off)(nullCtx('watch+all', NP));
const nameOnly = await makeScorerWith({ ...off, kb: false, lexicon: false })(nullCtx('card', NP));
const srcCount = {}; for (const p of NP) { const k = full.models.get(p).source.split(':')[0]; srcCount[k] = (srcCount[k] ?? 0) + 1; }
console.log('topic sources', srcCount, 'anchors per topic (mean)', (NP.reduce((a, p) => a + full.models.get(p).anchors.length, 0) / NP.length).toFixed(1));
const cardFull = [], cardName = [], perType = { category: [], tags: [], description: [] }, bestWatchOnly = [], trans = [], page = [], cardOfTr = [], prof = [];
for (const v of data.videos) {
  const rec = full.records.get(v.videoId);
  for (const p of NP) {
    const m = full.models.get(p);
    const c = full.scoreVec(E(rec.card), m).score;
    cardFull.push(c); cardName.push(nameOnly(v, p));
    let bw = -Infinity;
    for (const t of rec.watch) { const s = full.scoreVec(E(t.text), m).score; perType[t.via].push(s); bw = Math.max(bw, s); }
    if (rec.watch.length) bestWatchOnly.push(bw);
    page.push(Math.max(c, bw));
    if (rec.centroid) { trans.push(full.scoreVec(rec.centroid, m).score); cardOfTr.push(Math.max(c, bw)); }
  }
}
const sCard = show('card, lexicon+KB terms', cardFull);
show('card, name only', cardName);
console.log('-- watch-only texts (no handicap)');
for (const k of Object.keys(perType)) show(`  ${k} text`, perType[k]);
const sBW = show('  best watch-only text', bestWatchOnly);
show('  page = max(card, best watch-only)', page);
console.log('   drift of best watch-only text over card at the same quantile: ' + QS.map((q) => `p${(q * 100).toFixed(1)} ${(quantile(sBW, q) - quantile(sCard, q)).toFixed(2)}`).join('  '));
console.log('-- transcript centroid score vs page score on the same pairs');
const sT = show('  transcript centroid', trans);
const sP = show('  page score (videos with transcript)', cardOfTr);
console.log('   transcript − page at the same quantile: ' + QS.map((q) => `p${(q * 100).toFixed(1)} ${(quantile(sT, q) - quantile(sP, q)).toFixed(2)}`).join('  '));
for (const tau of [3.2, 3.4, 3.5, 3.6, 3.8]) {
  // rank of tau among page scores → the transcript score of the same rank
  let lo = 0; while (lo < sP.length && sP[lo] < tau) lo++;
  const q = lo / sP.length;
  console.log(`   page tau ${tau}: null share above ${(100 * (1 - q)).toFixed(2)}%  → transcript score of the same rank ${quantile(sT, q).toFixed(2)}  (card-tier share above tau: ${(100 * (1 - (() => { let i = 0; while (i < sCard.length && sCard[i] < tau) i++; return i / sCard.length; })())).toFixed(2)}%)`);
}
console.log('-- channel profile (mean of top-3 upload-title scores) vs card');
const chan = await makeScorerWith({ ...off, channel: true, chBelow: 1e9, chAbove: 1e9 })(nullCtx('card+channel', NP));
const upl = [];
for (const v of data.videos) for (const p of NP) { const e = chan.explain(v, p); if (e.profile !== undefined) { prof.push(e.profile); upl.push(...e.uploads.map((u) => u.score)); } }
const sC = show('  channel profile c', prof);
console.log('   profile − card at the same quantile: ' + QS.map((q) => `p${(q * 100).toFixed(1)} ${(quantile(sC, q) - quantile(sCard, q)).toFixed(2)}`).join('  '));
console.log(`   max profile ${sC[sC.length - 1].toFixed(2)}  p99.9 ${quantile(sC, 0.999).toFixed(2)} p99.99 ${quantile(sC, 0.9999).toFixed(2)}`);
