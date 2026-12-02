// Experiment 12: the definitive table. One change at a time around the recommended recipe (best.mjs), each with
// a paired bootstrap against it, plus macro-F1 at the FEED CARD's threshold (the single strictness setting).
// Run: node eval/experiments/fields/exp12-final-ablation.mjs
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { prf } from '../../lib/metrics.mjs';
import { makeScorer as bestScorer } from './best.mjs';
import { AGG, cardText, chaptersText, clean, descNoUrl, descProse, descRaw, devData, hashtagsText, header, join, paired, row, run, tagsText, titleOf } from './lab.mjs';

const pre = (prefix, ...parts) => { const x = join(...parts); return x ? join(prefix, x) : ''; };
const recipe = ({ prefix = cardText, category = true, tags = 40, hashtags = true, desc = (f) => descRaw(f, 600), chapters = 'none', merge = false } = {}) => (f) => {
  const P = prefix(f);
  const tagPart = [tagsText(f, tags), hashtags ? hashtagsText(f) : ''].filter(Boolean).join(', ');
  const chap = chapters === 'tags' ? chaptersText(f, { maxChars: 150 }) : '';
  const texts = [cardText(f), category && f.category ? `${f.category}: ${cardText(f)}` : ''];
  if (merge) texts.push(pre(P, tagPart, desc(f)));
  else texts.push(pre(P, tagPart, chap), pre(P, desc(f)));
  if (chapters === 'own') texts.push(pre(P, chaptersText(f, { maxChars: 300 })));
  return texts;
};
const handicap = (delta) => (s) => (s.length === 1 ? s[0] : Math.max(s[0], Math.max(...s.slice(1)) - delta));

function f1At(result, tau) {
  const f1s = [];
  for (const topic of devData.topics) {
    const usable = devData.videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
    for (const phrase of topic.phrasings) f1s.push(prf(usable.map((v) => result.score(v, phrase)), labels, tau).f1);
  }
  return f1s.reduce((a, b) => a + b, 0) / f1s.length;
}

header('references');
const card = await run('feed card', (f) => [cardText(f)], AGG.max, 'card');
const tauCard = card.scorer.tau;
const note = (r) => console.log(`      best threshold ${r.scorer.tau.toFixed(2)}; macroF1 at the card threshold ${tauCard.toFixed(2)}: ${(100 * f1At(r, tauCard)).toFixed(1)}%`);
const base = await row('baseline (shipping today)', makeBaselineScorer, 'watch'); note(base);
const viaBest = await row('best.mjs (through the harness contract)', bestScorer, 'watch'); note(viaBest);
const final = await run('FINAL (same recipe, rebuilt here)', recipe(), handicap(0.5)); note(final);
paired('FINAL − baseline', base, final);

const V = (name, opts = {}, agg = handicap(0.5)) => [name, recipe(opts), agg];
const variants = [
  V('− category text', { category: false }),
  V('− tags text', { tags: 0, hashtags: false }),
  V('− description text', { desc: () => '' }),
  ['card + category only', (f) => recipe()(f).slice(0, 2), handicap(0.5)],
  ['card + tags only', (f) => [recipe()(f)[0], recipe()(f)[2]], handicap(0.5)],
  ['card + description only', (f) => [recipe()(f)[0], recipe()(f)[3]], handicap(0.5)],
  V('handicap 0 (plain max)', {}, handicap(0)),
  V('handicap 0.25', {}, handicap(0.25)),
  V('handicap 0.75', {}, handicap(0.75)),
  V('mean of the texts instead of max', {}, AGG.mean),
  V('tags: first 12 only', { tags: 12 }),
  V('tags: without hashtags', { hashtags: false }),
  V('description: first 300 chars', { desc: (f) => descRaw(f, 300) }),
  V('description: first 1000 chars', { desc: (f) => descRaw(f, 1000) }),
  V('description: URLs stripped', { desc: (f) => descNoUrl(f, 600) }),
  V('description: prose lines only', { desc: (f) => descProse(f, 600) }),
  V('chapters appended to the tags text', { chapters: 'tags' }),
  V('chapters as a 5th text', { chapters: 'own' }),
  V('tags + description merged into one text', { merge: true }),
  V('prefix = title (no channel) on tags/desc', { prefix: titleOf }),
  V('no prefix on tags/desc', { prefix: () => '' }),
];
header('one change at a time (Δ = variant − FINAL, paired bootstrap over videos, 90% interval)');
for (const [name, r, agg] of variants) { const x = await run(name, r, agg); note(x); paired(name, final, x); }
