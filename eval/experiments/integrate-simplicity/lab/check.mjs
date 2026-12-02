// (1) final.mjs against the independent lab implementation; (2) int8 assets; (3) label-free null statistics for PIPELINE.md.
import { REFERENCE_CORPUS } from '../../../../src/engine/reference-corpus.ts';
import { E, dot, embedAll } from '../../../lib/embed.mjs';
import { PARAMS, makeScorer, topMean } from '../final.mjs';
import { combine, features } from './core.mjs';
import { KB, data, mean, phrases } from './kit.mjs';

const FO = { maxTerms: 6, kbCtx: false, hashtags: false, maxTags: 999, trChars: 600, trMinDistinct: 0 };
const CO = { tau: PARAMS.tau, watchTexts: ['tagsElseDesc'], handicap: 0, chBelow: 1, chAbove: 0, trTied: true, trBeta: 1 / 3, trBand: 0.5 };
for (const tier of ['card', 'card+channel', 'watch', 'watch+transcript', 'watch+all']) {
  const ctx = { videos: data.videos, phrases, tier, channels: data.channels, kb: KB };
  const a = await makeScorer(ctx), b = await features(ctx, FO);
  let max = 0;
  for (const v of data.videos) for (const p of phrases) max = Math.max(max, Math.abs(a(v, p) - combine(b.feat(v, p), tier, CO)));
  console.log(`final.mjs vs lab re-implementation, ${tier}: max |difference| = ${max.toExponential(2)}`);
}

// (2) int8: quantise every shipped vector to 8 bits (per-vector max scaling) and compare crowd and ceiling in score units
const q8 = (v) => { let m = 0; for (const x of v) m = Math.max(m, Math.abs(x)); const out = new Float32Array(v.length); for (let i = 0; i < v.length; i++) out[i] = Math.round((v[i] / m) * 127) * (m / 127); return out; };
const names = KB.map((e) => E(e.name)), namesQ = names.map(q8);
const refs = REFERENCE_CORPUS.map((t) => E(t)), refsQ = refs.map(q8);
const cards = data.videos.map((v) => E(v.channel ? `${v.title.replace(/\s+/g, ' ').trim()} — ${v.channel.replace(/\s+/g, ' ').trim()}` : v.title.replace(/\s+/g, ' ').trim()));
let dCrowd = 0, dCeil = 0;
for (const c of cards) dCrowd = Math.max(dCrowd, Math.abs(topMean(names.map((n) => dot(c, n)), 10) - topMean(namesQ.map((n) => dot(c, n)), 10)));
for (const p of phrases) dCeil = Math.max(dCeil, Math.abs(topMean(refs.map((n) => dot(E(p), n)), 3) - topMean(refsQ.map((n) => dot(E(p), n)), 3)));
console.log(`int8 assets: max change of the score through crowd ${(dCrowd * 5).toFixed(4)}, through ceiling ${(dCeil * 5).toFixed(4)} score units`);

// (3) null statistics: random KB topics (every 13th entry) x development videos, no labels
const nullPhrases = KB.filter((_, i) => i % 13 === 5).map((e) => e.name);
const fx = await features({ videos: data.videos, phrases: nullPhrases, tier: 'watch+all', channels: data.channels, kb: KB }, FO);
const col = { card: [], watch: [], detail: [], profile: [], transcript: [] };
for (const v of data.videos) for (const p of nullPhrases) {
  const f = fx.feat(v, p);
  col.card.push(f.card); col.watch.push(Math.max(f.card, f.tagsElseDesc ?? -Infinity));
  if (f.tagsElseDesc !== undefined) col.detail.push(f.tagsElseDesc);
  if (f.uploads) col.profile.push(mean(f.uploads.slice(0, 3)));
  if (f.tr !== null) col.transcript.push(f.tr);
}
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const QS = [0.5, 0.9, 0.95, 0.975, 0.98, 0.99, 0.995];
console.log(`\nnull scores (${nullPhrases.length} random KB topics x ${data.videos.length} videos); quantiles ${QS.join(', ')}`);
for (const [k, xs] of Object.entries(col)) console.log(`  ${k.padEnd(11)} mean ${mean(xs).toFixed(2)} | ${QS.map((p) => q(xs, p).toFixed(2)).join('  ')} | share >= tau ${(100 * mean(xs.map((x) => (x >= PARAMS.tau ? 1 : 0)))).toFixed(2)}%`);
console.log(`  share of null pairs with tau-1 <= card < tau: ${(100 * mean(col.card.map((x) => (x >= PARAMS.tau - 1 && x < PARAMS.tau ? 1 : 0)))).toFixed(1)}%; with |watch - tau| < 0.5: ${(100 * mean(col.watch.map((x) => (Math.abs(x - PARAMS.tau) < 0.5 ? 1 : 0)))).toFixed(1)}%`);
console.log(`  share of null channel profiles >= tau + 1 (what a card at the bottom of the band needs): ${(100 * mean(col.profile.map((x) => (x >= PARAMS.tau + 1 ? 1 : 0)))).toFixed(2)}%`);
