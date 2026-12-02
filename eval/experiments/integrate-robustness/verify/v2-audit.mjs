/**
 * Verifier: band logic, exact neutrality, missing fields, misleading evidence.
 *   node eval/experiments/integrate-robustness/verify/v2-audit.mjs
 */
import { PARAMS, PHRASES, TIERS4, build, data, fmt, p1, rng, summary } from './vkit.mjs';

const tau = PARAMS.tau;
const base = {};
for (const tier of [...TIERS4, 'watch+all', 'watch+comments', 'watch+channel']) base[tier] = await build({}, tier);
console.log('=== A. final pipeline, own metric code (compare with the report) ===');
const S0 = {};
for (const tier of TIERS4) { S0[tier] = summary(base[tier]); console.log(`${tier.padEnd(17)} ${fmt(S0[tier])}`); }
for (const tier of TIERS4) {
  const s = S0[tier];
  console.log(`${tier.padEnd(17)} ${s.ph.map((x, i) => `ph${i} F1 ${p1(x.f1)} acc ${p1(x.acc)} sh ${p1(x.shown)} hid ${p1(x.hidden)}`).join(' | ')} || ${s.hv.map((x, i) => `half ${'AB'[i]} acc ${p1(x.acc)} sh ${p1(x.shown)} hid ${p1(x.hidden)}`).join(' | ')}`);
}

console.log('\n=== B. band audit over all video × phrasing pairs ===');
{
  let n = 0, outChanged = 0, inBand = 0, inChanged = 0, lowered = 0, upFlip = 0;
  for (const v of data.videos) for (const p of PHRASES) {
    const c = base.card(v, p), cc = base['card+channel'](v, p); n++;
    const band = c >= tau - PARAMS.CH_BAND && c < tau;
    if (band) { inBand++; if (cc !== c) inChanged++; if (cc >= tau) upFlip++; } else if (cc !== c) outChanged++;
    if (cc < c) lowered++;
  }
  console.log(`channel: ${n} pairs, ${inBand} in the band [tau−1, tau) of the CARD score; changed inside ${inChanged}, changed OUTSIDE ${outChanged}; lowered ${lowered}; crossed tau ${upFlip}`);
  n = 0; outChanged = 0; inBand = 0; inChanged = 0; let up = 0, down = 0;
  for (const v of data.videos) for (const p of PHRASES) {
    const w = base.watch(v, p), wt = base['watch+transcript'](v, p); n++;
    const band = Math.abs(w - tau) < PARAMS.TR_BAND;
    if (band) { inBand++; if (wt !== w) inChanged++; if (w < tau && wt >= tau) up++; if (w >= tau && wt < tau) down++; } else if (wt !== w) outChanged++;
  }
  console.log(`transcript: ${n} pairs, ${inBand} in the band |page − tau| < 0.5 of the WATCH score; changed inside ${inChanged}, changed OUTSIDE ${outChanged}; promoted across tau ${up}, demoted ${down}`);
  let same = { all: 0, com: 0, chn: 0 };
  for (const v of data.videos) for (const p of PHRASES) { if (base['watch+all'](v, p) !== base['watch+transcript'](v, p)) same.all++; if (base['watch+comments'](v, p) !== base.watch(v, p)) same.com++; if (base['watch+channel'](v, p) !== base.watch(v, p)) same.chn++; }
  console.log(`pairs where watch+all ≠ watch+transcript: ${same.all}; watch+comments ≠ watch: ${same.com}; watch+channel ≠ watch: ${same.chn}`);
  let below = 0, feedShownWatchHidden = 0, feedShownTrHidden = 0, cardShownTrHidden = 0;
  for (const v of data.videos) for (const p of PHRASES) {
    if (base.watch(v, p) < base.card(v, p)) below++;
    if (base['card+channel'](v, p) >= tau && base.watch(v, p) < tau) feedShownWatchHidden++;
    if (base['card+channel'](v, p) >= tau && base['watch+transcript'](v, p) < tau) feedShownTrHidden++;
    if (base.card(v, p) >= tau && base['watch+transcript'](v, p) < tau) cardShownTrHidden++;
  }
  console.log(`consistency between feed and watch page: watch < card for ${below} pairs; matched on the feed after the channel lift but not on the watch page: ${feedShownWatchHidden} pairs (${feedShownTrHidden} once the transcript is used); matched on the plain card but not after the transcript: ${cardShownTrHidden}`);
  // label breakdown of the close-call flips
  const lab = (v, p) => { const t = data.topics.find((x) => x.phrasings.includes(p)); return v.labels?.[t.key] ?? 'no'; };
  const cnt = { chUp: { yes: 0, borderline: 0, no: 0 }, trUp: { yes: 0, borderline: 0, no: 0 }, trDown: { yes: 0, borderline: 0, no: 0 } };
  for (const v of data.videos) for (const p of PHRASES) {
    const c = base.card(v, p), cc = base['card+channel'](v, p), w = base.watch(v, p), wt = base['watch+transcript'](v, p);
    if (c < tau && cc >= tau) cnt.chUp[lab(v, p)]++;
    if (w < tau && wt >= tau) cnt.trUp[lab(v, p)]++;
    if (w >= tau && wt < tau) cnt.trDown[lab(v, p)]++;
  }
  console.log(`flips across tau by label (yes / borderline / no): channel lift up ${Object.values(cnt.chUp).join(' / ')}; transcript up ${Object.values(cnt.trUp).join(' / ')}; transcript down ${Object.values(cnt.trDown).join(' / ')}`);
}

console.log('\n=== C. exact neutrality when optional evidence is absent ===');
const strip = (f) => data.videos.map((v) => ({ ...v, ...f }));
{
  const bare = strip({ tags: [], hashtags: [], description: '', category: '', chapters: [], richMetadata: [], transcript: '' });
  const wBare = await build({}, 'watch+all', { videos: bare });
  const noFeed = await build({}, 'card+channel', { channels: {} });
  const noTr = await build({}, 'watch+transcript', { videos: strip({ transcript: '' }) });
  let a = 0, b = 0, c = 0;
  for (const v of data.videos) for (const p of PHRASES) { if (wBare(v, p) !== base.card(v, p)) a++; if (noFeed(v, p) !== base.card(v, p)) b++; if (noTr(v, p) !== base.watch(v, p)) c++; }
  console.log(`watch+all with every optional field empty ≠ card: ${a} pairs; card+channel with no feed ≠ card: ${b}; watch+transcript with no transcript ≠ watch: ${c}`);
  const withTr = data.videos.filter((v) => (v.transcript ?? '').trim()).length;
  const usable = [...base['watch+transcript'].raw.records.values()].filter((r) => r.centroid).length;
  const feeds = data.videos.filter((v) => (data.channels[v.channelId]?.recent ?? []).filter((r) => r.videoId !== v.videoId).length > 0).length;
  const f = (k) => data.videos.filter((v) => (Array.isArray(v[k]) ? v[k].length : (v[k] ?? '').trim?.().length)).length;
  console.log(`coverage in the corpus (of ${data.videos.length}): transcript ${withTr} (usable ${usable}), channel feed ${feeds}, tags ${f('tags')}, hashtags ${f('hashtags')}, description ${f('description')}, category ${f('category')}`);
}

console.log('\n=== D. missing fields (fixed constants; difference to the full pipeline) ===');
{
  const cases = [
    ['no tags, no hashtags', { tags: [], hashtags: [] }],
    ['no description', { description: '' }],
    ['no category', { category: '' }],
    ['no tags, hashtags, description', { tags: [], hashtags: [], description: '' }],
    ['title only on the watch page', { tags: [], hashtags: [], description: '', category: '' }],
  ];
  for (const [name, f] of cases) for (const tier of ['watch', 'watch+transcript']) {
    const s = summary(await build({}, tier, { videos: strip(f) }));
    console.log(`${name.padEnd(32)} ${tier.padEnd(17)} ${fmt(s)}   ΔF1 ${((s.f1 - S0[tier].f1) * 100).toFixed(1)} Δacc ${((s.acc - S0[tier].acc) * 100).toFixed(1)}`);
  }
  // half of the videos lose a field (mixed regime: one threshold must serve both kinds)
  const r = rng(11);
  const coin = data.videos.map(() => r() < 0.5);
  for (const [name, f] of [['half the videos: no tags/description', { tags: [], hashtags: [], description: '' }], ['half the videos: no transcript', { transcript: '' }]]) for (const tier of ['watch', 'watch+transcript']) {
    const s = summary(await build({}, tier, { videos: data.videos.map((v, i) => (coin[i] ? { ...v, ...f } : v)) }));
    console.log(`${name.padEnd(32)} ${tier.padEnd(17)} ${fmt(s)}   ΔF1 ${((s.f1 - S0[tier].f1) * 100).toFixed(1)} Δacc ${((s.acc - S0[tier].acc) * 100).toFixed(1)}`);
  }
  const half = Object.fromEntries(Object.entries(data.channels).filter(() => r() < 0.5));
  const s = summary(await build({}, 'card+channel', { channels: half }));
  console.log(`${'half the channels: no feed'.padEnd(32)} ${'card+channel'.padEnd(17)} ${fmt(s)}   ΔF1 ${((s.f1 - S0['card+channel'].f1) * 100).toFixed(1)} Δacc ${((s.acc - S0['card+channel'].acc) * 100).toFixed(1)}`);
}

console.log('\n=== E. misleading evidence (5 shuffles each; mean and worst) ===');
{
  const ids = Object.keys(data.channels);
  const res = { ch: [], chNoBand: [], tr: [], trNoBand: [] };
  for (const seed of [1, 2, 3, 4, 5]) {
    const r = rng(seed);
    const perm = ids.map((_, i) => i); for (let i = perm.length - 1; i > 0; i--) { const j = Math.floor(r() * i); [perm[i], perm[j]] = [perm[j], perm[i]]; } // Sattolo: no fixed point
    const wrong = Object.fromEntries(ids.map((id, i) => [id, data.channels[ids[perm[i]]]]));
    res.ch.push(summary(await build({}, 'card+channel', { channels: wrong })));
    res.chNoBand.push(summary(await build({ CH_BAND: 1e9 }, 'card+channel', { channels: wrong })));
    const has = data.videos.map((v, i) => i).filter((i) => (data.videos[i].transcript ?? '').trim());
    const pp = has.slice(); for (let i = pp.length - 1; i > 0; i--) { const j = Math.floor(r() * i); [pp[i], pp[j]] = [pp[j], pp[i]]; }
    const tr = new Map(has.map((i, k) => [i, data.videos[pp[k]].transcript]));
    const vids = data.videos.map((v, i) => (tr.has(i) ? { ...v, transcript: tr.get(i) } : v));
    res.tr.push(summary(await build({}, 'watch+transcript', { videos: vids })));
    res.trNoBand.push(summary(await build({ TR_BAND: 1e9 }, 'watch+transcript', { videos: vids })));
  }
  const line = (name, xs, ref) => console.log(`${name.padEnd(46)} F1@tau mean ${p1(xs.reduce((a, x) => a + x.f1, 0) / xs.length)} worst ${p1(Math.min(...xs.map((x) => x.f1)))} | acc mean ${p1(xs.reduce((a, x) => a + x.acc, 0) / xs.length)} worst ${p1(Math.min(...xs.map((x) => x.acc)))} | without the evidence: F1 ${p1(ref.f1)} acc ${p1(ref.acc)}`);
  line('another channel\'s uploads (band 1.0)', res.ch, S0.card);
  line('another channel\'s uploads (no band)', res.chNoBand, S0.card);
  line('another video\'s transcript (band 0.5)', res.tr, S0.watch);
  line('another video\'s transcript (no band)', res.trNoBand, S0.watch);
}
