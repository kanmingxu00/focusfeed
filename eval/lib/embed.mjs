/**
 * Cached embeddings for experiments, using the exact model the extension ships.
 *
 * The cache is a set of append-only shards in eval/cache. Every process reads all
 * shards and appends only to its own, so many experiments can run at once.
 */
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const CACHE_DIR = join(ROOT, 'eval/cache');
export const DIMS = 384;
const BYTES = DIMS * 4;

const keyOf = (text) => createHash('sha1').update(text).digest('hex');
const memory = new Map();
let shardsLoaded = false;
let shardPath = null;
let extractor = null;

function loadShards() {
  if (shardsLoaded) return;
  shardsLoaded = true;
  mkdirSync(CACHE_DIR, { recursive: true });
  for (const file of readdirSync(CACHE_DIR).filter((f) => f.endsWith('.keys'))) {
    const binPath = join(CACHE_DIR, file.replace(/\.keys$/, '.bin'));
    if (!existsSync(binPath)) continue;
    const keys = readFileSync(join(CACHE_DIR, file), 'utf8').split('\n').filter(Boolean);
    const buf = readFileSync(binPath);
    const count = Math.min(keys.length, Math.floor(buf.byteLength / BYTES));
    const aligned = buf.buffer.slice(buf.byteOffset, buf.byteOffset + count * BYTES);
    const all = new Float32Array(aligned);
    for (let i = 0; i < count; i++) memory.set(keys[i], all.subarray(i * DIMS, (i + 1) * DIMS));
  }
}

async function model() {
  if (!extractor) {
    const { env, pipeline } = await import('@huggingface/transformers');
    env.allowRemoteModels = false;
    env.localModelPath = join(ROOT, 'public/models/');
    extractor = pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', { dtype: 'q8' });
  }
  return extractor;
}

/** Embeds (and caches) every text. Returns nothing; read vectors with E(). Empty strings are ignored. */
export async function embedAll(texts) {
  loadShards();
  const missing = [...new Set(texts)].filter((t) => typeof t === 'string' && t.trim() && !memory.has(keyOf(t)));
  if (missing.length === 0) return;
  missing.sort((a, b) => a.length - b.length); // similar lengths per batch → less padding
  const run = await model();
  shardPath ??= join(CACHE_DIR, `shard-${process.pid}-${Date.now().toString(36)}`);
  for (let i = 0; i < missing.length; i += 32) {
    const batch = missing.slice(i, i + 32);
    const output = await run(batch, { pooling: 'mean', normalize: true });
    const data = output.data;
    batch.forEach((text, j) => {
      const vector = Float32Array.from(data.subarray(j * DIMS, (j + 1) * DIMS));
      const key = keyOf(text);
      memory.set(key, vector);
      // vector first, key second: a crash can never leave a key without its vector
      appendFileSync(`${shardPath}.bin`, Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength));
      appendFileSync(`${shardPath}.keys`, `${key}\n`);
    });
  }
}

/** The (L2-normalised) embedding of a text that was passed to embedAll(). Returns null for empty text. */
export function E(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  const vector = memory.get(keyOf(text));
  if (!vector) throw new Error(`Not embedded yet (call embedAll first): ${text.slice(0, 60)}`);
  return vector;
}

export function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/** L2-normalised mean of vectors (a centroid). */
export function centroid(vectors) {
  const out = new Float32Array(DIMS);
  if (vectors.length === 0) return null;
  for (const v of vectors) for (let i = 0; i < DIMS; i++) out[i] += v[i];
  let norm = 0;
  for (let i = 0; i < DIMS; i++) norm += out[i] * out[i];
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < DIMS; i++) out[i] /= norm;
  return out;
}

export const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
export const stddev = (xs, mu = mean(xs)) => (xs.length ? Math.sqrt(xs.reduce((a, x) => a + (x - mu) ** 2, 0) / xs.length) : 0);
