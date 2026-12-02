// Paired bootstrap over videos: how sure are we about the gain, and does the amount of transcript matter?
import { auc } from './band.mjs';
import { bootstrapDiff, data, loadTable, phrases } from './table.mjs';

const TAU0 = 2.8;
const reps = {
  x1: { chars: 600, chunk: 600 },
  x2: { chars: 1200, chunk: 600, pool: 'centroid' },
  x3: { chars: 1800, chunk: 600, pool: 'centroid' },
  x5: { chars: 3000, chunk: 600, pool: 'centroid' },
  x10: { chars: 6000, chunk: 600, pool: 'centroid' },
  x5top2: { chars: 3000, chunk: 600, pool: 'top2' },
  x5title: { chars: 3000, chunk: 600, pool: 'centroid', prefix: 'title' },
};
const merged = new Map();
for (const [name, rep] of Object.entries(reps)) {
  const table = await loadTable(rep);
  for (const [k, x] of table) { const m = merged.get(k) ?? { w: x.w, parts: x.parts, t: {} }; m.t[name] = x.t; merged.set(k, m); }
}
const watch = (x) => x.w;
const mix = (name, alpha, band = Infinity) => (x) => (x.t[name] === null || Math.abs(x.w - TAU0) >= band ? x.w : (1 - alpha) * x.w + alpha * x.t[name]);
const show = (label, b) => console.log(`${label.padEnd(54)} mean ${(b.mean * 100).toFixed(1).padStart(5)} pts   90% interval [${(b.lo * 100).toFixed(1)}, ${(b.hi * 100).toFixed(1)}]   better in ${(b.pPositive * 100).toFixed(0)}% of resamples`);

console.log('macroF1 at the best global threshold, B minus A, 300 paired resamples of the videos');
for (const name of Object.keys(reps)) for (const a of [1 / 3, 0.5]) show(`watch -> ${name}, mix ${a.toFixed(2)}, always on`, bootstrapDiff(merged, watch, mix(name, a)));
for (const band of [0.5, 1, 1.5]) show(`watch -> x5, mix 0.33, band ${band}`, bootstrapDiff(merged, watch, mix('x5', 1 / 3, band)));
for (const band of [0.5, 1, 1.5]) show(`watch -> x2, mix 0.33, band ${band}`, bootstrapDiff(merged, watch, mix('x2', 1 / 3, band)));
show('watch -> x5, plain max', bootstrapDiff(merged, watch, (x) => (x.t.x5 === null ? x.w : Math.max(x.w, x.t.x5))));
show('x2 -> x5 (both mix 0.33)', bootstrapDiff(merged, mix('x2', 1 / 3), mix('x5', 1 / 3)));
show('x1 -> x5 (both mix 0.33)', bootstrapDiff(merged, mix('x1', 1 / 3), mix('x5', 1 / 3)));
show('x5 -> x10 (both mix 0.33)', bootstrapDiff(merged, mix('x5', 1 / 3), mix('x10', 1 / 3)));
show('x5 centroid -> x5 top-2 (both mix 0.33)', bootstrapDiff(merged, mix('x5', 1 / 3), mix('x5top2', 1 / 3)));
show('x5 -> title + x5 (both mix 0.33)', bootstrapDiff(merged, mix('x5', 1 / 3), mix('x5title', 1 / 3)));
show('always on -> band 1 (x5, mix 0.33)', bootstrapDiff(merged, mix('x5', 1 / 3), mix('x5', 1 / 3, 1)));

// close-call AUC with a video bootstrap
const pairs = [];
for (const topic of data.topics) for (const phrase of topic.phrasings) for (const v of data.videos) {
  const label = v.labels?.[topic.key] ?? 'no';
  if (label === 'borderline') continue;
  const x = merged.get(`${v.videoId}\u0000${phrase}`);
  if (x.t.x5 !== null && Math.abs(x.w - TAU0) < 1) pairs.push({ y: label === 'yes', x, id: v.videoId });
}
let s = 11; const rand = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
const ids = [...new Set(pairs.map((p) => p.id))];
console.log(`\nclose calls (|w − 2.8| < 1, with transcript): ${pairs.filter((p) => p.y).length} positive and ${pairs.filter((p) => !p.y).length} negative pairs from ${ids.length} videos`);
for (const name of Object.keys(reps)) {
  const f = (p) => (2 / 3) * p.x.w + (1 / 3) * p.x.t[name];
  const diffs = [];
  for (let r = 0; r < 300; r++) {
    const count = new Map(); for (let i = 0; i < ids.length; i++) { const id = ids[Math.floor(rand() * ids.length)]; count.set(id, (count.get(id) ?? 0) + 1); }
    const sample = pairs.flatMap((p) => Array(count.get(p.id) ?? 0).fill(p));
    diffs.push(auc(sample, f) - auc(sample, (p) => p.x.w));
  }
  diffs.sort((a, b) => a - b);
  console.log(`  AUC watch ${(auc(pairs, (p) => p.x.w) * 100).toFixed(1)} -> mix with ${name.padEnd(8)} ${(auc(pairs, f) * 100).toFixed(1)}   gain 90% interval [${(diffs[15] * 100).toFixed(1)}, ${(diffs[285] * 100).toFixed(1)}]  transcript alone ${(auc(pairs, (p) => p.x.t[name]) * 100).toFixed(1)}`);
}
