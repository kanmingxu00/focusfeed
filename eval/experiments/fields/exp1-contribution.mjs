// Experiment 1: what is each watch-page field worth?
//   (a) add-one: "title — channel" plus ONE extra text built from a single field (max over the two texts)
//   (b) leave-one-out: "title — channel" plus one composite of every field, with one field removed
// Calibration and aggregation are the baseline's. Run: node eval/experiments/fields/exp1-contribution.mjs
import { AGG, cardText, chaptersText, descRaw, hashtagsText, header, join, run, tagsText, titleOf } from './lab.mjs';

const cat = (f) => f.category ?? '';

header('reference points');
await run('title only', (f) => [titleOf(f)], AGG.max, 'card');
await run('title — channel (card)', (f) => [cardText(f)], AGG.max, 'card');
await run('title + [title — channel]', (f) => [titleOf(f), cardText(f)], AGG.max, 'card');
await run('baseline watch recipe', (f) => { const x = join(tagsText(f), descRaw(f, 300)); return [cardText(f), x ? join(titleOf(f), x) : '']; });

header('(a) add-one, field alone as its own text: [card, FIELD]');
const fieldsAlone = {
  'description[0..300]': (f) => descRaw(f, 300),
  'tags (12)': (f) => tagsText(f),
  'category': cat,
  'chapters (≤300 chars)': (f) => chaptersText(f),
  'hashtags': hashtagsText,
};
for (const [name, fn] of Object.entries(fieldsAlone)) await run(`card + [${name}]`, (f) => [cardText(f), fn(f)]);

header('(a) add-one, title prepended: [card, "title. FIELD"]');
for (const [name, fn] of Object.entries(fieldsAlone)) await run(`card + [title. ${name}]`, (f) => { const x = fn(f); return [cardText(f), x ? join(titleOf(f), x) : '']; });

header('(a) add-one, folded INTO the single card text: ["title — channel. FIELD"]');
for (const [name, fn] of Object.entries(fieldsAlone)) await run(`[card. ${name}]`, (f) => [join(cardText(f), fn(f))]);

header('(b) leave-one-out from [card, "title. tags. hashtags. category. chapters. description[0..300]"]');
const parts = { tags: (f) => tagsText(f), hashtags: hashtagsText, category: cat, chapters: (f) => chaptersText(f), description: (f) => descRaw(f, 300) };
const composite = (skip) => (f) => { const x = join(...Object.entries(parts).filter(([k]) => k !== skip).map(([, fn]) => fn(f))); return [cardText(f), x ? join(titleOf(f), x) : '']; };
await run('everything', composite(null));
for (const k of Object.keys(parts)) await run(`everything − ${k}`, composite(k));
await run('everything − title (in composite)', (f) => [cardText(f), join(...Object.values(parts).map((fn) => fn(f)))]);
await run('everything, composite only (no card text)', (f) => [join(cardText(f), ...Object.values(parts).map((fn) => fn(f)))]);
