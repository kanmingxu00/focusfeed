/**
 * Packages the topic knowledge base for the extension.
 *
 *   kb/kb.json  →  public/kb/topics.json   names, aliases and related terms of ~1,500 topics
 *                  public/kb/names.i8      one embedding per topic name, 8 bits per dimension
 *
 * The name vectors let the classifier ask "which topics is this text near?" without embedding
 * 1,500 names in the browser on first run. They are computed here with the same model the
 * extension ships. Skipped when the outputs are newer than the input.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'kb/kb.json');
const outDir = join(root, 'public/kb');
const topicsPath = join(outDir, 'topics.json');
const namesPath = join(outDir, 'names.i8');
const DIMS = 384;

const fresh = (p) => existsSync(p) && statSync(p).mtimeMs >= Math.max(statSync(source).mtimeMs, statSync(fileURLToPath(import.meta.url)).mtimeMs);
if (fresh(topicsPath) && fresh(namesPath) && !process.argv.includes('--force')) {
  console.log('[kb] up to date -> public/kb');
  process.exit(0);
}

const kb = JSON.parse(readFileSync(source, 'utf8'));
const { env, pipeline } = await import('@huggingface/transformers');
env.allowRemoteModels = false;
env.localModelPath = join(root, 'public/models/');
const extractor = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', { dtype: 'q8' });

const vectors = new Float32Array(kb.length * DIMS);
for (let i = 0; i < kb.length; i += 64) {
  const batch = kb.slice(i, i + 64).map((e) => e.name);
  const output = await extractor(batch, { pooling: 'mean', normalize: true });
  vectors.set(output.data, i * DIMS);
}

// One scale per vector: each name keeps the full 8-bit range, which matches float32 crowd values far more
// closely than one global scale (a scale per vector moved no decision on the evaluation corpus).
const scales = new Array(kb.length);
const packed = new Int8Array(vectors.length);
for (let t = 0; t < kb.length; t++) {
  let maxAbs = 0;
  for (let i = t * DIMS; i < (t + 1) * DIMS; i++) maxAbs = Math.max(maxAbs, Math.abs(vectors[i]));
  const scale = Number((maxAbs / 127 || 1).toPrecision(7));
  scales[t] = scale;
  for (let i = t * DIMS; i < (t + 1) * DIMS; i++) packed[i] = Math.round(vectors[i] / scale);
}

mkdirSync(outDir, { recursive: true });
writeFileSync(namesPath, Buffer.from(packed.buffer));
writeFileSync(
  topicsPath,
  JSON.stringify({
    version: 2,
    dims: DIMS,
    nameScales: scales,
    topics: kb.map((e) => ({ name: e.name, aliases: e.aliases, terms: e.terms })),
  }),
);
const kbBytes = statSync(topicsPath).size + statSync(namesPath).size;
console.log(`[kb] ${kb.length} topics -> public/kb (${(kbBytes / 1024).toFixed(0)} KB)`);
