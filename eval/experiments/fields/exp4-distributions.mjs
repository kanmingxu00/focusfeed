// Experiment 4 (diagnostic, measurement only): how are baseline-calibrated scores distributed per text type?
// If a text type scores systematically higher on unrelated topics, a max over texts favours videos that have that field.
// Run: node eval/experiments/fields/exp4-distributions.mjs
import { scoreAgainst } from '../../lib/baseline.mjs';
import { fieldsFor } from '../../lib/data.mjs';
import { E, embedAll } from '../../lib/embed.mjs';
import { baselineModels, cardText, chaptersText, descRaw, devData, hashtagsText, join, tagsText, titleOf } from './lab.mjs';

const { videos, topics, channels } = devData;
const T = (fn) => (f) => { const x = fn(f); return x ? join(titleOf(f), x) : ''; };
const types = {
  'title': titleOf,
  'card (title — channel)': cardText,
  'title. tags(all)': T((f) => tagsText(f, 40)),
  'tags(all) alone': (f) => tagsText(f, 40),
  'title. desc[0..300]': T((f) => descRaw(f, 300)),
  'title. desc[0..600]': T((f) => descRaw(f, 600)),
  'desc[0..600] alone': (f) => descRaw(f, 600),
  'title. chapters': T((f) => chaptersText(f)),
  'title. hashtags': T(hashtagsText),
  'title. category': T((f) => f.category),
  'baseline composite': T((f) => join(tagsText(f), descRaw(f, 300))),
};
const phrases = [...new Set(topics.flatMap((t) => t.phrasings))];
const models = await baselineModels(phrases);
const fields = new Map(videos.map((v) => [v.videoId, fieldsFor(v, 'watch', channels)]));
await embedAll(videos.flatMap((v) => Object.values(types).map((fn) => fn(fields.get(v.videoId)))));
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(p * (s.length - 1))]; };
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
console.log(`${'text type'.padEnd(26)} have  | negatives: mean   p50    p90    p99  | positives: p10    p50    mean | pos p50 − neg p99`);
for (const [name, fn] of Object.entries(types)) {
  const neg = [], pos = []; let have = 0;
  for (const v of videos) {
    const text = fn(fields.get(v.videoId)); if (!text) continue; have++;
    for (const t of topics) { const label = v.labels?.[t.key] ?? 'no'; if (label === 'borderline') continue; for (const p of t.phrasings) (label === 'yes' ? pos : neg).push(scoreAgainst(E(text), models.get(p))); }
  }
  const f = (x) => x.toFixed(2).padStart(6);
  console.log(`${name.padEnd(26)} ${String(have).padStart(4)}  |           ${f(mean(neg))} ${f(q(neg, .5))} ${f(q(neg, .9))} ${f(q(neg, .99))}  |           ${f(q(pos, .1))} ${f(q(pos, .5))} ${f(mean(pos))} | ${f(q(pos, .5) - q(neg, .99))}`);
}
