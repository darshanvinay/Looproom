import type { AssetMetadata } from './asset';
import { AssetStorageError, type AssetStore } from './assetStore';

const DB_NAME = 'looproom-assets';
const DB_VERSION = 1;
const METADATA = 'metadata';
const AUDIO = 'audio';

/**
 * Keeps imported sounds in IndexedDB: metadata in one object store, the
 * original files as Blobs in another, both keyed by asset id. This is the only
 * code that touches IndexedDB.
 *
 * `getFactory` is called on first use because merely reading
 * `window.indexedDB` can throw when the browser blocks site data.
 */
export function createIndexedDbAssetStore(getFactory: () => IDBFactory = () => window.indexedDB): AssetStore {
  let connection: Promise<IDBDatabase> | null = null;

  const connect = () => {
    if (connection) return connection;
    const forget = () => (connection = null);
    const opening = openDatabase(getFactory, forget);
    connection = opening;
    opening.catch(forget); // so the next call tries again
    return opening;
  };

  /** Runs one transaction. It resolves only once the data is committed, not when a request succeeds. */
  async function transact<T>(
    stores: string[],
    mode: IDBTransactionMode,
    work: (transaction: IDBTransaction) => IDBRequest<T> | void,
  ): Promise<T | undefined> {
    try {
      const db = await connect();
      return await new Promise((resolve, reject) => {
        const transaction = db.transaction(stores, mode);
        const request = work(transaction);
        transaction.oncomplete = () => resolve(request?.result);
        transaction.onabort = () => reject(transaction.error);
      });
    } catch (cause) {
      const full = cause instanceof DOMException && cause.name === 'QuotaExceededError';
      throw new AssetStorageError(full ? 'full' : 'unavailable', { cause });
    }
  }

  return {
    async list() {
      return (await transact<AssetMetadata[]>([METADATA], 'readonly', (t) => t.objectStore(METADATA).getAll())) ?? [];
    },
    async readAudio(id) {
      return (await transact<Blob | undefined>([AUDIO], 'readonly', (t) => t.objectStore(AUDIO).get(id))) ?? null;
    },
    async add(metadata, audio) {
      await transact([METADATA, AUDIO], 'readwrite', (t) => {
        t.objectStore(METADATA).put(metadata);
        t.objectStore(AUDIO).put(audio, metadata.id);
      });
    },
    async updateMetadata(metadata) {
      await transact([METADATA], 'readwrite', (t) => void t.objectStore(METADATA).put(metadata));
    },
    async remove(id) {
      await transact([METADATA, AUDIO], 'readwrite', (t) => {
        t.objectStore(METADATA).delete(id);
        t.objectStore(AUDIO).delete(id);
      });
    },
  };
}

function openDatabase(getFactory: () => IDBFactory, onClosed: () => void): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = getFactory().open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(METADATA, { keyPath: 'id' });
      request.result.createObjectStore(AUDIO);
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      // Let another tab upgrade or delete the database; the next call reconnects.
      db.onversionchange = () => {
        db.close();
        onClosed();
      };
      db.onclose = onClosed;
      resolve(db);
    };
  });
}
