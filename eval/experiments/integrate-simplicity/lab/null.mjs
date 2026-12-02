// Label-free null statistics: every evidence source scored against RANDOM knowledge-base topics (every n-th entry name)
// on the development videos. No labels. Used to derive scale-dependent constants by quantile matching.
import { features } from './core.mjs';
import { KB, data, mean } from './kit.mjs';

const every = Number(process.argv[2] ?? 13), start = Number(process.argv[3] ?? 5);
const nullPhrases = KB.filter((_, i) => i % every === start).map((e) => e.name);
console.log(`${nullPhrases.length} null topics x ${data.videos.length} videos`);
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const QS = [0.5, 0.9, 0.95, 0.98, 0.99, 0.995, 0.998];
const show = (name, xs) => console.log(name.padEnd(34), `n=${String(xs.length).padStart(6)} mean ${mean(xs).toFixed(2).padStart(6)} |`, QS.map((p) => q(xs, p).toFixed(2).padStart(6)).join(' '));
console.log(''.padEnd(34), ''.padEnd(22), QS.map((p) => String(p).padStart(6)).join(' '));
for (const fo of [{}, { kbTerms: false, lexicon: false }]) {
  console.log(`\n== topic model: ${JSON.stringify(fo)}`);
  const fx = await features({ videos: data.videos, phrases: nullPhrases, tier: 'watch+all', channels: data.channels, kb: KB }, fo);
  const col = { card: [], cat: [], tags: [], desc: [], merged: [], wmax: [], wmax2: [], ch1: [], ch3: [], ch5: [], tr: [], trMax: [] };
  for (const v of data.videos) for (const p of nullPhrases) {
    const f = fx.feat(v, p);
    col.card.push(f.card);
    for (const k of ['cat', 'tags', 'desc', 'merged']) if (f[k] !== undefined) col[k].push(f[k]);
    col.wmax.push(Math.max(...['cat', 'tags', 'desc'].map((k) => f[k] ?? -Infinity)));
    col.wmax2.push(Math.max(...['tags', 'desc'].map((k) => f[k] ?? -Infinity)));
    if (f.uploads) { const m = (k) => mean(f.uploads.slice(0, k)); col.ch1.push(m(1)); col.ch3.push(m(3)); col.ch5.push(m(5)); }
    if (f.tr !== null) { col.tr.push(f.tr); col.trMax.push(Math.max(...f.trChunks)); }
  }
  for (const [k, xs] of Object.entries(col)) show(k, xs.filter(Number.isFinite));
}
