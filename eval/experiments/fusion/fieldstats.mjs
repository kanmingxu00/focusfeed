// Label-free null statistics of every field's score (mean, sd over video × topic pairs), measured against a cohort
// of knowledge-base topics that are NOT the evaluation topics. Used to decide whether fields need to be put on the
// title's scale before fusion, and to derive the shipped constants.
import { loadKB } from '../../lib/run.mjs';
import { data } from './evalx.mjs';
import { buildEvidence, avg, max, topk } from './lib.mjs';

const kb = loadKB();
const evalPhrases = new Set(data.topics.flatMap((t) => t.phrasings).map((s) => s.toLowerCase()));
const cohort = kb.filter((_, i) => i % 25 === 7).map((e) => e.name).filter((n) => !evalPhrases.has(n.toLowerCase()));
const tier = process.argv[2] ?? 'watch+all';
const half = process.argv[3]; // optional: 'a' or 'b' → only every other video (stability check)
const videos = data.videos.filter((_, i) => !half || (i % 2 === 0) === (half === 'a'));
const B = await buildEvidence({ videos, phrases: cohort, tier, channels: data.channels });
const AGGS = { first: (xs) => xs[0], max, mean: avg, top2: (xs) => avg(topk(xs, 2)), top3: (xs) => avg(topk(xs, 3)) };
const fields = ['title', 'comp', 'desc', 'tags', 'chapters', 'hashtags', 'category', 'comments', 'channel', 'transcript'];
console.log(`cohort: ${cohort.length} KB topics × ${videos.length} videos (${tier}${half ? ', half ' + half : ''})`);
console.log('field       agg     mean     sd     p50    p90');
const out = {};
for (const f of fields) for (const [an, agg] of Object.entries(AGGS)) {
  const multi = ['desc', 'comments', 'channel', 'transcript'].includes(f);
  if (!multi && an !== 'first') continue;
  const xs = [];
  for (const v of videos) for (const p of cohort) { const ev = B.evidence(v, p); if (ev[f]?.length) xs.push(agg(ev[f])); }
  if (!xs.length) continue;
  xs.sort((a, b) => a - b);
  const m = avg(xs), sd = Math.sqrt(avg(xs.map((x) => (x - m) ** 2)));
  out[`${f}.${an}`] = { mean: +m.toFixed(2), sd: +sd.toFixed(2) };
  console.log(`${f.padEnd(11)} ${an.padEnd(6)} ${m.toFixed(2).padStart(6)} ${sd.toFixed(2).padStart(6)} ${xs[Math.floor(xs.length / 2)].toFixed(2).padStart(7)} ${xs[Math.floor(xs.length * 0.9)].toFixed(2).padStart(6)}`);
}
console.log(JSON.stringify(out));
