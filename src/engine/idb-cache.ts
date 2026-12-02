import type { VectorCache } from './types';

const STORE = 'vectors';
const MAX_ENTRIES = 12_000;
const PRUNE_TO = 9_000;
const PRUNE_EVERY = 500;
/**
 * Vectors of the user's topics and of the reference titles are written once and then read from memory,
 * so their write time says nothing about their use: they are never pruned (a few hundred small rows).
 */
const LONG_LIVED = ['topic:', 'reference:'];

interface Row {
  key: string;
  vector: Float32Array;
  at: number;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/**
 * IndexedDB-backed vector cache. The database name carries the model identity,
 * so switching models can never mix incompatible vectors.
 */
export class IdbVectorCache implements VectorCache {
  private db: Promise<IDBDatabase> | null = null;
  /** Starts full so that the first write of every worker lifetime checks the size, however short the session. */
  private writesSincePrune = PRUNE_EVERY;

  constructor(private readonly name: string) {}

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(this.name, 1);
      req.onupgradeneeded = () => {
        const store = req.result.createObjectStore(STORE, { keyPath: 'key' });
        store.createIndex('at', 'at');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }).catch((error) => {
      this.db = null;
      throw error;
    });
    return this.db;
  }

  async getMany(keys: string[]): Promise<(Float32Array | undefined)[]> {
    const db = await this.open();
    const store = db.transaction(STORE, 'readonly').objectStore(STORE);
    const rows = await Promise.all(keys.map((key) => request<Row | undefined>(store.get(key))));
    return rows.map((row) => row?.vector);
  }

  async putMany(entries: { key: string; vector: Float32Array }[]): Promise<void> {
    if (entries.length === 0) return;
    const db = await this.open();
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const at = Date.now();
    for (const { key, vector } of entries) store.put({ key, vector, at } satisfies Row);
    await done(tx);

    this.writesSincePrune += entries.length;
    if (this.writesSincePrune >= PRUNE_EVERY) {
      this.writesSincePrune = 0;
      await this.prune();
    }
  }

  async clear(): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).clear();
    await done(tx);
  }

  /** Drops the oldest prunable entries once the store grows past MAX_ENTRIES. */
  private async prune(): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const count = await request(store.count());
    if (count > MAX_ENTRIES) {
      let toDelete = count - PRUNE_TO;
      const cursorReq = store.index('at').openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor || toDelete <= 0) return;
        const key = String(cursor.primaryKey);
        if (!LONG_LIVED.some((prefix) => key.startsWith(prefix))) {
          cursor.delete();
          toDelete--;
        }
        cursor.continue();
      };
    }
    await done(tx);
  }
}
