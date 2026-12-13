// Storage layer: async store objects over a pluggable adapter
// (IndexedDB in the browser, in-memory for tests).

import { normalizePhone, nextColor } from './lib/people.js';

export const STORES = ['friends', 'groups', 'meals', 'expenses', 'entries', 'settings'];

const DB_NAME = 'split-bill';
const DB_VERSION = 1;

// ---------- adapters: {get(store, id), all(store), put(store, obj), remove(store, id)} ----------

export function memoryAdapter() {
  const maps = Object.fromEntries(STORES.map((s) => [s, new Map()]));
  return {
    async get(store, id) {
      const v = maps[store].get(id);
      return v === undefined ? undefined : structuredClone(v);
    },
    async all(store) {
      return [...maps[store].values()].map((v) => structuredClone(v));
    },
    async put(store, obj) {
      maps[store].set(obj.id, structuredClone(obj));
    },
    async remove(store, id) {
      maps[store].delete(id);
    },
  };
}

const wrap = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

// Opening is lazy: nothing touches indexedDB until the first call.
export function idbAdapter() {
  let dbPromise = null;
  const open = () => {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          for (const s of STORES) {
            if (!req.result.objectStoreNames.contains(s)) {
              req.result.createObjectStore(s, { keyPath: 'id' });
            }
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return dbPromise;
  };
  const run = async (store, mode, fn) => {
    const db = await open();
    const tx = db.transaction(store, mode);
    const done = new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    const result = await wrap(fn(tx.objectStore(store)));
    await done;
    return result;
  };
  return {
    get: (store, id) => run(store, 'readonly', (os) => os.get(id)),
    all: (store) => run(store, 'readonly', (os) => os.getAll()),
    put: async (store, obj) => { await run(store, 'readwrite', (os) => os.put(obj)); },
    remove: async (store, id) => { await run(store, 'readwrite', (os) => os.delete(id)); },
  };
}

// ---------- db ----------

export async function openDb(adapter = idbAdapter()) {
  const db = {};
  for (const store of STORES) {
    db[store] = {
      get: (id) => adapter.get(store, id),
      all: () => adapter.all(store),
      async put(obj) {
        const stored = structuredClone(obj);
        if (stored.id == null) stored.id = crypto.randomUUID();
        stored.updatedAt = Date.now();
        await adapter.put(store, stored);
        return structuredClone(stored);
      },
      remove: (id) => adapter.remove(store, id),
    };
  }
  return db;
}

// ---------- helpers ----------

// An empty phone is allowed (the friend is then always added as new); an invalid one throws.
export async function upsertFriendByPhone(db, { phone, firstName, lastName }) {
  const blank = String(phone ?? '').trim() === '';
  const norm = blank ? '' : normalizePhone(phone);
  if (norm === null) throw new Error('phone-invalid');
  const friends = await db.friends.all();
  const existing = norm ? friends.find((f) => f.phone === norm) : null;
  if (existing) {
    return db.friends.put({ ...existing, firstName, lastName: lastName ?? existing.lastName ?? '' });
  }
  return db.friends.put({
    phone: norm,
    firstName,
    lastName: lastName ?? '',
    nickname: '',
    color: nextColor(friends.map((f) => f.color)),
    hidden: false,
  });
}

export function canDeleteFriend(friendId, balancesList) {
  return !balancesList.some((b) => b.debtor === friendId || b.creditor === friendId);
}

export async function getDraftMeal(db) {
  const drafts = (await db.meals.all()).filter((m) => m.status === 'draft');
  let best;
  for (const m of drafts) if (!best || m.updatedAt >= best.updatedAt) best = m;
  return best;
}

export async function getSettings(db) {
  return (await db.settings.get('settings')) ?? {
    id: 'settings', meId: null, roundUnits: { HUF: 100, JPY: 100 }, lastCurrency: 'EUR', lastBackupAt: null,
  };
}
