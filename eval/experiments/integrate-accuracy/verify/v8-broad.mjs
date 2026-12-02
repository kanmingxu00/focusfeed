// Broad topics (unions of development labels, measurement only): pipeline at 3.5 against the shipping scorer at its own threshold.
import { makeBaselineScorer } from '../../../lib/baseline.mjs';
import { makeScorer, makeScorerWith, PARAMS } from '../final.mjs';
import { averagePrecision, prf } from '../../../lib/metrics.mjs';
import { ctx, data, mean, p1 } from './vkit.mjs';
const BROAD = [
  { phrases: ['music', 'music performances', 'musicians'], keys: ['piano-performance', 'guitar'] },
  { phrases: ['sports', 'sports highlights'], keys: ['basketball'] },
  { phrases: ['language learning', 'learning languages', 'foreign languages'], keys: ['learn-chinese', 'learn-spanish'] },
  { phrases: ['technology', 'software', 'tech'], keys: ['system-design', 'programming', 'tech-news'] },
  { phrases: ['finance', 'money', 'finance and investing'], keys: ['personal-finance', 'crypto'] },
  { phrases: ['food', 'food videos', 'eating and cooking'], keys: ['cooking', 'mukbang'] },
  { phrases: ['education', 'educational videos'], keys: ['system-design', 'programming', 'learn-chinese', 'learn-spanish', 'personal-finance'] },
];
const phrases = BROAD.flatMap((b) => b.phrases);
const evalOn = (score, tau) => BROAD.map((b) => {
  const usable = data.videos.filter((v) => !b.keys.some((k) => v.labels?.[k] === 'borderline') || b.keys.some((k) => v.labels?.[k] === 'yes'));
  const labels = usable.map((v) => b.keys.some((k) => v.labels?.[k] === 'yes'));
  const per = b.phrases.map((p) => { const s = usable.map((v) => score(v, p)); return { ap: averagePrecision(s, labels), ...prf(s, labels, tau) }; });
  return { ap: mean(per.map((x) => x.ap)), f1: mean(per.map((x) => x.f1)), p: mean(per.map((x) => x.precision)), r: mean(per.map((x) => x.recall)) };
});
const rows = [];
for (const [name, make, tier, tau] of [['baseline card @2.68', makeBaselineScorer, 'card', 2.68], ['pipeline card @3.5', makeScorer, 'card', 3.5], ['pipeline card+channel @3.5', makeScorer, 'card+channel', 3.5], ['baseline watch @2.68', makeBaselineScorer, 'watch', 2.68], ['pipeline watch @3.5', makeScorer, 'watch', 3.5], ['pipeline watch+transcript @3.5', makeScorer, 'watch+transcript', 3.5], ['pipeline watch @3.0', makeScorerWith({ tau: 3.0 }), 'watch', 3.0], ['pipeline watch+transcript @3.0', makeScorerWith({ tau: 3.0 }), 'watch+transcript', 3.0]]) {
  const s = await make({ ...ctx(tier), phrases }); const r = evalOn(s, tau);
  console.log(`${name.padEnd(32)} mean AP ${p1(mean(r.map((x) => x.ap)))} F1 ${p1(mean(r.map((x) => x.f1)))} precision ${p1(mean(r.map((x) => x.p)))} recall ${p1(mean(r.map((x) => x.r)))} | recall per broad topic: ${BROAD.map((b, i) => `${b.phrases[0]} ${p1(r[i].r, 4)}`).join(', ')}`);
}
