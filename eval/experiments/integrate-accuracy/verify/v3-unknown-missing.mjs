// Unknown topics (own removal protocol, then stricter ones), missing fields, embedding jitter.
import { LEXICON } from '../../../../src/engine/lexicon.ts';
import { E, embedAll, dot } from '../../../lib/embed.mjs';
import { makeScorer, makeScorerWith, resolve, PARAMS } from '../final.mjs';
import { build, decide, C } from './vimpl.mjs';
import { ctx, tasksOf, f1At, cv, personas, memo, p1, data, kb, phrases } from './vkit.mjs';

const TIERS = ['card', 'card+channel', 'watch', 'watch+transcript'];
const row = (name, score, ref) => { const s = memo(score), tasks = tasksOf(s), c = cv(tasks), per = personas(s, decide, { tau: C.tau }); const f = f1At(tasks, C.tau);
  console.log(`${name.padEnd(46)} mAP ${p1(c.mAP)} cvAll ${p1(c.cvAll)} F1@3.5 ${p1(f)} best ${c.bestTau.toFixed(2)} | acc ${p1(per.acc)} shown ${p1(per.shown)} hidden ${p1(per.hidden)} errs ${String(per.errs).padStart(4)}${ref ? ` | dF1 ${p1(f - ref.f, 5)} dacc ${p1(per.acc - ref.per.acc, 5)} derrs ${String(per.errs - ref.per.errs).padStart(4)}` : ''}`);
  return { f, per, c, s }; };

const ref = {};
console.log('== reference (verifier implementation) =='); for (const tier of TIERS) ref[tier] = row(tier, await build(ctx(tier)));

// ---- unknown topics, own protocol ----
await embedAll([...phrases, ...LEXICON.flatMap((e) => e.names), ...kb.map((e) => e.name)]);
const norm = (s) => String(s).replace(/\s+/g, ' ').trim().toLowerCase().replace(/’/g, "'").replace(/&/g, 'and');
const fold = (s) => norm(s).split(' ').map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)).join(' ');
function removeFor(somePhrases) {
  let curKb = kb, curLex = [...LEXICON]; const gone = { kb: [], lex: [] };
  for (;;) {
    const lexHit = new Set(), kbHit = new Set();
    for (const p of somePhrases) {
      for (const e of curLex) if (e.names.some((n) => n.toLowerCase() === p.toLowerCase() || dot(E(p), E(n)) >= 0.85)) lexHit.add(e); // stricter than the lookup: every entry within 0.85, not only the nearest
      for (const e of curKb) if ([e.name, ...(e.aliases ?? [])].some((l) => norm(l) === norm(p) || fold(l) === fold(p))) kbHit.add(e);
    }
    if (!lexHit.size && !kbHit.size) break;
    gone.kb.push(...[...kbHit].map((e) => e.name)); gone.lex.push(...[...lexHit].map((e) => e.names[0]));
    curKb = curKb.filter((e) => !kbHit.has(e)); curLex = curLex.filter((e) => !lexHit.has(e));
  }
  return { kb: curKb, lexicon: curLex, gone };
}
const U = removeFor(phrases);
console.log(`\n== unknown topics, verifier protocol: removed ${U.gone.kb.length} KB entries [${U.gone.kb.join(', ')}] and ${U.gone.lex.length} lexicon entries [${U.gone.lex.join(', ')}] ==`);
const unk = {};
for (const tier of TIERS) unk[tier] = row(`${tier} [all unknown]`, await build(ctx(tier, { kb: U.kb }), {}, { lexicon: U.lexicon }), ref[tier]);
// threshold behaviour when unknown
for (const tier of ['card', 'watch']) { const t = tasksOf(unk[tier].s); console.log(`   ${tier}: F1 at 3.0/3.25/3.5/3.75 = ${[3.0, 3.25, 3.5, 3.75].map((x) => p1(f1At(t, x))).join(' / ')}; persona errs ${[3.0, 3.25, 3.5, 3.75].map((x) => personas(unk[tier].s, decide, { tau: x }).errs).join(' / ')}`); }

// stricter: also drop every KB entry whose NAME is close (cosine) to any dev phrasing or to a removed entry's name: the sibling entries the crowd term leans on
for (const cut of [0.7, 0.55]) {
  const anchors = [...phrases, ...U.gone.kb];
  const near = U.kb.filter((e) => anchors.some((a) => dot(E(e.name), E(a)) >= cut));
  const kb2 = U.kb.filter((e) => !near.includes(e));
  console.log(`\n== unknown + ${near.length} neighbouring KB entries removed (name cosine >= ${cut} to a dev phrasing or removed entry) e.g. ${near.slice(0, 14).map((e) => e.name).join(', ')} ==`);
  for (const tier of TIERS) row(`${tier} [unknown, neighbours >= ${cut} gone]`, await build(ctx(tier, { kb: kb2 }), {}, { lexicon: U.lexicon }), ref[tier]);
}

// mixed: half the topics unknown, half known (both ways), one threshold
console.log('\n== mixed: the topics of one persona half unknown, the other half known ==');
for (const half of ['A', 'B']) {
  const keys = new Set(data.personas.filter((p) => p.half === half).flatMap((p) => [...p.allow, ...p.block]));
  const ph = data.topics.filter((t) => keys.has(t.key)).flatMap((t) => t.phrasings);
  const M = removeFor(ph);
  for (const tier of TIERS) row(`${tier} [half ${half} topics unknown: -${M.gone.kb.length} kb, -${M.gone.lex.length} lex]`, await build(ctx(tier, { kb: M.kb }), {}, { lexicon: M.lexicon }), ref[tier]);
}

// ---- missing fields (run on final.mjs itself, by editing the video objects before they reach fieldsFor) ----
console.log('\n== missing fields (final.mjs, fixed constants) ==');
const fin = {}; for (const tier of TIERS) fin[tier] = await makeScorer(ctx(tier));
const withVideos = (f) => data.videos.map((v) => ({ ...v, ...f(v) }));
const cases = [
  ['no tags, no hashtags', 'watch', (v) => ({ tags: [], hashtags: [] })],
  ['no description', 'watch', (v) => ({ description: '' })],
  ['no category', 'watch', (v) => ({ category: '' })],
  ['no tags/hashtags/description', 'watch', (v) => ({ tags: [], hashtags: [], description: '' })],
  ['no tags/hashtags/description', 'watch+transcript', (v) => ({ tags: [], hashtags: [], description: '' })],
  ['fields null instead of empty', 'watch', (v) => ({ tags: null, hashtags: undefined, description: null, category: null })],
  ['no channel name', 'card', (v) => ({ channel: '' })],
  ['no channel name', 'watch', (v) => ({ channel: '' })],
  ['transcript = 30 words of filler', 'watch+transcript', (v) => ({ transcript: 'Heat. Hey, heat. um uh yeah okay so '.repeat(8) })],
];
for (const [name, tier, f] of cases) {
  try { row(`${name} · ${tier}`, await makeScorer(ctx(tier, { videos: withVideos(f) })), ref[tier]); } catch (e) { console.log(`${name} · ${tier}: THROWS ${e.message}`); }
}
// exact-equality expectations
const eq = async (name, tierA, videosA, channelsA, base) => { const s = await makeScorer({ ...ctx(tierA), videos: videosA, channels: channelsA }); let max = 0; videosA.forEach((v, i) => { for (const p of phrases) max = Math.max(max, Math.abs(s(v, p) - base(data.videos[i], p))); }); console.log(`${name}: largest difference ${max.toExponential(1)}`); };
await eq('watch with category/tags/hashtags/description all empty  vs card', 'watch', withVideos(() => ({ tags: [], hashtags: [], description: '', category: '' })), data.channels, fin.card);
await eq('watch+transcript with empty transcript               vs watch', 'watch+transcript', withVideos(() => ({ transcript: '' })), data.channels, fin.watch);
await eq('card+channel with no channel feed at all              vs card', 'card+channel', data.videos, {}, fin.card);
await eq('card+channel when the channel has no channelId        vs card', 'card+channel', withVideos(() => ({ channelId: undefined })), data.channels, fin.card);
// degenerate inputs
for (const [name, f, tier] of [['empty title and empty channel', (v, i) => (i === 0 ? { title: '', channel: '' } : {}), 'card'], ['empty title, channel present', (v, i) => (i === 0 ? { title: '' } : {}), 'card'], ['title undefined', (v, i) => (i === 0 ? { title: undefined } : {}), 'watch'], ['feed with one upload', () => ({}), 'card+channel'], ['transcript of 3,000 spaces', (v, i) => ({ transcript: ' '.repeat(3000) }), 'watch+transcript']]) {
  try {
    const vids = data.videos.map((v, i) => ({ ...v, ...f(v, i) }));
    const channels = name === 'feed with one upload' ? Object.fromEntries(Object.entries(data.channels).map(([k, c]) => [k, { ...c, recent: c.recent.slice(0, 1) }])) : data.channels;
    const s = await makeScorer({ ...ctx(tier), videos: vids, channels });
    let bad = 0; for (const v of vids) for (const p of phrases) if (!Number.isFinite(s(v, p))) bad++;
    console.log(`${name} · ${tier}: ok, non-finite scores ${bad}${name === 'feed with one upload' ? `, persona errs ${personas(memo(s), resolve, PARAMS).errs}` : ''}`);
  } catch (e) { console.log(`${name} · ${tier}: THROWS ${String(e.message).slice(0, 100)}`); }
}
// a phrase that is not embedded-clean: whitespace / case / trailing punctuation
{
  const odd = ['  System   Design ', 'COOKING', 'cooking!', 'Mukbangs', 'learn spanish', 'crypto & bitcoin', ''];
  try { const s = await makeScorer({ ...ctx('card'), phrases: odd.filter(Boolean) }); for (const p of odd.filter(Boolean)) console.log(`   phrase ${JSON.stringify(p)} -> ${s.models.get(p).source}, anchors ${s.models.get(p).anchors.length}`); } catch (e) { console.log(`odd phrases: THROWS ${e.message}`); }
}

// ---- embedding jitter: quantised model returns slightly different vectors per batch (cosine about 0.9985) ----
console.log('\n== text-vector jitter to cosine ~0.9985 (5 seeds) ==');
function jitterer(seed) {
  let s = seed >>> 0; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const cache = new Map();
  return (v, key) => { if (!cache.has(key)) { const o = new Float32Array(384); const sd = Math.sqrt((1 / (0.9985 ** 2) - 1) / 384); let n = 0; for (let i = 0; i < 384; i++) { o[i] = v[i] + sd * gauss(); n += o[i] * o[i]; } n = Math.sqrt(n); for (let i = 0; i < 384; i++) o[i] /= n; cache.set(key, o); } return cache.get(key); };
}
for (const tier of TIERS) {
  const out = [];
  for (let seed = 1; seed <= 5; seed++) { const s = memo(await build(ctx(tier), {}, { jitter: jitterer(seed * 7919) })); const per = personas(s, decide, { tau: C.tau }); out.push({ f: f1At(tasksOf(s), C.tau), acc: per.acc, errs: per.errs }); }
  console.log(`${tier.padEnd(18)} F1@3.5 ${out.map((o) => p1(o.f)).join(' ')} (ref ${p1(ref[tier].f)}) | acc ${out.map((o) => p1(o.acc)).join(' ')} | errs ${out.map((o) => o.errs).join(' ')} (ref ${ref[tier].per.errs})`);
}
