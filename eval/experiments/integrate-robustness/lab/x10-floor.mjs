// Crowd floor as a quantile of the reference titles' crowd: known / unknown / deep / random-KB-subset regimes.
import { makeScorerWith, matchedEntries, nearEntries } from './engine.mjs';
import { build, data, KB, tasksOf, summarize, personas, p1, f1At } from './kit.mjs';
import { rng } from './null.mjs';

const off = { channel: false, transcript: false };
const randomDrop = (share, seed) => (ps, kb) => { const r = rng(seed); const m = matchedEntries([], kb); kb.forEach((_, i) => { if (r() < share) m.kb.add(i); }); return m; };
const REG = [['known', null], ['unknown', (ps, kb) => matchedEntries(ps, kb)], ['deep .7', (ps, kb) => nearEntries(ps, kb, 0.7)], ['deep .5', (ps, kb) => nearEntries(ps, kb, 0.5)], ['rand −25%', randomDrop(0.25, 3)], ['rand −50%', randomDrop(0.5, 5)]];
const VAR = [['no floor', {}], ['Q .10', { crowdFloorQ: 0.1 }], ['Q .25', { crowdFloorQ: 0.25 }], ['Q .35', { crowdFloorQ: 0.35 }], ['Q .50', { crowdFloorQ: 0.5 }], ['Q .65', { crowdFloorQ: 0.65 }], ['Q .50 K20', { crowdFloorQ: 0.5, Kv: 20 }], ['Q .35 K20', { crowdFloorQ: 0.35, Kv: 20 }], ['no crowd', { Wv: 0 }]];
const TAUS = Array.from({ length: 121 }, (_, i) => 1.5 + i * 0.05);
for (const [name, cfg] of VAR) {
  const out = [];
  let tauShip = null;
  for (const [rn, remove] of REG) {
    const c = await build(makeScorerWith({ ...off, ...cfg, remove }), 'card'), w = await build(makeScorerWith({ ...off, ...cfg, remove }), 'watch');
    const tc = tasksOf(c), tw = tasksOf(w);
    if (tauShip === null) { let best = -1; for (const t of TAUS) { const m = (f1At(tc, t) + f1At(tw, t)) / 2; if (m > best) { best = m; tauShip = t; } } }
    const sc = summarize(tc), sw = summarize(tw);
    const Pc = personas(c, { tau: tauShip, margin: 0 }), Pw = personas(w, { tau: tauShip, margin: 0 });
    out.push(`${rn}${rn === 'known' ? ` floor ${c.crowdFloor.toFixed(3)}` : ''}: c ${p1(f1At(tc, tauShip))}(${p1(sc.macroF1)}@${sc.tau.toFixed(2)},cv ${p1(sc.splitF1)}) ${p1(Pc.acc)} w ${p1(f1At(tw, tauShip))}(${p1(sw.macroF1)}@${sw.tau.toFixed(2)},cv ${p1(sw.splitF1)}) ${p1(Pw.acc)}`);
  }
  console.log(`${name.padEnd(12)} tau ${tauShip.toFixed(2)}\n   ${out.join('\n   ')}`);
}
