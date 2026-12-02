// Channel lift on feed cards, re-derived on the final scale. Fixed tau; band inside the scorer.
import { makeScorerWith } from './engine.mjs';
import { build, data, tasksOf, summarize, personas, p1, f1At, row, HEADER } from './kit.mjs';
import { withPhrasings } from '../../../lib/personas.mjs';

const TAU = Number(process.argv[2] ?? 3.4);
const params = { tau: TAU, margin: 0 };
const base = { transcript: false, tau: TAU };
console.log(HEADER);
const card = await build(makeScorerWith({ ...base, channel: false }), 'card');
console.log(row('card (no channel)', card, params).text);
const V = [];
for (const chBias of [0, 0.2, 0.4, 0.6]) V.push([`lift w.5 top3 bias ${chBias} band ∞`, { chBias, chBelow: 1e9 }]);
for (const chBelow of [0.5, 0.7, 1, 1.3, 1.5, 2]) V.push([`bias .4 band below ${chBelow}`, { chBelow }]);
for (const chWeight of [0.35, 0.65, 1]) V.push([`band 1 weight ${chWeight}`, { chWeight }]);
for (const chTopK of [1, 2, 5]) V.push([`band 1 topK ${chTopK}`, { chTopK }]);
V.push(['band 1 + above 0.5', { chAbove: 0.5 }]);
V.push(['band 1 no dedupe', { chDedupe: false }]);
V.push(['band 1, 8 uploads', { chUploads: 8 }]);
const PV = withPhrasings(data.personas, data.topics);
for (const [name, cfg] of V) {
  const sc = await build(makeScorerWith({ ...base, ...cfg }), 'card+channel');
  // request rate: share of (video, persona variant) decisions with any listed topic inside the band; and of (video, topic) pairs
  let need = 0, tot = 0, pairs = 0, pairTot = 0, flipsUp = 0;
  for (const v of data.videos) {
    for (const p of PV) { tot++; if ([...p.allowPhrases, ...p.blockPhrases].some((ph) => sc.explain(v, ph).channelBand)) need++; }
    for (const t of data.topics) for (const ph of t.phrasings) { pairTot++; const e = sc.explain(v, ph); if (e.channelBand) pairs++; if (e.page < TAU && e.score >= TAU) flipsUp++; }
  }
  console.log(row(name, sc, params).text + ` | req ${p1(need / tot)} of decisions, ${p1(pairs / pairTot)} of pairs, flips ${flipsUp}`);
}
