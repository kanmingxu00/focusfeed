// Experiment 5: text recipes (one composite versus several texts, field order) and how to combine per-text scores.
// Run: node eval/experiments/fields/exp5-recipes.mjs
import { fileURLToPath } from 'node:url';
import { AGG, cardText, chaptersText, descRaw, hashtagsText, header, join, run, tagsText, titleOf } from './lab.mjs';

const T = (f, ...parts) => { const x = join(...parts); return x ? join(titleOf(f), x) : ''; };
const C = (f, ...parts) => { const x = join(...parts); return x ? join(cardText(f), x) : ''; };
const tagsHash = (f, n = 40) => [tagsText(f, n), hashtagsText(f)].filter(Boolean).join(', ');

export const RECIPES = {
  'A baseline [card | T.tags12.desc300]': (f) => [cardText(f), T(f, tagsText(f), descRaw(f, 300))],
  'B [card | T.tags | T.desc600]': (f) => [cardText(f), T(f, tagsText(f, 40)), T(f, descRaw(f, 600))],
  'C [card | T.tags+hash | T.desc600 | T.chap]': (f) => [cardText(f), T(f, tagsHash(f)), T(f, descRaw(f, 600)), T(f, chaptersText(f))],
  'D [card | T.tagsAll.desc600]': (f) => [cardText(f), T(f, tagsText(f, 40), descRaw(f, 600))],
  'E [card | T.desc300.tags12]': (f) => [cardText(f), T(f, descRaw(f, 300), tagsText(f))],
  'F [card | T.tags+hash.chap | T.desc600]': (f) => [cardText(f), T(f, tagsHash(f), chaptersText(f, { maxChars: 150 })), T(f, descRaw(f, 600))],
  'G [card | C.tags+hash | C.desc600]': (f) => [cardText(f), C(f, tagsHash(f)), C(f, descRaw(f, 600))],
  'H single ["card. tags. desc300"]': (f) => [join(cardText(f), tagsText(f), descRaw(f, 300))],
  'I single ["card. tags+hash. chap. desc600"]': (f) => [join(cardText(f), tagsHash(f), chaptersText(f, { maxChars: 150 }), descRaw(f, 600))],
  'J [card | T.tags+hash | T.chap.desc600]': (f) => [cardText(f), T(f, tagsHash(f)), T(f, chaptersText(f, { maxChars: 150 }), descRaw(f, 600))],
};

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  header('recipes with the baseline aggregator (max)');
  for (const [name, r] of Object.entries(RECIPES)) await run(name, r, AGG.max);

  for (const key of ['A', 'B', 'C']) {
    const [name, r] = Object.entries(RECIPES).find(([n]) => n.startsWith(key));
    header(`aggregators on ${name}`);
    await run('max', r, AGG.max);
    await run('mean', r, AGG.mean);
    for (const w of [0.5, 0.75]) await run(`lift(${w}): card + w·max(0, best − card)`, r, AGG.lift(w));
    for (const w of [0.5, 0.75]) await run(`blend(${w}): (1−w)·card + w·best other`, r, AGG.blend(w));
    for (const w of [0.5, 0.75]) await run(`maxMean(${w}): w·max + (1−w)·mean`, r, AGG.maxMean(w));
  }
}
