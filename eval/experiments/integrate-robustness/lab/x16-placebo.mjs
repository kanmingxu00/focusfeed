// Misleading optional evidence: every video is given ANOTHER channel's uploads / ANOTHER video's transcript.
// A robust rule should fall back to roughly the tier without the evidence, not below it.
import { makeScorerWith, PARAMS, resolve } from '../final.mjs';
import { data, KB, phrases, tasksOf, f1At, personas, p1, meanOf } from './kit.mjs';
import { rng } from './null.mjs';

const run = async (cfg, tier, videos, channels) => {
  const raw = await makeScorerWith(cfg)({ videos, phrases, tier, channels, kb: KB });
  const byId = new Map(videos.map((v) => [v.videoId, v]));
  const m = new Map();
  const score = (v, p) => { const k = v.videoId + '\u0000' + p; if (!m.has(k)) m.set(k, raw(byId.get(v.videoId), p)); return m.get(k); };
  const tasks = tasksOf(score);
  const P = personas(score, PARAMS, { resolver: resolve });
  return { f1: f1At(tasks, PARAMS.tau), acc: P.acc, shown: P.shown, hidden: P.hidden };
};
const fmt = (r) => `F1@tau ${p1(r.f1)} acc ${p1(r.acc)} shown ${p1(r.shown)} hidden ${p1(r.hidden)}`;
const avg = (rs) => ({ f1: meanOf(rs.map((r) => r.f1)), acc: meanOf(rs.map((r) => r.acc)), shown: meanOf(rs.map((r) => r.shown)), hidden: meanOf(rs.map((r) => r.hidden)) });

console.log('card (no channel evidence)                 ' + fmt(await run({}, 'card', data.videos, data.channels)));
const ids = Object.keys(data.channels);
for (const [name, cfg] of [['final (bias 0.5, band 1)', {}], ['bias 0, band 1', { CH_BIAS: 0 }], ['bias 0.5, no band', { CH_BAND: 1e9 }], ['bias 0, no band', { CH_BIAS: 0, CH_BAND: 1e9 }], ['final but top 1', { CH_TOP_K: 1 }]]) {
  const real = await run(cfg, 'card+channel', data.videos, data.channels);
  const pl = [];
  for (let seed = 1; seed <= 6; seed++) {
    const r = rng(seed); const perm = [...ids];
    for (let i = perm.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
    const shuffled = Object.fromEntries(ids.map((id, i) => [id, data.channels[perm[i]]]));
    pl.push(await run(cfg, 'card+channel', data.videos, shuffled));
  }
  console.log(`${name.padEnd(26)} real: ${fmt(real)} | another channel's uploads (6 shuffles): ${fmt(avg(pl))}`);
}
console.log('watch (no transcript)                      ' + fmt(await run({}, 'watch', data.videos, data.channels)));
for (const [name, cfg] of [['final', {}], ['beta 1', { TR_BETA: 1 }], ['no band', { TR_BAND: 1e9 }]]) {
  const real = await run(cfg, 'watch+transcript', data.videos, data.channels);
  const pl = [];
  for (let seed = 1; seed <= 6; seed++) {
    const r = rng(seed); const perm = data.videos.map((_, i) => i);
    for (let i = perm.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
    const vids = data.videos.map((v, i) => ({ ...v, transcript: data.videos[perm[i]].transcript }));
    pl.push(await run(cfg, 'watch+transcript', vids, data.channels));
  }
  console.log(`transcript ${name.padEnd(15)} real: ${fmt(real)} | another video's transcript (6 shuffles): ${fmt(avg(pl))}`);
}
