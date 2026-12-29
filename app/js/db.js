// Tiny IndexedDB wrapper + in-memory store. Everything lives on this device.
const DB_NAME = 'loops';
const DB_VERSION = 1;
const STORES = ['projects', 'patterns', 'yarn', 'tools', 'sessions', 'files', 'kv'];
export const DATA_STORES = ['projects', 'patterns', 'yarn', 'tools', 'sessions'];

let dbPromise;
function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of STORES) {
        if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: s === 'kv' ? 'key' : 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}
const wrap = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
async function store(name, mode = 'readonly') { return (await open()).transaction(name, mode).objectStore(name); }

export const idb = {
  all: async (s) => wrap((await store(s)).getAll()),
  get: async (s, id) => wrap((await store(s)).get(id)),
  put: async (s, obj) => wrap((await store(s, 'readwrite')).put(obj)),
  del: async (s, id) => wrap((await store(s, 'readwrite')).delete(id)),
  clear: async (s) => wrap((await store(s, 'readwrite')).clear()),
};

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// ---- in-memory state ----
export const S = { projects: [], patterns: [], yarn: [], tools: [], sessions: [], kv: {} };

export async function load() {
  for (const k of DATA_STORES) S[k] = await idb.all(k);
  for (const r of await idb.all('kv')) S.kv[r.key] = r.value;
}

export async function save(storeName, obj) {
  if (!obj.id) obj.id = uid();
  if (!obj.createdAt) obj.createdAt = Date.now();
  obj.updatedAt = Date.now();
  const arr = S[storeName];
  const i = arr.findIndex((x) => x.id === obj.id);
  if (i < 0) arr.push(obj); else arr[i] = obj;
  await idb.put(storeName, obj);
  return obj;
}

export async function remove(storeName, id) {
  S[storeName] = S[storeName].filter((x) => x.id !== id);
  await idb.del(storeName, id);
}

export const byId = (storeName, id) => S[storeName].find((x) => x.id === id);

export async function setKV(key, value) {
  S.kv[key] = value;
  await idb.put('kv', { key, value });
}

// ---- files (PDFs, photos) stored as ArrayBuffers for Safari robustness ----
const urlCache = new Map();
export async function putFile(blob) {
  const id = uid();
  await idb.put('files', { id, type: blob.type, buf: await blob.arrayBuffer() });
  return id;
}
export async function getFile(id) {
  if (!id) return null;
  const r = await idb.get('files', id);
  return r ? new Blob([r.buf], { type: r.type }) : null;
}
export async function fileURL(id) {
  if (!id) return null;
  if (urlCache.has(id)) return urlCache.get(id);
  const b = await getFile(id);
  if (!b) return null;
  const u = URL.createObjectURL(b);
  urlCache.set(id, u);
  return u;
}
export async function delFile(id) {
  if (!id) return;
  if (urlCache.has(id)) { URL.revokeObjectURL(urlCache.get(id)); urlCache.delete(id); }
  await idb.del('files', id);
}
export async function allFiles() { return idb.all('files'); }

// Ask Safari to keep our storage (installed home-screen apps usually get this).
export async function persist() {
  try { return navigator.storage?.persist ? await navigator.storage.persist() : false; } catch { return false; }
}
