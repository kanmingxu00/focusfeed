import type { Embedder } from '@/engine/types';
import { E, embedAll } from '../../eval/lib/embed.mjs';

/**
 * The shipped model (through onnxruntime-node) with the evaluation harness's on-disk cache,
 * so corpus-wide tests do not re-embed tens of thousands of texts on every run.
 */
export class CachedNodeEmbedder implements Embedder {
  texts = 0;

  async embed(texts: string[]): Promise<Float32Array[]> {
    this.texts += texts.length;
    await embedAll(texts);
    return texts.map((text) => {
      const vector = E(text);
      if (!vector) throw new Error('Cannot embed empty text');
      return vector;
    });
  }
}
