// Experiment 10: final candidates, and whether one threshold can serve both the feed card and the watch page.
// A max over more texts drifts upward, so the watch page's best threshold is higher than the card's. `delta` is a
// fixed handicap on the watch-only texts: score = max(card, max(extras) − delta).
// Run: node eval/experiments/fields/exp10-final.mjs
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { prf } from '../../lib/metrics.mjs';
import { AGG, cardText, descRaw, devData, hashtagsText, header, join, paired, row, run, tagsText } from './lab.mjs';

const tagsHash = (f) => [tagsText(f, 40), hashtagsText(f)].filter(Boolean).join(', ');
const pre = (prefix, ...parts) => { const x = join(...parts); return x ? join(prefix, x) : ''; };
const catCard = (f) => (f.category ? `${f.category}: ${cardText(f)}` : '');
const F3 = (f) => [catCard(f) || cardText(f), pre(cardText(f), tagsHash(f)), pre(cardText(f), descRaw(f, 600))];
const F4 = (f) => [cardText(f), catCard(f), pre(cardText(f), tagsHash(f)), pre(cardText(f), descRaw(f, 600))];
const handicap = (delta) => (s) => (s.length === 1 ? s[0] : Math.max(s[0], Math.max(...s.slice(1)) - delta));

function f1At(result, tau) {
  const { videos, topics } = devData; const f1s = [];
  for (const topic of topics) {
    const usable = videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
    for (const phrase of topic.phrasings) f1s.push(prf(usable.map((v) => result.score(v, phrase)), labels, tau).f1);
  }
  return f1s.reduce((a, b) => a + b, 0) / f1s.length;
}

header('final candidates');
const card = await run('card tier (same for every recipe)', (f) => [cardText(f)], AGG.max, 'card');
const base = await row('harness baseline', makeBaselineScorer, 'watch');
const r3 = await run('F3 [cat:card | C.tags | C.desc600]', F3);
const r4 = await run('F4 [card | cat:card | C.tags | C.desc600]', F4);
paired('F3 − baseline', base, r3);
paired('F4 − baseline', base, r4);
paired('F4 − F3', r3, r4);

header('one threshold for both tiers? F4 with a handicap on the watch-only texts');
const tauCard = card.scorer.tau;
console.log(`  card tier best threshold ${tauCard.toFixed(2)}; baseline watch best ${base.scorer.tau.toFixed(2)} (macroF1 at the card threshold: ${(100 * f1At(base, tauCard)).toFixed(1)}% vs ${(100 * base.scorer.macroF1).toFixed(1)}% at its own)`);
for (const delta of [0, 0.25, 0.5, 0.75, 1]) {
  const r = await run(`F4, delta = ${delta}`, F4, handicap(delta));
  console.log(`      own best threshold ${r.scorer.tau.toFixed(2)}; macroF1 at the CARD threshold ${tauCard.toFixed(2)}: ${(100 * f1At(r, tauCard)).toFixed(1)}%`);
}
