/** The imported leaflets in the browser's IndexedDB: one record per retailer. */

import type { Records } from "./leaflet";

const DATABASE = "kef.prospekte";
const STORE = "leaflets";

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => {
      resolve(req.result);
    };
    req.onerror = () => {
      reject(req.error ?? new Error("IndexedDB request failed"));
    };
  });
}

function open(factory: IDBFactory): Promise<IDBDatabase> {
  const req = factory.open(DATABASE, 1);
  req.onupgradeneeded = () => {
    req.result.createObjectStore(STORE, { keyPath: "retailer" });
  };
  return request(req);
}

/** Null where the browser has no IndexedDB or forbids it (some private windows). */
export function browserRecords(): Records | null {
  let factory: IDBFactory;
  try {
    factory = window.indexedDB;
  } catch {
    return null;
  }
  if (!(factory as IDBFactory | undefined)) return null;
  // One connection for the page's life: a request is then placed at once, and a deletion is
  // on its way before the page can be closed.
  let connection: Promise<IDBDatabase> | undefined;
  const run = async <T>(
    mode: IDBTransactionMode,
    action: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> => {
    connection ??= open(factory);
    let db: IDBDatabase;
    try {
      db = await connection;
    } catch (error) {
      connection = undefined; // try again next time
      throw error;
    }
    return request(action(db.transaction(STORE, mode).objectStore(STORE)));
  };
  return {
    all: () => run<unknown[]>("readonly", (store) => store.getAll()),
    // The key is the record's own `retailer`.
    put: async (_key, value) => {
      await run("readwrite", (store) => store.put(value));
    },
    delete: async (key) => {
      await run("readwrite", (store) => store.delete(key));
    },
  };
}
