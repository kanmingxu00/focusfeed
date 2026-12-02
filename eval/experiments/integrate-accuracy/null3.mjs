// Label-free: how each evidence source is distributed on (video, topic) pairs drawn at random — 300 random knowledge-base
// topics × the development videos, labels never read. Quantile shifts relative to the card text give the handicap of the
// watch-only texts, the offset of the channel profile and the neutral point of the transcript.
import { buildParts } from './core.mjs';
import { devData } from './evalkit.mjs';

const data = devData();
const kb = data.kb;
let seed = 4242; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const pick = (xs, n) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); };
const structure = process.argv.includes('--name-only') ? { useLexicon: false, useKb: false } : { kbTermPenalty: 0.03 }; // the final structure
const topics = pick(kb, 300).map((e) => e.name);
const parts = await buildParts({ videos: data.videos, phrases: topics, tier: 'watch+all', channels: data.channels, kb }, structure);
const top3 = (xs) => (xs && xs.length ? xs.slice(0, 3).reduce((a, b) => a + b, 0) / Math.min(3, xs.length) : undefined);
const cols = { card: [], category: [], tags: [], description: [], watchOnlyMax: [], watchMax: [], profile: [], transcript: [], comments: [] };
const rows = [];
for (const v of data.videos) for (const t of topics) {
  const p = parts(v, t);
  const wo = Math.max(p.category ?? -Infinity, p.tags ?? -Infinity, p.description ?? -Infinity);
  const r = { card: p.card, category: p.category, tags: p.tags, description: p.description, watchOnlyMax: Number.isFinite(wo) ? wo : undefined, watchMax: Math.max(p.card, wo), profile: top3(p.uploads), transcript: p.transcript, comments: top3(p.comments) };
  rows.push(r);
  for (const k of Object.keys(cols)) if (r[k] !== undefined) cols[k].push(r[k]);
}
for (const k of Object.keys(cols)) cols[k].sort((a, b) => a - b);
const q = (xs, p) => xs[Math.min(xs.length - 1, Math.floor(p * xs.length))];
const QS = [0.5, 0.8, 0.9, 0.95, 0.98, 0.99, 0.995, 0.998];
console.log(`pairs: ${rows.length}; structure: ${JSON.stringify(structure)}`);
console.log('quantile'.padEnd(18) + QS.map((p) => String(p).padStart(7)).join(' '));
for (const k of Object.keys(cols)) console.log(k.padEnd(18) + QS.map((p) => q(cols[k], p).toFixed(2).padStart(7)).join(' ') + `   n=${cols[k].length}`);
console.log('\nshift relative to the card text at the same quantile');
for (const k of Object.keys(cols)) if (k !== 'card') console.log(k.padEnd(18) + QS.map((p) => (q(cols[k], p) - q(cols.card, p)).toFixed(2).padStart(7)).join(' '));
// exceedance-matched constants for a range of thresholds
const rate = (xs, tau) => { let lo = 0, hi = xs.length; while (lo < hi) { const m = (lo + hi) >> 1; if (xs[m] < tau) lo = m + 1; else hi = m; } return 1 - lo / xs.length; };
console.log('\nmatched at the card text\'s exceedance rate of tau:   tau  rate%   h(watch-only max)  kappa(profile)  neutral(transcript)  floor(comments)');
for (const tau of [3.2, 3.4, 3.5, 3.6, 3.7, 3.8, 4.0]) {
  const r = rate(cols.card, tau);
  const at = (k) => q(cols[k], 1 - r);
  console.log(`   ${tau.toFixed(1)}  ${(100 * r).toFixed(2)}   ${(at('watchOnlyMax') - tau).toFixed(2)}   ${(at('profile') - tau).toFixed(2)}   ${at('transcript').toFixed(2)}   ${at('comments').toFixed(2)}`);
}
// handicap h such that max(card, watchOnlyMax − h) exceeds tau as often as the card alone would at tau − d (d = allowed drift)
console.log('\nexceedance of max(card, watch-only − h) at tau, relative to the card alone (ratio)');
for (const tau of [3.4, 3.6, 3.8]) {
  const base = rows.filter((r) => r.card >= tau).length;
  console.log(`  tau ${tau}: ` + [0, 0.1, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 1].map((h) => `h=${h}: ${(rows.filter((r) => Math.max(r.card, (r.watchOnlyMax ?? -Infinity) - h) >= tau).length / base).toFixed(2)}`).join('  '));
}
