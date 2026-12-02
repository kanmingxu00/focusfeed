// With the crowd centred on the reference titles: is the floor (clipping) still needed, and K 40 rather than K 10?
// Each variant ships its own threshold (best card+watch F1 with the full knowledge base) and keeps it in every regime.
import { makeScorerWith, PARAMS, resolve } from '../final.mjs';
import { data, KB, phrases, tasksOf, f1At, personas, p1 } from './kit.mjs';
import { rng } from './null.mjs';

const VAR = [['K40 floor (final)', {}], ['K40 centred, no clip', { CROWD_FLOOR_Q: null }], ['K10 floor', { CROWD_K: 10 }], ['K10 centred, no clip', { CROWD_K: 10, CROWD_FLOOR_Q: null }], ['K20 floor', { CROWD_K: 20 }], ['no crowd', { W_CROWD: 0 }]];
const REG = [['known', null], ['matched', 'matched'], ['cos≥.7', 0.7], ['cos≥.6', 0.6], ['cos≥.5', 0.5]];
const build = async (cfg, tier) => { const raw = await makeScorerWith({ useChannel: false, useTranscript: false, ...cfg })({ videos: data.videos, phrases, tier, channels: data.channels, kb: KB }); const m = new Map(); return (v, p) => { const k = v.videoId + '\u0000' + p; if (!m.has(k)) m.set(k, raw(v, p)); return m.get(k); }; };
console.log(`${'variant'.padEnd(22)} tau   | ${REG.map(([n]) => n.padEnd(24)).join('| ')}| worst`);
for (const [name, cfg] of VAR) {
  let tau = null; const cells = []; let wc = 1, ww = 1, wa = 1;
  for (const [rn, unknown] of REG) {
    const c = await build({ ...cfg, unknown }, 'card'), w = await build({ ...cfg, unknown }, 'watch');
    const tc = tasksOf(c), tw = tasksOf(w);
    if (tau === null) { let best = -1; for (let t = 1.5; t <= 4; t += 0.05) { const f = f1At(tc, t) + f1At(tw, t) + (f1At(tc, t - 0.05) + f1At(tw, t - 0.05) + f1At(tc, t + 0.05) + f1At(tw, t + 0.05)) / 2; if (f > best) { best = f; tau = t; } } }
    const sm = (ts) => (f1At(ts, tau - 0.05) + f1At(ts, tau) + f1At(ts, tau + 0.05)) / 3;
    const acc = (personas(c, { tau, margin: 0 }, { resolver: resolve }).acc + personas(w, { tau, margin: 0 }, { resolver: resolve }).acc) / 2;
    wc = Math.min(wc, sm(tc)); ww = Math.min(ww, sm(tw)); wa = Math.min(wa, acc);
    cells.push(`${p1(sm(tc))} ${p1(sm(tw))} ${p1(acc)}`.padEnd(24));
  }
  console.log(`${name.padEnd(22)} ${tau.toFixed(2)}  | ${cells.join('| ')}| ${p1(wc)} ${p1(ww)} ${p1(wa)}`);
}
