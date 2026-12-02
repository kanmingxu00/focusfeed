// Embedding budget and text lengths of the recommended recipe.
import { join } from 'node:path';
import { ROOT } from '../../../lib/embed.mjs';
import { fieldsFor } from '../../../lib/data.mjs';
import { data, textsFor } from './vlib.mjs';
const { env, AutoTokenizer } = await import('@huggingface/transformers');
env.allowRemoteModels = false; env.localModelPath = join(ROOT, 'public/models/');
const tok = await AutoTokenizer.from_pretrained('Xenova/all-MiniLM-L6-v2');
const q = (xs, p) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))];
const names = ['card', 'cat', 'tags40', 'desc600', 'base2'];
const lens = Object.fromEntries(names.map((n) => [n, []]));
const counts = []; const tagCounts = []; const totalPieces = [], basePieces = [];
for (const v of data.videos) {
  const f = fieldsFor(v, 'watch', data.channels); const t = textsFor(f);
  let c = 0, tot = 0;
  for (const n of names) { if (!t[n]) continue; const len = tok(t[n], { truncation: false }).input_ids.dims[1]; lens[n].push(len); if (n !== 'base2') { c++; tot += Math.min(len, 512); } }
  counts.push(c); tagCounts.push((f.tags ?? []).length); totalPieces.push(tot);
  basePieces.push(lens.card.at(-1) + (t.base2 ? lens.base2.at(-1) : 0));
}
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
console.log('texts per watch page: mean', mean(counts).toFixed(2), 'max', Math.max(...counts));
console.log('tags per video: median', q(tagCounts, 0.5), 'p95', q(tagCounts, 0.95), 'max', Math.max(...tagCounts));
for (const n of names) console.log(`${n.padEnd(8)} word pieces: n ${lens[n].length}  median ${q(lens[n], 0.5)}  p95 ${q(lens[n], 0.95)}  max ${Math.max(...lens[n])}  >256: ${lens[n].filter((x) => x > 256).length}`);
console.log('total word pieces per watch page: recommended median', q(totalPieces, 0.5), 'mean', mean(totalPieces).toFixed(0), '| baseline median', q(basePieces, 0.5), 'mean', mean(basePieces).toFixed(0));
