// Lab 16: broad pseudo-topics (unions of development labels) — threshold and transcript settings. Measurement only.
import { makeScorerWith } from './final.mjs';
import { prf } from '../../lib/metrics.mjs';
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
async function f1Of(tier, overrides, sw = {}) {
  const score = await makeScorerWith(overrides, sw)({ videos: data.videos, phrases, tier, channels: data.channels, kb: data.kb });
  const rows = BROAD.map((b) => {
    const labels = data.videos.map((v) => b.keys.some((k) => v.labels?.[k] === 'yes'));
    const per = b.phrases.map((p) => prf(data.videos.map((v) => score(v, p)), labels, overrides.tau ?? 3.5));
    return { f1: meanOf(per.map((x) => x.f1)), p: meanOf(per.map((x) => x.precision)), r: meanOf(per.map((x) => x.recall)) };
  });
  return `${f1(meanOf(rows.map((x) => x.f1)))} (P ${f1(meanOf(rows.map((x) => x.p)), 4)} R ${f1(meanOf(rows.map((x) => x.r)), 4)})`;
}
console.log('tau    card                     card+channel             watch                    watch+transcript');
for (const tau of [3.0, 3.2, 3.3, 3.4, 3.5, 3.6]) {
  const cells = []; for (const tier of ['card', 'card+channel', 'watch', 'watch+transcript']) cells.push(await f1Of(tier, { tau }));
  console.log(`${tau.toFixed(1)}   ${cells.join('   ')}`);
}
console.log('\nwatch+transcript at tau 3.5, transcript settings (off = watch):');
console.log(`  off                      ${await f1Of('watch', {})}`);
for (const beta of [0.25, 0.5]) for (const neutral of [2.8, 3.0, 3.2, 3.5]) console.log(`  beta ${beta} neutral ${neutral}`.padEnd(27) + await f1Of('watch+transcript', { TRANSCRIPT_WEIGHT: beta, TRANSCRIPT_NEUTRAL: neutral }));
