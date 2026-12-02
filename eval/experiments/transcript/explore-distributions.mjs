// How do transcript scores compare with watch-page scores on the baseline's z-scale?
// (Labels are used here for measurement only — never inside a scorer.)
import { loadSplit } from '../../lib/run.mjs';
import { mean, stddev } from '../../lib/embed.mjs';
import { buildBase, pool, transcriptTexts } from './common.mjs';

const data = loadSplit('dev');
const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
const reps = {
  'first500': { chars: 500, chunk: 0 },
  'first1000': { chars: 1000, chunk: 0 },
  'chunks600x5 max': { chars: 3000, chunk: 600, pool: 'max' },
  'chunks600x5 mean': { chars: 3000, chunk: 600, pool: 'mean' },
  'title+chunks600x5 max': { chars: 3000, chunk: 600, pool: 'max', prefix: 'title' },
};
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
for (const [name, rep] of Object.entries(reps)) {
  const base = await buildBase({ ...data, phrases, tier: 'watch+transcript' }, (f) => transcriptTexts(f, rep));
  const rows = { pos: { w: [], t: [] }, neg: { w: [], t: [] } };
  for (const topic of data.topics) for (const phrase of topic.phrasings) for (const v of data.videos) {
    const label = v.labels?.[topic.key] ?? 'no';
    if (label === 'borderline') continue;
    const t = pool(base.extra(v).map((x) => base.text(x, phrase)), rep.pool ?? 'max');
    if (t === null) continue;
    const bucket = rows[label === 'yes' ? 'pos' : 'neg'];
    bucket.w.push(base.watch(v, phrase)); bucket.t.push(t);
  }
  const line = (k, xs) => `${k} mean ${mean(xs).toFixed(2)} sd ${stddev(xs).toFixed(2)} | q10 ${q(xs, 0.1).toFixed(2)} q50 ${q(xs, 0.5).toFixed(2)} q90 ${q(xs, 0.9).toFixed(2)} q99 ${q(xs, 0.99).toFixed(2)}`;
  console.log(`\n${name}  (pairs with a transcript: ${rows.pos.w.length} positive, ${rows.neg.w.length} negative)`);
  console.log('  positives  ' + line('watch', rows.pos.w));
  console.log('  positives  ' + line('trans', rows.pos.t));
  console.log('  negatives  ' + line('watch', rows.neg.w));
  console.log('  negatives  ' + line('trans', rows.neg.t));
  const win = rows.pos.t.filter((t, i) => t > rows.pos.w[i]).length / rows.pos.t.length;
  const winNeg = rows.neg.t.filter((t, i) => t > rows.neg.w[i]).length / rows.neg.t.length;
  console.log(`  transcript beats watch on ${(win * 100).toFixed(0)}% of positives and ${(winNeg * 100).toFixed(0)}% of negatives`);
}
