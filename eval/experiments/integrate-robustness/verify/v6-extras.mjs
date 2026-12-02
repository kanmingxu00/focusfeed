/** Verifier: per-topic calibration offsets, the cooking regression, feed/watch consistency. */
import { PARAMS, PHRASES, TIERS4, bestTau, build, data, f1At, p1, summary, tasksOf } from './vkit.mjs';
const tau = PARAMS.tau;
console.log('=== per-topic best threshold under the final pipeline (how far each topic sits from the shared 2.75) ===');
for (const tier of ['card', 'watch']) {
  const t = tasksOf(await build({}, tier));
  console.log(tier + ': ' + data.topics.map((tp) => { const ts = t.filter((x) => x.topic === tp.key); const b = bestTau(ts, 0.5, 5, 0.05); return `${tp.key} ${b.tau.toFixed(2)} (F1 ${p1(b.f1)} vs ${p1(f1At(ts, tau))} @2.75)`; }).join('; '));
}
console.log('\n=== cooking: which component costs it (F1 at 2.75 over its 3 phrasings; card | watch) ===');
for (const [name, cfg] of [['final', {}], ['term offset off', { TERM_LOG: 0 }], ['crowd off (floor at max)', { CROWD_FLOOR_Q: 1 }], ['crowd unclipped', { CROWD_FLOOR_Q: null }], ['ceiling off', { W_CEILING: 0 }], ['no terms', { useLexicon: false, useKb: false }]]) {
  const cells = [];
  for (const tier of ['card', 'watch']) { const t = tasksOf(await build(cfg, tier)); const c = t.filter((x) => x.topic === 'cooking'), m = t.filter((x) => x.topic === 'mukbang'); cells.push(`cooking ${p1(f1At(c, tau))} mukbang ${p1(f1At(m, tau))} all ${p1(f1At(t, tau))}`); }
  console.log(`${name.padEnd(26)} ${cells.join(' | ')}`);
}
console.log('\n=== feed versus watch page consistency ===');
{
  const cc = await build({}, 'card+channel'), w = await build({}, 'watch'), wt = await build({}, 'watch+transcript');
  const lab = (v, p) => { const t = data.topics.find((x) => x.phrasings.includes(p)); return v.labels?.[t.key] ?? 'no'; };
  const a = { yes: 0, borderline: 0, no: 0 }, b = { yes: 0, borderline: 0, no: 0 };
  let shownFeed = 0;
  for (const v of data.videos) for (const p of PHRASES) { if (cc(v, p) >= tau) shownFeed++; if (cc(v, p) >= tau && w(v, p) < tau) a[lab(v, p)]++; if (cc(v, p) >= tau && wt(v, p) < tau) b[lab(v, p)]++; }
  console.log(`pairs matched on the feed (card + close call): ${shownFeed}; of these not matched on the watch page: ${JSON.stringify(a)} (${Object.values(a).reduce((x, y) => x + y)}); not matched after the transcript: ${JSON.stringify(b)} (${Object.values(b).reduce((x, y) => x + y)})`);
  for (const [name, cfg, tier] of [['watch (shipped)', {}, 'watch+channel'], ['watch + cached channel lift', { channelOnWatch: true }, 'watch+channel'], ['watch+all (shipped)', {}, 'watch+all'], ['watch+all + cached channel lift', { channelOnWatch: true }, 'watch+all']]) {
    const sc = await build(cfg, tier), s = summary(sc);
    let inc = 0; for (const v of data.videos) for (const p of PHRASES) if (cc(v, p) >= tau && sc(v, p) < tau) inc++;
    console.log(`${name.padEnd(34)} F1@2.75 ${p1(s.f1)} worstPh ${p1(s.worstPh)} acc ${p1(s.acc)} shown ${p1(s.shown)} hidden ${p1(s.hidden)} | feed-matched pairs lost on the watch page: ${inc}`);
  }
}
