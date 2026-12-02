// Broad pseudo-topics (unions of development labels): does the calibration hold one threshold for broad AND narrow topics?
import { REFERENCE_CORPUS } from '../../../../src/engine/reference-corpus.ts';
import { makeBaselineScorer } from '../../../lib/baseline.mjs';
import { E, dot } from '../../../lib/embed.mjs';
import { averagePrecision, prf } from '../../../lib/metrics.mjs';
import { makeScorerWith, PARAMS } from '../final.mjs';
import { data, KB, meanOf, p1 } from './kit.mjs';

const BROAD = [['music', ['piano-performance', 'guitar']], ['sports', ['basketball']], ['language learning', ['learn-chinese', 'learn-spanish']], ['finance', ['personal-finance', 'crypto']], ['food', ['cooking', 'mukbang']], ['technology', ['system-design', 'programming', 'tech-news']], ['money', ['personal-finance', 'crypto']], ['languages', ['learn-chinese', 'learn-spanish']], ['tech', ['system-design', 'programming', 'tech-news']], ['musical instruments', ['piano-performance', 'guitar']]];
const phrases = BROAD.map((b) => b[0]);
const VARS = [
  ['final (local scaling), tau 2.75', (tier) => makeScorerWith({})({ videos: data.videos, phrases, tier, channels: data.channels, kb: KB }), 2.75],
  ['final with z-score calibration, tau 2.75', (tier) => makeScorerWith({ calibration: 'z' })({ videos: data.videos, phrases, tier, channels: data.channels, kb: KB }), 2.75],
  ['shipping baseline, tau 2.67/2.80', (tier) => makeBaselineScorer({ videos: data.videos, phrases, tier, channels: data.channels }), null],
];
for (const tier of ['card', 'watch']) {
  console.log(`\n== ${tier}: per broad topic AP / F1 at the variant's own default threshold / best possible F1 and its threshold`);
  for (const [name, mk, tau0] of VARS) {
    const sc = await mk(tier);
    const tau = tau0 ?? (tier === 'card' ? 2.67 : 2.8);
    const cells = [], aps = [], f1s = [], bests = [], taus = [];
    for (const [phrase, keys] of BROAD) {
      const lab = (v) => { const ls = keys.map((k) => v.labels?.[k] ?? 'no'); return ls.includes('yes') ? 'yes' : ls.includes('borderline') ? 'borderline' : 'no'; };
      const usable = data.videos.filter((v) => lab(v) !== 'borderline');
      const labels = usable.map((v) => lab(v) === 'yes');
      const s = usable.map((v) => sc(v, phrase));
      let best = { f1: -1, t: 0 };
      for (const t of [...new Set(s)]) { const f = prf(s, labels, t).f1; if (f > best.f1) best = { f1: f, t }; }
      aps.push(averagePrecision(s, labels)); f1s.push(prf(s, labels, tau).f1); bests.push(best.f1); taus.push(best.t - tau);
      cells.push(`${phrase.slice(0, 9)} ${p1(prf(s, labels, tau).f1)}(${(best.t - tau).toFixed(1)})`);
    }
    console.log(`${name.padEnd(42)} AP ${p1(meanOf(aps))} F1@tau ${p1(meanOf(f1s))} bestF1 ${p1(meanOf(bests))} mean(tau*−tau) ${meanOf(taus).toFixed(2)} | ${cells.join(' ')}`);
  }
}
const ref = REFERENCE_CORPUS.map((t) => E(t));
const ceil = (text) => { const s = ref.map((r) => dot(E(text), r)).sort((x, y) => y - x); return (s[0] + s[1] + s[2]) / 3; };
console.log('\nceilings: ' + [...phrases, ...data.topics.map((t) => t.phrasings[0])].map((p) => `${p} ${ceil(p).toFixed(2)}`).join(' | '));
