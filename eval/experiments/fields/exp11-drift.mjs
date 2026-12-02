// Experiment 11 (diagnostic, label-free cross-check of the handicap `delta`):
// how much higher is "max over the watch-only texts" than the card score when the topic is UNRELATED?
// Topics here are 300 knowledge-base names drawn at random (not the dev topics), so nearly every pair is a
// non-match and no label is used. The upper quantiles are what a threshold sees.
// Run: node eval/experiments/fields/exp11-drift.mjs
import { scoreAgainst } from '../../lib/baseline.mjs';
import { fieldsFor } from '../../lib/data.mjs';
import { E, embedAll } from '../../lib/embed.mjs';
import { loadKB } from '../../lib/run.mjs';
import { baselineModels, cardText, descRaw, devData, hashtagsText, join, tagsText } from './lab.mjs';

const tagsHash = (f) => [tagsText(f, 40), hashtagsText(f)].filter(Boolean).join(', ');
const pre = (prefix, ...parts) => { const x = join(...parts); return x ? join(prefix, x) : ''; };
const TEXTS = { card: cardText, category: (f) => (f.category ? `${f.category}: ${cardText(f)}` : ''), tags: (f) => pre(cardText(f), tagsHash(f)), description: (f) => pre(cardText(f), descRaw(f, 600)) };

let seed = 20261130; const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const names = loadKB().map((t) => t.name).map((n) => [rand(), n]).sort((a, b) => a[0] - b[0]).slice(0, 300).map((x) => x[1]);
const models = await baselineModels(names);
const { videos, channels } = devData;
const fields = videos.map((v) => fieldsFor(v, 'watch', channels));
await embedAll(fields.flatMap((f) => Object.values(TEXTS).map((fn) => fn(f))));
const cols = { card: [], category: [], tags: [], description: [], 'max of the 3 watch-only texts': [], 'max of all 4': [] };
for (const f of fields) for (const n of names) {
  const s = Object.fromEntries(Object.entries(TEXTS).map(([k, fn]) => { const t = fn(f); return [k, t ? scoreAgainst(E(t), models.get(n)) : -Infinity]; }));
  for (const k of Object.keys(TEXTS)) if (Number.isFinite(s[k])) cols[k].push(s[k]);
  const extra = Math.max(s.category, s.tags, s.description);
  cols['max of the 3 watch-only texts'].push(extra); cols['max of all 4'].push(Math.max(extra, s.card));
}
const qs = [0.9, 0.95, 0.98, 0.99, 0.995];
const q = (xs, p) => { const s = Float64Array.from(xs).sort(); return s[Math.floor(p * (s.length - 1))]; };
console.log(`${videos.length} videos × ${names.length} random knowledge-base topics`);
console.log(`${'score'.padEnd(32)} ${qs.map((p) => `p${p * 100}`.padStart(8)).join('')}`);
const base = qs.map((p) => q(cols.card, p));
for (const [k, xs] of Object.entries(cols)) console.log(`${k.padEnd(32)} ${qs.map((p) => q(xs, p).toFixed(2).padStart(8)).join('')}   shift vs card: ${qs.map((p, i) => (q(xs, p) - base[i]).toFixed(2)).join(' / ')}`);
