// Does the transcript discriminate where it matters — on close calls? Threshold-free (AUC) so it is less noisy than F1.
// Labels are used for measurement only.
import { loadSplit } from '../../lib/run.mjs';
import { buildBase, pool, transcriptTexts } from './common.mjs';

const data = loadSplit('dev');
const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
const TAU0 = 2.8; // the baseline's best global threshold on the watch tier

export async function pairsFor(rep) {
  const base = await buildBase({ ...data, phrases, tier: 'watch+transcript' }, (f) => transcriptTexts(f, rep));
  const pairs = [];
  for (const topic of data.topics) for (const phrase of topic.phrasings) for (const v of data.videos) {
    const label = v.labels?.[topic.key] ?? 'no';
    if (label === 'borderline') continue;
    const t = rep.pool === 'centroid' ? base.extraCentroid(v, phrase) : pool(base.extra(v).map((x) => base.text(x, phrase)), rep.pool ?? 'max');
    pairs.push({ topic: topic.key, phrase, video: v, y: label === 'yes', w: base.watch(v, phrase), t });
  }
  return pairs;
}

export function auc(pairs, f) {
  const pos = pairs.filter((p) => p.y).map(f), neg = pairs.filter((p) => !p.y).map(f);
  if (!pos.length || !neg.length) return NaN;
  let wins = 0;
  for (const a of pos) for (const b of neg) wins += a > b ? 1 : a === b ? 0.5 : 0;
  return wins / (pos.length * neg.length);
}

if (process.argv[1].endsWith('band.mjs')) {
  const reps = {
    'one text, first 1000': { chars: 1000, chunk: 0 },
    'one text, first 3000 (truncated ~2600)': { chars: 3000, chunk: 0 },
    'chunks 600 x1, max': { chars: 600, chunk: 600 },
    'chunks 600 x2, max': { chars: 1200, chunk: 600 },
    'chunks 600 x5, max': { chars: 3000, chunk: 600 },
    'chunks 600 x5, top-2': { chars: 3000, chunk: 600, pool: 'top2' },
    'chunks 600 x5, mean': { chars: 3000, chunk: 600, pool: 'mean' },
    'chunks 600 x5, centroid': { chars: 3000, chunk: 600, pool: 'centroid' },
    'chunks 600 x10, top-3': { chars: 6000, chunk: 600, pool: 'top3' },
    'chunks 600 x10, mean': { chars: 6000, chunk: 600, pool: 'mean' },
    'chunks 600 x10, centroid': { chars: 6000, chunk: 600, pool: 'centroid' },
    'title + chunks 600 x5, max': { chars: 3000, chunk: 600, prefix: 'title' },
    'title + chunks 600 x5, mean': { chars: 3000, chunk: 600, prefix: 'title', pool: 'mean' },
  };
  const f = (x) => (x * 100).toFixed(1).padStart(5);
  console.log('AUC of: watch score w | transcript score t | 0.75w+0.25t | 0.5w+0.5t      (pairs that have a transcript)');
  console.log(`${'representation'.padEnd(40)} ${'all pairs'.padEnd(26)} ${'|w-2.8|<1'.padEnd(34)} ${'|w-2.8|<1.5'.padEnd(34)}`);
  for (const [name, rep] of Object.entries(reps)) {
    const pairs = (await pairsFor(rep)).filter((p) => p.t !== null);
    const cells = [Infinity, 1, 1.5].map((b) => {
      const sub = pairs.filter((p) => Math.abs(p.w - TAU0) < b);
      const n = b === Infinity ? '' : `(${sub.filter((p) => p.y).length}+/${sub.filter((p) => !p.y).length}-) `;
      return `${n}${f(auc(sub, (p) => p.w))} ${f(auc(sub, (p) => p.t))} ${f(auc(sub, (p) => 0.75 * p.w + 0.25 * p.t))} ${f(auc(sub, (p) => 0.5 * p.w + 0.5 * p.t))}`;
    });
    console.log(`${name.padEnd(40)} ${cells[0].padEnd(26)} ${cells[1].padEnd(34)} ${cells[2].padEnd(34)}`);
  }
}
