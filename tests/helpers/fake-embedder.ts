import type { Embedder } from '@/engine/types';

/**
 * Deterministic toy embedder: a normalised bag-of-words over a hashed
 * vocabulary. Texts sharing words are similar. Good enough to test
 * orchestration without loading a model.
 */
export class FakeEmbedder implements Embedder {
  calls: string[][] = [];

  constructor(private readonly dims = 64) {}

  async embed(texts: string[]): Promise<Float32Array[]> {
    this.calls.push([...texts]);
    return texts.map((text) => {
      const v = new Float32Array(this.dims);
      for (const word of text.toLowerCase().match(/[a-z]+/g) ?? []) {
        let h = 7;
        for (const ch of word) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
        v[h % this.dims]! += 1;
      }
      const norm = Math.hypot(...v) || 1;
      return v.map((x) => x / norm);
    });
  }

  get textCount(): number {
    return this.calls.reduce((n, c) => n + c.length, 0);
  }
}
