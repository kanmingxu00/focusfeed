// Category text on broad pseudo-topics (unions of development labels), on the final scale; plus reference constants.
import { REFERENCE_CORPUS } from '../../../../src/engine/reference-corpus.ts';
import { E, dot, embedAll } from '../../../lib/embed.mjs';
import { averagePrecision, prf } from '../../../lib/metrics.mjs';
import { makeScorerWith, PARAMS } from '../final.mjs';
import { data, KB, meanOf, p1 } from './kit.mjs';

const BROAD = [['music', ['piano-performance', 'guitar']], ['sports', ['basketball']], ['language learning', ['learn-chinese', 'learn-spanish']], ['finance', ['personal-finance', 'crypto']], ['food', ['cooking', 'mukbang']], ['technology', ['system-design', 'programming', 'tech-news']], ['education', ['system-design', 'programming', 'learn-chinese', 'learn-spanish']], ['entertainment', ['mukbang', 'piano-performance']]];
const phrases = BROAD.map((b) => b[0]);
const build = (cfg) => makeScorerWith(cfg)({ videos: data.videos, phrases, tier: 'watch', channels: data.channels, kb: KB });
const withCat = await build({}), noCat = await build({ useCategory: false });
console.log('broad pseudo-topic        source                      AP with / without category   F1@tau with / without');
const rows = [];
for (const [phrase, keys] of BROAD) {
  const lab = (v) => { const ls = keys.map((k) => v.labels?.[k] ?? 'no'); return ls.includes('yes') ? 'yes' : ls.includes('borderline') ? 'borderline' : 'no'; };
  const usable = data.videos.filter((v) => lab(v) !== 'borderline');
  const labels = usable.map((v) => lab(v) === 'yes');
  const a = usable.map((v) => withCat(v, phrase)), b = usable.map((v) => noCat(v, phrase));
  const r = [averagePrecision(a, labels), averagePrecision(b, labels), prf(a, labels, PARAMS.tau).f1, prf(b, labels, PARAMS.tau).f1];
  rows.push(r);
  console.log(`${phrase.padEnd(25)} ${withCat.models.get(phrase).source.padEnd(27)} ${p1(r[0])} / ${p1(r[1])}                ${p1(r[2])} / ${p1(r[3])}   (${labels.filter(Boolean).length} positives)`);
}
console.log(`${'mean'.padEnd(53)} ${p1(meanOf(rows.map((r) => r[0])))} / ${p1(meanOf(rows.map((r) => r[1])))}                ${p1(meanOf(rows.map((r) => r[2])))} / ${p1(meanOf(rows.map((r) => r[3])))}`);

// reference constants
await embedAll([...REFERENCE_CORPUS, ...KB.map((e) => e.name)]);
const ref = REFERENCE_CORPUS.map((t) => E(t));
const ceil = (text) => { const s = ref.map((r) => dot(E(text), r)).sort((x, y) => y - x); return (s[0] + s[1] + s[2]) / 3; };
const cs = KB.map((e) => ceil(e.name)).sort((x, y) => x - y);
console.log(`ceiling of the ${cs.length} KB topic names: p5 ${cs[Math.floor(0.05 * cs.length)].toFixed(3)} p25 ${cs[Math.floor(0.25 * cs.length)].toFixed(3)} median ${cs[Math.floor(0.5 * cs.length)].toFixed(3)} p75 ${cs[Math.floor(0.75 * cs.length)].toFixed(3)} p95 ${cs[Math.floor(0.95 * cs.length)].toFixed(3)}`);
console.log(`crowd floor (25th percentile of the reference titles' crowd, K 40, full KB): ${withCat.crowdFloor.toFixed(4)}`);
