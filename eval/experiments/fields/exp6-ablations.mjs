// Experiment 6: one change at a time around the candidate recipe, with paired bootstrap intervals.
//   core = [ "title — channel" | "P. all tags, hashtags" | "P. description[0..600]" ]   (P = "title — channel"), max
// Run: node eval/experiments/fields/exp6-ablations.mjs
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { AGG, cardText, chaptersText, clean, descNoUrl, descProse, descRaw, hashtagsText, header, join, paired, row, run, tagsText, titleOf } from './lab.mjs';

const tagsHash = (f, n = 40) => [tagsText(f, n), hashtagsText(f)].filter(Boolean).join(', ');
const pre = (prefix, ...parts) => { const x = join(...parts); return x ? (prefix ? join(prefix, x) : x) : ''; };

/** Parametrised recipe; every option has the core's value as its default. */
const recipe = ({ prefix = cardText, tags = 40, hashtags = true, desc = (f) => descRaw(f, 600), chapters = 'none', category = 'none', merge = false, extraDesc = false } = {}) => (f) => {
  const P = prefix ? prefix(f) : '';
  let tagPart = hashtags ? tagsHash(f, tags) : tagsText(f, tags);
  if (category === 'tags') tagPart = [tagPart, f.category].filter(Boolean).join(', ');
  const chap = chaptersText(f, { maxChars: 150 });
  const d = desc(f);
  const card = category === 'card' ? `${f.category}: ${cardText(f)}` : cardText(f);
  if (merge) return [card, pre(P, tagPart, chapters === 'tags' ? chap : '', d)];
  const texts = [card, pre(P, tagPart, chapters === 'tags' ? chap : ''), pre(P, chapters === 'desc' ? chap : '', d)];
  if (chapters === 'own') texts.push(pre(P, chaptersText(f, { maxChars: 300 })));
  if (extraDesc) texts.push(pre(P, clean(f.description).slice(600, 1200)));
  return texts;
};

header('references');
const base = await row('harness baseline (watch)', makeBaselineScorer, 'watch');
const core = await run('CORE [card | C.tags+hash | C.desc600]', recipe());
paired('core − baseline', base, core);

const variants = {
  'prefix = title': { prefix: titleOf },
  'prefix = none': { prefix: null },
  'tags: first 12 only': { tags: 12 },
  'tags: no hashtags': { hashtags: false },
  'desc: raw[0..300]': { desc: (f) => descRaw(f, 300) },
  'desc: raw[0..1000]': { desc: (f) => descRaw(f, 1000) },
  'desc: URLs stripped [0..600]': { desc: (f) => descNoUrl(f, 600) },
  'desc: prose lines only [0..600]': { desc: (f) => descProse(f, 600) },
  'desc: none (drop the description text)': { desc: () => '' },
  'tags: none (drop the tags text)': { tags: 0, hashtags: false },
  'chapters: appended to the tags text': { chapters: 'tags' },
  'chapters: before the description': { chapters: 'desc' },
  'chapters: own text (4th embedding)': { chapters: 'own' },
  'category: appended to the tags text': { category: 'tags' },
  'category: "Category: title — channel"': { category: 'card' },
  'merge tags+desc into ONE text (2 emb)': { merge: true },
  '+ description[600..1200] (4th embedding)': { extraDesc: true },
  '6 emb: + chapters own + desc[600..1200]': { chapters: 'own', extraDesc: true },
};
header('one change at a time (Δ lines are variant − core, paired bootstrap over videos, 90% interval)');
for (const [name, opts] of Object.entries(variants)) {
  const r = await run(name, recipe(opts));
  paired(name, core, r);
}
