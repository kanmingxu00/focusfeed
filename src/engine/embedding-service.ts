import type { Embedder, VectorCache } from './types';

export interface EmbeddingRequest {
  key: string;
  text: string;
}

export interface EmbeddingServiceOptions {
  /** Maximum texts per model invocation. */
  maxBatchSize?: number;
  /** How long to wait for more requests before running a batch. */
  batchDelayMs?: number;
  /** Maximum vectors kept in the in-memory layer. */
  memoryLimit?: number;
}

interface Pending {
  text: string;
  resolve: (v: Float32Array) => void;
  reject: (e: unknown) => void;
}

/**
 * Cached, batched, de-duplicated embeddings.
 *
 *   memory → in-flight (dedupe) → persistent cache → model (batched)
 *
 * Callers ask for one key at a time; requests made within `batchDelayMs` of
 * each other are served by a single persistent-cache read and, for the misses,
 * as few model invocations as possible.
 */
export class EmbeddingService {
  private readonly memory = new Map<string, Float32Array>();
  private readonly inflight = new Map<string, Promise<Float32Array>>();
  private queue = new Map<string, Pending>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly maxBatchSize: number;
  private readonly batchDelayMs: number;
  private readonly memoryLimit: number;

  constructor(
    private readonly embedder: Embedder,
    private readonly cache: VectorCache,
    options: EmbeddingServiceOptions = {},
  ) {
    this.maxBatchSize = options.maxBatchSize ?? 32;
    this.batchDelayMs = options.batchDelayMs ?? 8;
    this.memoryLimit = options.memoryLimit ?? 4000;
  }

  get(request: EmbeddingRequest): Promise<Float32Array> {
    const cached = this.memory.get(request.key);
    if (cached) return Promise.resolve(cached);

    const existing = this.inflight.get(request.key);
    if (existing) return existing;

    const promise = new Promise<Float32Array>((resolve, reject) => {
      this.queue.set(request.key, { text: request.text, resolve, reject });
    }).finally(() => this.inflight.delete(request.key));
    this.inflight.set(request.key, promise);
    this.schedule();
    return promise;
  }

  getMany(requests: EmbeddingRequest[]): Promise<Float32Array[]> {
    return Promise.all(requests.map((r) => this.get(r)));
  }

  async clear(): Promise<void> {
    this.memory.clear();
    await this.cache.clear();
  }

  private schedule(): void {
    if (this.timer !== null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.batchDelayMs);
  }

  private async flush(): Promise<void> {
    const batch = this.queue;
    this.queue = new Map();
    const keys = [...batch.keys()];
    if (keys.length === 0) return;

    try {
      const stored = await this.cache.getMany(keys).catch(() => keys.map(() => undefined));
      const misses: string[] = [];
      keys.forEach((key, i) => {
        const vector = stored[i];
        if (vector) this.settle(key, batch.get(key)!, vector);
        else misses.push(key);
      });

      for (let i = 0; i < misses.length; i += this.maxBatchSize) {
        const chunk = misses.slice(i, i + this.maxBatchSize);
        const vectors = await this.embedder.embed(chunk.map((key) => batch.get(key)!.text));
        chunk.forEach((key, j) => this.settle(key, batch.get(key)!, vectors[j]!));
        // Persistence is best-effort: a failed write must not fail classification.
        void this.cache.putMany(chunk.map((key, j) => ({ key, vector: vectors[j]! }))).catch(() => {});
      }
    } catch (error) {
      for (const pending of batch.values()) pending.reject(error);
    }
  }

  private settle(key: string, pending: Pending, vector: Float32Array): void {
    this.memory.set(key, vector);
    if (this.memory.size > this.memoryLimit) {
      const oldest = this.memory.keys().next().value;
      if (oldest !== undefined) this.memory.delete(oldest);
    }
    pending.resolve(vector);
  }
}
