// Transcript second opinion on watch-page close calls, re-derived on the final scale. Fixed tau; band inside the scorer.
import { makeScorerWith } from './engine.mjs';
import { build, data, tasksOf, summarize, personas, p1, f1At, row, HEADER } from './kit.mjs';
import { nullCtx, nullPhrases, quantile, sortNum } from './null.mjs';
import { withPhrasings } from '../../../lib/personas.mjs';

const TAU = Number(process.argv[2] ?? 3.4);
const params = { tau: TAU, margin: 0 };
const base = { channel: false, tau: TAU };

// label-free neutral point: the transcript score with the same null rank as tau on the page scale
{
  const NP = nullPhrases(300, 7);
  const sc = await makeScorerWith({ ...base, trBand: 0 })(nullCtx('watch+transcript', NP));
  const page = [], tr = [];
  for (const v of data.videos) { const rec = sc.records.get(v.videoId); if (!rec.centroid) continue; for (const p of NP) { page.push(sc.explain(v, p).page); tr.push(sc.scoreVec(rec.centroid, sc.models.get(p)).score); } }
  const sp = sortNum(page), st = sortNum(tr);
  for (const tau of [3.7, 3.85, 4.0]) { let i = 0; while (i < sp.length && sp[i] < tau) i++; console.log(`null: page ≥ ${tau} for ${(100 * (1 - i / sp.length)).toFixed(2)}% of pairs; transcript score at the same rank: ${quantile(st, i / sp.length).toFixed(2)}  (transcript − page at p50/p90/p99: ${[0.5, 0.9, 0.99].map((q) => (quantile(st, q) - quantile(sp, q)).toFixed(2)).join(' / ')})`); }
}

console.log(HEADER);
const watch = await build(makeScorerWith({ ...base, transcript: false }), 'watch');
console.log(row('watch (no transcript)', watch, params).text);
const V = [];
for (const d of [-0.8, -0.5, -0.35, -0.2, -0.05, 0.1]) V.push([`neutral tau${d >= 0 ? '+' : ''}${d} beta .5 band .5`, { trNeutral: TAU + d }]);
for (const trBeta of [0.25, 0.35, 0.65, 1]) V.push([`beta ${trBeta}`, { trBeta }]);
for (const trBand of [0.25, 0.35, 0.65, 1, 1e9]) V.push([`band ${trBand}`, { trBand }]);
for (const trSide of ['above', 'below']) V.push([`side ${trSide}`, { trSide }]);
V.push(['3 chunks (1800)', { trChars: 1800 }]);
V.push(['1 chunk (600)', { trChars: 600 }]);
V.push(['no min-distinct', { trMinDistinct: 0 }]);
const PV = withPhrasings(data.personas, data.topics);
for (const [name, cfg] of V) {
  const sc = await build(makeScorerWith({ ...base, ...cfg }), 'watch+transcript');
  let need = 0, tot = 0, pairs = 0, pairTot = 0, up = 0, down = 0;
  for (const v of data.videos) {
    for (const p of PV) { tot++; if ([...p.allowPhrases, ...p.blockPhrases].some((ph) => sc.explain(v, ph).transcriptBand)) need++; }
    for (const t of data.topics) for (const ph of t.phrasings) { pairTot++; const e = sc.explain(v, ph); if (e.transcriptBand) pairs++; if (e.page < TAU && e.score >= TAU) up++; if (e.page >= TAU && e.score < TAU) down++; }
  }
  console.log(row(name, sc, params).text + ` | req ${p1(need / tot)} dec ${p1(pairs / pairTot)} pairs, flips +${up}/-${down}`);
}
