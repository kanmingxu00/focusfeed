// Experiment 9 (measurement only): at the operating threshold, which text rescues true matches and which one
// lets false matches in? Also lists real failure cases. Scores of watch-only texts are shown after the handicap. Run: node eval/experiments/fields/exp9-attribution.mjs
import { scoreAgainst } from '../../lib/baseline.mjs';
import { fieldsFor } from '../../lib/data.mjs';
import { E, embedAll } from '../../lib/embed.mjs';
import { evaluateTier } from '../../lib/run.mjs';
import { baselineModels, cardText, chaptersText, descProse, descRaw, devData, hashtagsText, join, recipeScorer, tagsText } from './lab.mjs';

const tagsHash = (f) => [tagsText(f, 40), hashtagsText(f)].filter(Boolean).join(', ');
const pre = (prefix, ...parts) => { const x = join(...parts); return x ? join(prefix, x) : ''; };
const TEXTS = {
  card: (f) => cardText(f),
  category: (f) => (f.category ? `${f.category}: ${cardText(f)}` : ''),
  tags: (f) => pre(cardText(f), tagsHash(f)),
  description: (f) => pre(cardText(f), descRaw(f, 600)),
  // not part of the recipe; measured against the same threshold for comparison
  'chapters*': (f) => pre(cardText(f), chaptersText(f, { maxChars: 300 })),
  'prose-only description*': (f) => pre(cardText(f), descProse(f, 600)),
};
const RECIPE = ['card', 'category', 'tags', 'description'];
const { videos, topics, channels } = devData;
const H = 0.5; // best.mjs's watch handicap: watch-only texts count as (score − H)
const final = await evaluateTier(recipeScorer((f) => RECIPE.map((k) => TEXTS[k](f)), (s) => (s.length === 1 ? s[0] : Math.max(s[0], Math.max(...s.slice(1)) - H))), 'watch', devData);
const tau = final.scorer.tau;
const phrases = [...new Set(topics.flatMap((t) => t.phrasings))];
const models = await baselineModels(phrases);
const fields = new Map(videos.map((v) => [v.videoId, fieldsFor(v, 'watch', channels)]));
await embedAll(videos.flatMap((v) => Object.values(TEXTS).map((fn) => fn(fields.get(v.videoId)))));

const pairs = [];
for (const v of videos) for (const t of topics) {
  const label = v.labels?.[t.key] ?? 'no'; if (label === 'borderline') continue;
  for (const p of t.phrasings) {
    const s = Object.fromEntries(Object.entries(TEXTS).map(([k, fn]) => { const text = fn(fields.get(v.videoId)); return [k, text ? scoreAgainst(E(text), models.get(p)) - (k === 'card' ? 0 : H) : -Infinity]; }));
    pairs.push({ v, topic: t.key, phrase: p, first: p === t.phrasings[0], yes: label === 'yes', s, total: Math.max(...RECIPE.map((k) => s[k])) });
  }
}
const pos = pairs.filter((x) => x.yes), neg = pairs.filter((x) => !x.yes);
console.log(`operating threshold tau = ${tau.toFixed(2)}; ${pos.length} positive and ${neg.length} negative (video, phrasing) pairs`);
console.log(`card text alone passes: ${pos.filter((x) => x.s.card >= tau).length} positives (${(100 * pos.filter((x) => x.s.card >= tau).length / pos.length).toFixed(1)}%), ${neg.filter((x) => x.s.card >= tau).length} negatives`);
console.log(`\n${'text'.padEnd(26)} rescued positives   new false matches   rescues per false match   only-this-text rescues / false`);
for (const k of Object.keys(TEXTS).slice(1)) {
  const others = RECIPE.filter((o) => o !== k && o !== 'card');
  const resc = pos.filter((x) => x.s.card < tau && x.s[k] >= tau), fa = neg.filter((x) => x.s.card < tau && x.s[k] >= tau);
  const uniq = (xs) => xs.filter((x) => others.every((o) => x.s[o] < tau)).length;
  console.log(`${k.padEnd(26)} ${String(resc.length).padStart(8)} (${(100 * resc.length / pos.length).toFixed(1)}%)   ${String(fa.length).padStart(8)}            ${(resc.length / Math.max(1, fa.length)).toFixed(2).padStart(6)}                  ${uniq(resc)} / ${uniq(fa)}`);
}
const all = RECIPE.slice(1);
const rescAny = pos.filter((x) => x.s.card < tau && x.total >= tau).length, faAny = neg.filter((x) => x.s.card < tau && x.total >= tau).length;
console.log(`${'all three together'.padEnd(26)} ${String(rescAny).padStart(8)} (${(100 * rescAny / pos.length).toFixed(1)}%)   ${String(faAny).padStart(8)}            ${(rescAny / Math.max(1, faAny)).toFixed(2).padStart(6)}`);
console.log(`still missed: ${pos.filter((x) => x.total < tau).length} positives (${(100 * pos.filter((x) => x.total < tau).length / pos.length).toFixed(1)}%)`);

const winner = (x) => RECIPE.reduce((b, k) => (x.s[k] > x.s[b] ? k : b), 'card');
const show = (x) => `  ${x.total.toFixed(2).padStart(5)} [${x.phrase}] via ${winner(x).padEnd(11)} card ${x.s.card.toFixed(2).padStart(5)} | ${x.v.title.slice(0, 80)} — ${x.v.channel} (${fields.get(x.v.videoId).category})`;
console.log(`\nFALSE MATCHES (first phrasing of each topic, highest scores):`);
neg.filter((x) => x.first && x.total >= tau).sort((a, b) => b.total - a.total).slice(0, 22).forEach((x) => console.log(show(x)));
console.log(`\nMISSED MATCHES (first phrasing, lowest scores):`);
pos.filter((x) => x.first && x.total < tau).sort((a, b) => a.total - b.total).slice(0, 22).forEach((x) => console.log(show(x)));
console.log(`\nWhere the prose-only description loses against the raw description (positives, first phrasing, biggest drops):`);
pos.filter((x) => x.first && Number.isFinite(x.s['prose-only description*'])).sort((a, b) => (b.s.description - b.s['prose-only description*']) - (a.s.description - a.s['prose-only description*'])).slice(0, 8)
  .forEach((x) => { const f = fields.get(x.v.videoId); console.log(`  raw ${x.s.description.toFixed(2)} → prose ${x.s['prose-only description*'].toFixed(2)} [${x.phrase}] ${x.v.title.slice(0, 60)}\n      raw:   ${descRaw(f, 160)}\n      prose: ${descProse(f, 160)}`); });
const noProse = pos.filter((x) => x.first && !Number.isFinite(x.s['prose-only description*']));
console.log(`  positives whose description has no prose line at all: ${noProse.length} of ${pos.filter((x) => x.first).length}`);
