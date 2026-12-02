// Follow-ups: (a) attack on the simplified variants, (b) can the tier drift be removed simply, (c) reduced embedding budget,
// (d) missing-field test, (e) per-phrasing check of the simplified variants.
import { data, EV, REPORTED, TITLE, evidence, fuse, baselineScore, tasksFor, summarize, f1At, p1, avg } from './vlib.mjs';

const N = REPORTED.nulls, S = REPORTED.sources;
const EX = ['comments', 'channel', 'transcript'];
const pick = (o, fs) => Object.fromEntries(fs.map((f) => [f, o[f]]));
const mergeTH = (ev) => { const e = { ...ev }; const th = [...(e.tags ?? []), ...(e.hashtags ?? [])]; delete e.tags; delete e.hashtags; if (th.length) e.tags = [Math.max(...th)]; return e; };
const R = {
  recommended: (ev) => fuse(ev, REPORTED).score,
  'S4 merged tags+hashtags': (ev) => fuse(mergeTH(ev), REPORTED).score,
  'S6 baseline + extra votes': (ev) => fuse({ ...ev, title: [Math.max(ev.title[0], ...(ev.comp ?? []))] }, { sources: pick(S, EX), nulls: pick(N, EX), K: 3 }).score,
};

console.log('=== (a) replacement attack, all donors, own threshold ===');
const SETS = { desc: ['desc'], tags: ['tags'], hashtags: ['hashtags'], comments: ['comments'], channel: ['channel'], transcript: ['transcript'], 'tags+hashtags': ['tags', 'hashtags'], 'tags+desc': ['tags', 'desc'], 'comments+transcript': ['comments', 'transcript'] };
for (const tier of ['watch', 'watch+all']) for (const [name, r] of Object.entries(R)) {
  if (name.startsWith('S6')) continue; // S6's composite needs re-embedding; its watch-page behaviour is the baseline's (attack.mjs)
  const names = Object.keys(SETS).filter((k) => tier === 'watch+all' || !/comments|channel|transcript/.test(k));
  const tau = summarize(tasksFor((v, p) => r(evidence(v, p, tier)))).tau;
  const fl = {}, tr = {};
  for (const topic of data.topics) { const pos = data.videos.filter((v) => v.labels?.[topic.key] === 'yes'); for (const phrase of topic.phrasings) { const de = pos.map((d) => evidence(d, phrase, tier)); for (const v of data.videos) { if ((v.labels?.[topic.key] ?? 'no') !== 'no') continue; const ev = evidence(v, phrase, tier); if (r(ev) >= tau) continue; for (const n of names) for (const d of de) { if (!SETS[n].every((f) => d[f]?.length)) continue; tr[n] = (tr[n] ?? 0) + 1; const sw = { ...ev }; for (const f of SETS[n]) sw[f] = d[f]; if (r(sw) >= tau) fl[n] = (fl[n] ?? 0) + 1; } } } }
  console.log(`${tier.padEnd(10)} ${name.padEnd(26)} τ ${tau.toFixed(2)} | ${names.map((n) => `${n} ${p1((fl[n] ?? 0) / tr[n])}`).join('  ')}`);
}
// S6 at watch+all: only the extras can be attacked through votes
{
  const r = R['S6 baseline + extra votes'], tier = 'watch+all';
  const tau = summarize(tasksFor((v, p) => r(evidence(v, p, tier)))).tau; const fl = {}, tr = {};
  for (const topic of data.topics) { const pos = data.videos.filter((v) => v.labels?.[topic.key] === 'yes'); for (const phrase of topic.phrasings) { const de = pos.map((d) => evidence(d, phrase, tier)); for (const v of data.videos) { if ((v.labels?.[topic.key] ?? 'no') !== 'no') continue; const ev = evidence(v, phrase, tier); if (r(ev) >= tau) continue; for (const n of EX) for (const d of de) { if (!d[n]?.length) continue; tr[n] = (tr[n] ?? 0) + 1; if (r({ ...ev, [n]: d[n] }) >= tau) fl[n] = (fl[n] ?? 0) + 1; } } } }
  console.log(`watch+all  S6 baseline + extra votes  τ ${tau.toFixed(2)} | ${EX.map((n) => `${n} ${p1((fl[n] ?? 0) / tr[n])}`).join('  ')}  (tags / description: as the baseline composite)`);
}

console.log('\n=== (b) tier drift: own threshold per tier and F1 at the card-fitted threshold 2.67 ===');
const TIERS = ['card', 'watch', 'watch+comments', 'watch+channel', 'watch+transcript', 'watch+all'];
const margin = (m, K = 3) => (ev) => { const f = fuse(ev, { ...REPORTED, K: 99 }); const gaps = f.all.map((v) => Math.max(0, v.s - f.title - m)).sort((a, b) => b - a).slice(0, K); return f.title + gaps.reduce((a, b) => a + b, 0) / K; };
const DR = { recommended: R.recommended, 'dead zone 0.5': margin(0.5), 'dead zone 1.0': margin(1), 'dead zone 1.5': margin(1.5), 'K=4': (ev) => fuse(ev, { ...REPORTED, K: 4 }).score, 'S4 merged tags+hashtags': R['S4 merged tags+hashtags'], 'S6 baseline + extra votes': R['S6 baseline + extra votes'], baseline: (ev) => Math.max(ev.title[0], ...(ev.comp ?? [])) };
for (const [name, r] of Object.entries(DR)) {
  const rows = TIERS.map((tier) => { const t = tasksFor((v, p) => r(evidence(v, p, tier))); const s = summarize(t); return `${tier.replace('watch+', 'w+')}: ${p1(s.mAP)} τ${s.tau.toFixed(2)} ${p1(s.macroF1)}→${p1(f1At(t, 2.67))}`; });
  console.log(`${name.padEnd(26)} ${rows.join(' | ')}`);
}

console.log('\n=== (c) embedding budget for the extras ===');
const B = {
  'recommended: 20 comments + 14 uploads + 5 transcript chunks (39)': REPORTED,
  '8 comments + 7 uploads + 3 transcript chunks (18), stale constants': { ...REPORTED, sources: { ...S, comments: 'top3@8', channel: 'top3@7', transcript: 'top2@3' } },
  '5 comments + 5 uploads + 2 transcript chunks (12), stale constants': { ...REPORTED, sources: { ...S, comments: 'top3@5', channel: 'top3@5', transcript: 'top2@2' } },
};
for (const [name, cfg] of Object.entries(B)) { const t = tasksFor((v, p) => fuse(evidence(v, p, 'watch+all'), cfg).score); const s = summarize(t); console.log(`${name.padEnd(68)} mAP ${p1(s.mAP)} macroF1 ${p1(s.macroF1)} cvAll ${p1(s.cvAll)} τ ${s.tau.toFixed(2)}`); }
let pieces = { title: 0, desc: 0, tags: 0, chapters: 0, hashtags: 0, comments: 0, channel: 0, transcript: 0 }, have = { ...pieces };
for (const v of data.videos) { const p = EV.videos[v.videoId]; for (const f of Object.keys(pieces)) { pieces[f] += p[f]?.length ?? 0; have[f] += p[f]?.length ? 1 : 0; } }
console.log('mean pieces per video:', Object.entries(pieces).map(([f, n]) => `${f} ${(n / data.videos.length).toFixed(1)} (present ${(100 * have[f] / data.videos.length).toFixed(0)}%)`).join('  '));

console.log('\n=== (d) missing fields: every other video keeps only title + description; threshold unchanged ===');
for (const tier of ['watch', 'watch+all']) for (const [name, r] of Object.entries({ recommended: R.recommended, 'S4 merged': R['S4 merged tags+hashtags'] })) {
  const full = tasksFor((v, p) => r(evidence(v, p, tier))); const s = summarize(full);
  const strip = new Set(data.videos.filter((_, i) => i % 2 === 0).map((v) => v.videoId));
  const half = tasksFor((v, p) => { const ev = evidence(v, p, tier); return r(strip.has(v.videoId) ? { title: ev.title, ...(ev.desc ? { desc: ev.desc } : {}) } : ev); });
  console.log(`${tier.padEnd(10)} ${name.padEnd(12)} full F1 ${p1(s.macroF1)} → half-stripped at the same τ ${p1(f1At(half, s.tau))} (mAP ${p1(s.mAP)} → ${p1(summarize(half).mAP)})`);
}

console.log('\n=== (e) per phrasing: mAP / macroF1 / cvAll ===');
for (const tier of ['watch', 'watch+all']) for (const [name, r] of Object.entries({ baseline: DR.baseline, ...R })) {
  console.log(`${tier.padEnd(10)} ${name.padEnd(26)} ` + [0, 1, 2].map((i) => { const s = summarize(tasksFor((v, p) => r(evidence(v, p, tier)), { phrasings: [i] })); return `[${i}] ${p1(s.mAP)} ${p1(s.macroF1)} ${p1(s.cvAll)}`; }).join(' | '));
}
