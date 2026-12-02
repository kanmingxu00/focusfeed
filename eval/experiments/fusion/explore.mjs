// Diagnostics: how good is each field alone, how are its scores distributed, how correlated with the title.
import { loadSplit } from '../../lib/run.mjs';
import { evaluateScorer, pct } from '../../lib/metrics.mjs';
import { buildEvidence, max, avg } from './lib.mjs';

const data = loadSplit('dev');
const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
const tier = process.argv[2] ?? 'watch+all';
const t0 = Date.now();
const B = await buildEvidence({ videos: data.videos, phrases, tier, channels: data.channels });
console.log(`evidence built in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
// self check against the baseline implementation
let worst = 0;
for (const v of data.videos.slice(0, 40)) for (const p of phrases.slice(0, 6)) worst = Math.max(worst, Math.abs(B.selfCheck(v, p) - B.evidence(v, p).title[0]));
console.log('max |fast − scoreAgainst| on title:', worst.toExponential(2));

const fields = ['title', 'comp', 'desc', 'tdesc', 'tags', 'ttags', 'chapters', 'tchapters', 'hashtags', 'category', 'comments', 'channel', 'transcript'];
const aggs = { max, mean: avg, first: (xs) => xs[0], top3: (xs) => avg([...xs].sort((a, b) => b - a).slice(0, 3)) };
console.log('\nfield (agg)          coverage  mAP    cvF1   (alone, falling back to title when missing) | posMean negMean negSd  corr(title)');
for (const field of fields) for (const [aggName, agg] of Object.entries(aggs)) {
  const multi = ['desc', 'tdesc', 'comments', 'channel', 'transcript'].includes(field);
  if (!multi && aggName !== 'max') continue;
  const s = (v, p) => { const ev = B.evidence(v, p); return ev[field]?.length ? agg(ev[field]) : ev.title[0]; };
  const r = evaluateScorer(s, data);
  const cov = data.videos.filter((v) => B.pieces(v)[field]?.length).length / data.videos.length;
  // distribution on videos that have the field
  const pos = [], neg = [], tt = [], ff = [];
  for (const topic of data.topics) for (const p of topic.phrasings) for (const v of data.videos) {
    const ev = B.evidence(v, p); if (!ev[field]?.length) continue;
    const x = agg(ev[field]); const lab = v.labels?.[topic.key] ?? 'no';
    if (lab === 'yes') pos.push(x); else if (lab === 'no') neg.push(x);
    tt.push(ev.title[0]); ff.push(x);
  }
  const m = avg(neg), sd = Math.sqrt(avg(neg.map((x) => (x - m) ** 2)));
  const mt = avg(tt), mf = avg(ff);
  const corr = avg(tt.map((x, i) => (x - mt) * (ff[i] - mf))) / Math.sqrt(avg(tt.map((x) => (x - mt) ** 2)) * avg(ff.map((x) => (x - mf) ** 2)));
  console.log(`${(field + ' (' + aggName + ')').padEnd(20)} ${pct(cov).padStart(7)}  ${pct(r.mAP).padStart(6)} ${pct(r.cvMacroF1).padStart(6)}  | ${avg(pos).toFixed(2).padStart(6)} ${m.toFixed(2).padStart(6)} ${sd.toFixed(2).padStart(5)}  ${corr.toFixed(2)}`);
}
