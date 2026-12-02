import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { IdbVectorCache } from '@/engine/idb-cache';

const vector = () => new Float32Array([1, 0, 0]);
const rows = (prefix: string, n: number, from = 0) => Array.from({ length: n }, (_, i) => ({ key: `${prefix}:${from + i}`, vector: vector() }));
let database = 0;
const fresh = () => `test-vectors-${database++}`;

async function count(name: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(name, 1);
    open.onsuccess = () => {
      const req = open.result.transaction('vectors', 'readonly').objectStore('vectors').count();
      req.onsuccess = () => {
        open.result.close();
        resolve(req.result);
      };
      req.onerror = () => reject(req.error);
    };
    open.onerror = () => reject(open.error);
  });
}

describe('IdbVectorCache', () => {
  it('stores and returns vectors', async () => {
    const cache = new IdbVectorCache(fresh());
    await cache.putMany([{ key: 'video:a', vector: new Float32Array([0.5, 0.5]) }]);
    const [hit, miss] = await cache.getMany(['video:a', 'video:b']);
    expect(Array.from(hit!)).toEqual([0.5, 0.5]);
    expect(miss).toBeUndefined();
  });

  it('enforces its size limit even when every session is short', async () => {
    const name = fresh();
    // 30 browser sessions, each embedding fewer new texts than the periodic check needs
    for (let session = 0; session < 30; session++) await new IdbVectorCache(name).putMany(rows('video', 450, session * 1_000));
    expect(await count(name)).toBeLessThanOrEqual(12_000);
  });

  it('never prunes topic or reference vectors, however old', async () => {
    const name = fresh();
    const cache = new IdbVectorCache(name);
    await cache.putMany([...rows('topic', 50), ...rows('reference', 123)]);
    for (let i = 0; i < 13; i++) await cache.putMany(rows('video', 1_000, i * 1_000));
    const kept = await cache.getMany([...rows('topic', 50), ...rows('reference', 123)].map((r) => r.key));
    expect(kept.every(Boolean)).toBe(true);
    const oldest = await cache.getMany(rows('video', 10).map((r) => r.key));
    expect(oldest.every((v) => v === undefined)).toBe(true);
  });
});
