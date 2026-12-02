import type { VectorCache } from './types';

/** In-memory VectorCache. Used in tests and as a fallback when IndexedDB is unavailable. */
export class MemoryVectorCache implements VectorCache {
  readonly store = new Map<string, Float32Array>();

  async getMany(keys: string[]): Promise<(Float32Array | undefined)[]> {
    return keys.map((k) => this.store.get(k));
  }

  async putMany(entries: { key: string; vector: Float32Array }[]): Promise<void> {
    for (const e of entries) this.store.set(e.key, e.vector);
  }

  async clear(): Promise<void> {
    this.store.clear();
  }
}
