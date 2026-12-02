// Where does the shipped model actually truncate? Change the tail of a long text after N words and see if the vector moves.
// Also: how different is the same text embedded alone versus in a batch with a much longer text (padding + q8)?
import { join } from 'node:path';
import { ROOT, dot } from '../../../lib/embed.mjs';
const { env, pipeline } = await import('@huggingface/transformers');
env.allowRemoteModels = false; env.localModelPath = join(ROOT, 'public/models/');
const run = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', { dtype: 'q8' });
const emb = async (texts) => { const o = await run(texts, { pooling: 'mean', normalize: true }); return texts.map((_, j) => Float32Array.from(o.data.subarray(j * 384, (j + 1) * 384))); };
const words = (n, w) => Array.from({ length: n }, () => w).join(' ');
for (const n of [100, 120, 135, 200, 250, 270, 400, 505, 520, 700]) {
  const a = `${words(n, 'piano')} guitar lesson tutorial`;
  const b = `${words(n, 'piano')} bitcoin trading crypto`;
  const [[va], [vb]] = [await emb([a]), await emb([b])];
  console.log(`tail changed after ${String(n).padStart(3)} words: cosine ${dot(va, vb).toFixed(4)}`);
}
const short = 'Rust in 100 Seconds — Fireship';
const long = words(300, 'cooking recipe');
const [alone] = await emb([short]);
const [batched] = await emb([short, long]);
const [batchedShort] = await emb([short, 'System design interview — ByteByteGo']);
console.log('same text alone vs batched with a long text :', dot(alone, batched).toFixed(5));
console.log('same text alone vs batched with a short text:', dot(alone, batchedShort).toFixed(5));
