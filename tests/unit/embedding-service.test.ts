import { describe, expect, it } from 'vitest';
import { EmbeddingService } from '@/engine/embedding-service';
import { MemoryVectorCache } from '@/engine/memory-cache';
import { FakeEmbedder } from '../helpers/fake-embedder';

const req = (n: number) => ({ key: `k${n}`, text: `text number ${n}` });

describe('EmbeddingService', () => {
  it('batches requests made close together into one model call', async () => {
    const embedder = new FakeEmbedder();
    const service = new EmbeddingService(embedder, new MemoryVectorCache());
    await Promise.all([service.get(req(1)), service.get(req(2)), service.get(req(3))]);
    expect(embedder.calls).toHaveLength(1);
    expect(embedder.calls[0]).toHaveLength(3);
  });

  it('splits large batches by maxBatchSize', async () => {
    const embedder = new FakeEmbedder();
    const service = new EmbeddingService(embedder, new MemoryVectorCache(), { maxBatchSize: 4 });
    await service.getMany(Array.from({ length: 10 }, (_, i) => req(i)));
    expect(embedder.calls.map((c) => c.length)).toEqual([4, 4, 2]);
  });

  it('de-duplicates concurrent requests for the same key', async () => {
    const embedder = new FakeEmbedder();
    const service = new EmbeddingService(embedder, new MemoryVectorCache());
    const [a, b] = await Promise.all([service.get(req(1)), service.get(req(1))]);
    expect(a).toBe(b);
    expect(embedder.textCount).toBe(1);
  });

  it('serves repeat requests from memory without touching the model', async () => {
    const embedder = new FakeEmbedder();
    const service = new EmbeddingService(embedder, new MemoryVectorCache());
    await service.get(req(1));
    await service.get(req(1));
    expect(embedder.textCount).toBe(1);
  });

  it('reuses the persistent cache across service instances (e.g. after a restart)', async () => {
    const cache = new MemoryVectorCache();
    const first = new FakeEmbedder();
    await new EmbeddingService(first, cache).getMany([req(1), req(2)]);
    await new Promise((r) => setTimeout(r, 0)); // let the best-effort write land

    const second = new FakeEmbedder();
    const vectors = await new EmbeddingService(second, cache).getMany([req(1), req(2), req(3)]);
    expect(vectors).toHaveLength(3);
    expect(second.calls).toEqual([['text number 3']]);
  });

  it('rejects the affected requests when the model fails, then recovers', async () => {
    let fail = true;
    const inner = new FakeEmbedder();
    const service = new EmbeddingService(
      { embed: (t) => (fail ? Promise.reject(new Error('boom')) : inner.embed(t)) },
      new MemoryVectorCache(),
    );
    await expect(service.get(req(1))).rejects.toThrow('boom');
    fail = false;
    await expect(service.get(req(1))).resolves.toBeInstanceOf(Float32Array);
  });

  it('remembers vectors computed under other keys, in memory and across restarts, without the model', async () => {
    const cache = new MemoryVectorCache();
    const embedder = new FakeEmbedder();
    const service = new EmbeddingService(embedder, cache);
    const [tried] = await service.getMany([{ key: 'suggestion:a', text: 'piano' }]);
    service.remember([{ key: 'topic:a', vector: tried! }]);
    expect(await service.get({ key: 'topic:a', text: 'piano' })).toBe(tried);
    await new Promise((r) => setTimeout(r, 0)); // let the best-effort write land

    const later = new FakeEmbedder();
    expect(await new EmbeddingService(later, cache).get({ key: 'topic:a', text: 'piano' })).toEqual(tried);
    expect(embedder.textCount + later.textCount).toBe(1);
  });

  it('survives a failing persistent cache', async () => {
    const embedder = new FakeEmbedder();
    const broken = {
      getMany: () => Promise.reject(new Error('idb down')),
      putMany: () => Promise.reject(new Error('idb down')),
      clear: () => Promise.resolve(),
    };
    await expect(new EmbeddingService(embedder, broken).get(req(1))).resolves.toBeInstanceOf(Float32Array);
    expect(() => new EmbeddingService(embedder, broken).remember([{ key: 'topic:a', vector: new Float32Array(2) }])).not.toThrow();
  });
});
