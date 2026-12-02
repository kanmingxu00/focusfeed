// Experiment 8 (measurement only): does YouTube's category matter for BROAD topics, which the dev topics lack?
// Broad pseudo-topics are unions of dev labels ("music" = piano-performance ∪ guitar, …). Negatives are noisy
// (an unlabeled pop song counts as "not music"), equally for every variant, so only compare columns.
// Run: node eval/experiments/fields/exp8-broad.mjs
import { scoreAgainst } from '../../lib/baseline.mjs';
import { fieldsFor } from '../../lib/data.mjs';
import { E, embedAll } from '../../lib/embed.mjs';
import { averagePrecision } from '../../lib/metrics.mjs';
import { baselineModels, cardText, descRaw, devData, hashtagsText, join, tagsText } from './lab.mjs';

const BROAD = {
  music: ['piano-performance', 'guitar'], 'music videos': ['piano-performance', 'guitar'],
  sports: ['basketball'], 'sports highlights': ['basketball'],
  food: ['cooking', 'mukbang'],
  education: ['learn-chinese', 'learn-spanish', 'programming', 'system-design'],
  'language learning': ['learn-chinese', 'learn-spanish'],
  technology: ['system-design', 'programming', 'tech-news'], 'science and technology': ['system-design', 'programming', 'tech-news'],
  finance: ['personal-finance', 'crypto'],
};
const tagsHash = (f) => [tagsText(f, 40), hashtagsText(f)].filter(Boolean).join(', ');
const pre = (prefix, ...parts) => { const x = join(...parts); return x ? join(prefix, x) : ''; };
const cat = (f, t) => (t ? `${f.category}: ${t}` : '');
const RECIPES = {
  'card only': (f) => [cardText(f)],
  'core': (f) => [cardText(f), pre(cardText(f), tagsHash(f)), pre(cardText(f), descRaw(f, 600))],
  'cat on card': (f) => [cat(f, cardText(f)), pre(cardText(f), tagsHash(f)), pre(cardText(f), descRaw(f, 600))],
  'cat on all 3': (f) => [cat(f, cardText(f)), cat(f, pre(cardText(f), tagsHash(f))), cat(f, pre(cardText(f), descRaw(f, 600)))],
  'FINAL − category': (f) => [cardText(f), pre(cardText(f), tagsHash(f)), pre(cardText(f), descRaw(f, 600))],
  'FINAL (best.mjs)': (f) => [cardText(f), cat(f, cardText(f)), pre(cardText(f), tagsHash(f)), pre(cardText(f), descRaw(f, 600))],
  'cat in tags text': (f) => [cardText(f), pre(cardText(f), [tagsHash(f), f.category].filter(Boolean).join(', ')), pre(cardText(f), descRaw(f, 600))],
};
const { videos, channels } = devData;
const phrases = Object.keys(BROAD);
const models = await baselineModels(phrases);
const fields = new Map(videos.map((v) => [v.videoId, fieldsFor(v, 'watch', channels)]));
await embedAll(videos.flatMap((v) => Object.values(RECIPES).flatMap((r) => r(fields.get(v.videoId)))));
console.log(`${'broad phrase'.padEnd(24)} pos | AP: ${Object.keys(RECIPES).map((n) => n.padStart(18)).join('')}`);
const sums = Object.keys(RECIPES).map(() => 0);
for (const p of phrases) {
  const labels = videos.map((v) => BROAD[p].some((k) => v.labels?.[k] === 'yes'));
  const agg = (name, s) => (name.startsWith('FINAL') && s.length > 1 ? Math.max(s[0], Math.max(...s.slice(1)) - 0.5) : Math.max(...s)); // FINAL rows use best.mjs's watch handicap
  const aps = Object.entries(RECIPES).map(([name, r]) => averagePrecision(videos.map((v) => agg(name, r(fields.get(v.videoId)).filter(Boolean).map((t) => scoreAgainst(E(t), models.get(p))))), labels));
  aps.forEach((a, i) => { sums[i] += a; });
  console.log(`${p.padEnd(24)} ${String(labels.filter(Boolean).length).padStart(3)} |     ${aps.map((a) => `${(a * 100).toFixed(1)}%`.padStart(18)).join('')}`);
}
console.log(`${'mean'.padEnd(24)}     |     ${sums.map((s) => `${((s / phrases.length) * 100).toFixed(1)}%`.padStart(18)).join('')}`);
