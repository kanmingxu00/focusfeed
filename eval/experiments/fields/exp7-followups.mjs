// Experiment 7: follow-ups on category, chapters-as-fallback and field order. Δ lines are variant − core.
// Run: node eval/experiments/fields/exp7-followups.mjs
import { AGG, cardText, chaptersText, descRaw, hashtagsText, header, join, paired, perTopic, run, tagsText } from './lab.mjs';

const tagsHash = (f, n = 40) => [tagsText(f, n), hashtagsText(f)].filter(Boolean).join(', ');
const pre = (prefix, ...parts) => { const x = join(...parts); return x ? join(prefix, x) : ''; };
const CATCH_ALL = new Set(['People & Blogs', 'Entertainment']);
const catOf = (f, skipCatchAll) => (skipCatchAll && CATCH_ALL.has(f.category) ? '' : f.category ?? '');
const withCat = (f, text, skip) => { const c = catOf(f, skip); return c && text ? `${c}: ${text}` : text; };

const core = (f) => [cardText(f), pre(cardText(f), tagsHash(f)), pre(cardText(f), descRaw(f, 600))];
header('category follow-ups');
const rCore = await run('CORE [card | C.tags+hash | C.desc600]', core);
const variants = {
  'cat prefix on card text only': (f) => [withCat(f, cardText(f)), pre(cardText(f), tagsHash(f)), pre(cardText(f), descRaw(f, 600))],
  'cat prefix on card only, skip catch-alls': (f) => [withCat(f, cardText(f), true), pre(cardText(f), tagsHash(f)), pre(cardText(f), descRaw(f, 600))],
  'cat prefix on all three texts': (f) => core(f).map((t) => withCat(f, t)),
  'plain card; cat prefix on the two extras': (f) => [cardText(f), ...core(f).slice(1).map((t) => withCat(f, t))],
  'plain card + extra text "cat: card" (4 emb)': (f) => [...core(f), withCat(f, cardText(f))],
  'cat as suffix "card (cat)"': (f) => [`${cardText(f)} (${f.category})`, ...core(f).slice(1)],
};
const results = {};
for (const [name, r] of Object.entries(variants)) { results[name] = await run(name, r); paired(name, rCore, results[name]); }

header('chapters as a fallback, and field order inside a merged text');
const more = {
  'chapters replace tags text when no tags': (f) => [cardText(f), pre(cardText(f), tagsHash(f) || chaptersText(f, { maxChars: 300 })), pre(cardText(f), descRaw(f, 600))],
  'merged, tags first  [card | C.tags.desc600]': (f) => [cardText(f), pre(cardText(f), tagsHash(f), descRaw(f, 600))],
  'merged, desc first  [card | C.desc600.tags]': (f) => [cardText(f), pre(cardText(f), descRaw(f, 600), tagsHash(f))],
  'tags text first in list (order of texts)': (f) => [pre(cardText(f), tagsHash(f)), cardText(f), pre(cardText(f), descRaw(f, 600))],
};
for (const [name, r] of Object.entries(more)) { const x = await run(name, r); paired(name, rCore, x); }

header('per-topic AP / F1 (at each variant\'s own best global threshold)');
const a = perTopic(rCore), b = perTopic(results['cat prefix on card text only']);
for (const [k, v] of a) console.log(`  ${k.padEnd(20)} core AP ${(v.ap * 100).toFixed(1).padStart(5)} F1 ${(v.f1 * 100).toFixed(1).padStart(5)}   | +category AP ${(b.get(k).ap * 100).toFixed(1).padStart(5)} F1 ${(b.get(k).f1 * 100).toFixed(1).padStart(5)}`);
console.log('  tau core', rCore.scorer.tau.toFixed(2), ' tau +category', results['cat prefix on card text only'].scorer.tau.toFixed(2));
