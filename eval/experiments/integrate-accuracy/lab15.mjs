// Lab 15: is the category text worth its embedding? Broad pseudo-topics = unions of development labels (measurement only).
import { makeScorerWith, PARAMS } from './final.mjs';
import { averagePrecision, prf } from '../../lib/metrics.mjs';
import { devData, f1, meanOf } from './evalkit.mjs';
const data = devData();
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
for (const tier of ['watch', 'watch+transcript']) {
  const variants = { 'four texts': makeScorerWith(), 'no category': makeScorerWith({}, { drop: ['category'] }) };
  const out = {};
  for (const [name, make] of Object.entries(variants)) {
    const score = await make({ videos: data.videos, phrases, tier, channels: data.channels, kb: data.kb });
    out[name] = BROAD.map((b) => {
      const usable = data.videos.filter((v) => !b.keys.some((k) => v.labels?.[k] === 'borderline') || b.keys.some((k) => v.labels?.[k] === 'yes'));
      const labels = usable.map((v) => b.keys.some((k) => v.labels?.[k] === 'yes'));
      const per = b.phrases.map((p) => { const s = usable.map((v) => score(v, p)); return { ap: averagePrecision(s, labels), ...prf(s, labels, PARAMS.tau) }; });
      return { ap: meanOf(per.map((x) => x.ap)), f1: meanOf(per.map((x) => x.f1)), p: meanOf(per.map((x) => x.precision)), r: meanOf(per.map((x) => x.recall)), source: b.phrases.map((p) => score.models.get(p).source).join(',') };
    });
  }
  console.log(`\n${tier}: broad pseudo-topic            AP four/none   F1@tau four/none   recall four/none   sources`);
  BROAD.forEach((b, i) => console.log(`  ${b.phrases[0].padEnd(28)} ${f1(out['four texts'][i].ap)} ${f1(out['no category'][i].ap)}   ${f1(out['four texts'][i].f1)} ${f1(out['no category'][i].f1)}   ${f1(out['four texts'][i].r)} ${f1(out['no category'][i].r)}   ${out['four texts'][i].source}`));
  console.log(`  ${'mean'.padEnd(28)} ${f1(meanOf(out['four texts'].map((x) => x.ap)))} ${f1(meanOf(out['no category'].map((x) => x.ap)))}   ${f1(meanOf(out['four texts'].map((x) => x.f1)))} ${f1(meanOf(out['no category'].map((x) => x.f1)))}   ${f1(meanOf(out['four texts'].map((x) => x.r)))} ${f1(meanOf(out['no category'].map((x) => x.r)))}`);
}
