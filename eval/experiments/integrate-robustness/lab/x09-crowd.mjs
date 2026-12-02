// Crowd term: how much it depends on knowledge-base coverage, and whether clipping makes it safer.
import { REFERENCE_CORPUS } from '../../../../src/engine/reference-corpus.ts';
import { E } from '../../../lib/embed.mjs';
import { makeScorerWith, matchedEntries, nearEntries } from './engine.mjs';
import { build, data, KB, tasksOf, summarize, personas, p1, f1At, meanOf } from './kit.mjs';
import { quantile, sortNum } from './null.mjs';

const off = { channel: false, transcript: false };
const REG = [['known', null], ['unknown', (ps, kb) => matchedEntries(ps, kb)], ['deep .7', (ps, kb) => nearEntries(ps, kb, 0.7)], ['deep .5', (ps, kb) => nearEntries(ps, kb, 0.5)]];
// crowd distributions
for (const [rn, remove] of REG) {
  const sc = await makeScorerWith({ ...off, remove })({ videos: data.videos, phrases: data.topics.flatMap((t) => t.phrasings), tier: 'watch', channels: data.channels, kb: KB });
  const card = [], watch = [];
  for (const v of data.videos) { const r = sc.records.get(v.videoId); card.push(sc.crowd(E(r.card))); for (const t of r.watch) watch.push(sc.crowd(E(t.text))); }
  const ref = REFERENCE_CORPUS.map((t) => sc.crowd(E(t)));
  const ex = KB.filter((_, i) => i % 5 === 0).map((e) => e.examples[0]);
  const q = (xs) => { const s = sortNum(xs); return [0.05, 0.25, 0.5, 0.75, 0.95].map((x) => quantile(s, x).toFixed(3)).join(' '); };
  console.log(`crowd p5/25/50/75/95 [${rn.padEnd(8)}] dev cards ${q(card)} | dev watch texts ${q(watch)} | reference titles ${q(ref)}`);
}
const VAR = [['Wv .5 K10 (candidate)', {}], ['Wv 0 (no crowd)', { Wv: 0 }], ['Wv .25', { Wv: 0.25 }], ['Wv .35', { Wv: 0.35 }], ['Wv .65', { Wv: 0.65 }], ['K 5', { Kv: 5 }], ['K 20', { Kv: 20 }], ['K 40', { Kv: 40 }], ['floor .40', { crowdFloor: 0.40 }], ['floor .45', { crowdFloor: 0.45 }], ['floor .50', { crowdFloor: 0.5 }], ['ceil .60', { crowdCeil: 0.6 }]];
const TAUS = Array.from({ length: 41 }, (_, i) => 1.5 + i * 0.05).concat(Array.from({ length: 40 }, (_, i) => 3.55 + i * 0.05));
for (const [name, cfg] of VAR) {
  const out = [];
  let tauShip = null;
  for (const [rn, remove] of REG) {
    const c = await build(makeScorerWith({ ...off, ...cfg, remove }), 'card'), w = await build(makeScorerWith({ ...off, ...cfg, remove }), 'watch');
    const tc = tasksOf(c), tw = tasksOf(w);
    if (tauShip === null) { let best = -1; for (const t of TAUS) { const m = (f1At(tc, t) + f1At(tw, t)) / 2; if (m > best) { best = m; tauShip = t; } } }
    const sc = summarize(tc), sw = summarize(tw);
    const Pc = personas(c, { tau: tauShip, margin: 0 }), Pw = personas(w, { tau: tauShip, margin: 0 });
    out.push(`${rn}: card ${p1(f1At(tc, tauShip))}(${p1(sc.macroF1)}@${sc.tau.toFixed(2)}) acc ${p1(Pc.acc)} watch ${p1(f1At(tw, tauShip))}(${p1(sw.macroF1)}@${sw.tau.toFixed(2)}) acc ${p1(Pw.acc)}`);
  }
  console.log(`${name.padEnd(22)} tau ${tauShip.toFixed(2)} | ${out.join(' | ')}`);
}
