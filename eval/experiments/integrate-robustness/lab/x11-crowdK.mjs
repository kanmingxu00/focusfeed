// Crowd neighbourhood size × floor, compact: F1 at the shipped tau (card/watch) per regime, and the worst regime.
import { makeScorerWith, matchedEntries, nearEntries } from './engine.mjs';
import { build, data, tasksOf, summarize, personas, p1, f1At } from './kit.mjs';
import { rng } from './null.mjs';

const off = { channel: false, transcript: false };
const randomDrop = (share, seed) => (ps, kb) => { const r = rng(seed); const m = matchedEntries([], kb); kb.forEach((_, i) => { if (r() < share) m.kb.add(i); }); return m; };
const parity = (k) => data.topics.filter((_, i) => i % 2 === k).flatMap((t) => t.phrasings);
const REG = [['known', null], ['unknown', (ps, kb) => matchedEntries(ps, kb)], ['mixE', (ps, kb) => matchedEntries(parity(0), kb)], ['mixO', (ps, kb) => matchedEntries(parity(1), kb)], ['deep.7', (ps, kb) => nearEntries(ps, kb, 0.7)], ['deep.6', (ps, kb) => nearEntries(ps, kb, 0.6)], ['deep.5', (ps, kb) => nearEntries(ps, kb, 0.5)], ['rand50', randomDrop(0.5, 5)]];
const VAR = [];
for (const Kv of [10, 20, 40, 80, 160]) for (const q of [null, 0.25, 0.5]) VAR.push([`K${Kv} ${q === null ? 'no floor' : 'Q' + q}`, { Kv, crowdFloorQ: q }]);
VAR.push(['no crowd', { Wv: 0 }]);
const TAUS = Array.from({ length: 121 }, (_, i) => 1.5 + i * 0.05);
console.log(`${'variant'.padEnd(14)} tau  | ${REG.map(([n]) => n.padEnd(21)).join('| ')}| worst c/w/acc`);
for (const [name, cfg] of VAR) {
  const out = []; let tauShip = null; let wc = 1, ww = 1, wa = 1;
  for (const [rn, remove] of REG) {
    const c = await build(makeScorerWith({ ...off, ...cfg, remove }), 'card'), w = await build(makeScorerWith({ ...off, ...cfg, remove }), 'watch');
    const tc = tasksOf(c), tw = tasksOf(w);
    if (tauShip === null) { let best = -1; for (const t of TAUS) { const m = (f1At(tc, t) + f1At(tw, t)) / 2 + (f1At(tc, t - 0.05) + f1At(tw, t - 0.05) + f1At(tc, t + 0.05) + f1At(tw, t + 0.05)) / 4; if (m > best) { best = m; tauShip = t; } } }
    const fc = (f1At(tc, tauShip - 0.05) + f1At(tc, tauShip) + f1At(tc, tauShip + 0.05)) / 3, fw = (f1At(tw, tauShip - 0.05) + f1At(tw, tauShip) + f1At(tw, tauShip + 0.05)) / 3;
    const acc = (personas(c, { tau: tauShip, margin: 0 }).acc + personas(w, { tau: tauShip, margin: 0 }).acc) / 2;
    wc = Math.min(wc, fc); ww = Math.min(ww, fw); wa = Math.min(wa, acc);
    out.push(`${p1(fc)} ${p1(fw)} ${p1(acc)} `);
  }
  console.log(`${name.padEnd(14)} ${tauShip.toFixed(2)} | ${out.map((x) => x.padEnd(21)).join('| ')}| ${p1(wc)} ${p1(ww)} ${p1(wa)}`);
}
