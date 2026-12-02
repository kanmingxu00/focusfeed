// Would a cached channel profile help on the watch page? (real profile and another channel's profile)
import { makeScorerWith, PARAMS, resolve } from '../final.mjs';
import { data, KB, phrases, tasksOf, f1At, personas, p1, meanOf } from './kit.mjs';
import { rng } from './null.mjs';
const run = async (cfg, tier, channels) => { const raw = await makeScorerWith(cfg)({ videos: data.videos, phrases, tier, channels, kb: KB }); const m = new Map(); const score = (v, p) => { const k = v.videoId + '\u0000' + p; if (!m.has(k)) m.set(k, raw(v, p)); return m.get(k); }; const P = personas(score, PARAMS, { resolver: resolve }); const ts = tasksOf(score); return { f1: f1At(ts, PARAMS.tau), ph2: f1At(ts.filter((t) => t.phrasing === 2), PARAMS.tau), acc: P.acc, shown: P.shown, hidden: P.hidden, worst: Math.min(P.A.acc, P.B.acc, ...P.ph.map((x) => x.acc)) }; };
const fmt = (r) => `F1@tau ${p1(r.f1)} ph2 ${p1(r.ph2)} acc ${p1(r.acc)} shown ${p1(r.shown)} hidden ${p1(r.hidden)} worst slice ${p1(r.worst)}`;
const ids = Object.keys(data.channels);
const shuffled = (seed) => { const r = rng(seed); const perm = [...ids]; for (let i = perm.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; } return Object.fromEntries(ids.map((id, i) => [id, data.channels[perm[i]]])); };
const avg = (rs) => Object.fromEntries(Object.keys(rs[0]).map((k) => [k, meanOf(rs.map((r) => r[k]))]));
for (const [name, base] of [['watch page', { useTranscript: false }], ['watch page + transcript', {}]]) {
  console.log(`${name}: without channel                  ${fmt(await run(base, 'watch+all', data.channels))}`);
  console.log(`${name}: with the card's channel lift     ${fmt(await run({ ...base, channelOnWatch: true }, 'watch+all', data.channels))}`);
  const pl = []; for (let s = 1; s <= 5; s++) pl.push(await run({ ...base, channelOnWatch: true }, 'watch+all', shuffled(s)));
  console.log(`${name}: with another channel's uploads   ${fmt(avg(pl))}`);
}
