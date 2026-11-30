// cover-cache.js - Локальное кэширование обложек в IndexedDB и localStorage с LRU-ограничением
const DB_NAME = 'site_games_cover_cache_v1';
const STORE_NAME = 'covers';
const DB_VERSION = 1;
const SIGNED_URLS_STORAGE_KEY = 'site_signed_urls_cache_v1';
// Запас по времени: если до истечения срока действия ссылки осталось менее 24 часов, запрашиваем новую
const SIGNED_URL_SAFETY_MARGIN_MS = 24 * 60 * 60 * 1000;
export const MAX_MEMORY_URLS = 120;
export const MAX_DB_ENTRIES = 200;

// Быстрый in-memory LRU-кэш blob-URL для мгновенного синхронного рендера (0мс задержки)
const memoryUrlCache = new Map();
const inFlightRequests = new Map();

let dbPromise = null;

function revokeIfBlobUrl(url) {
  if (typeof url === 'string' && url.startsWith('blob:') && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    try {
      URL.revokeObjectURL(url);
    } catch (_) { }
  }
}

function touchMemoryUrl(path, url) {
  if (memoryUrlCache.has(path)) {
    const existing = memoryUrlCache.get(path);
    if (existing && existing !== url) revokeIfBlobUrl(existing);
    memoryUrlCache.delete(path);
  }
  memoryUrlCache.set(path, url);
  while (memoryUrlCache.size > MAX_MEMORY_URLS) {
    const oldestKey = memoryUrlCache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldestUrl = memoryUrlCache.get(oldestKey);
    memoryUrlCache.delete(oldestKey);
    revokeIfBlobUrl(oldestUrl);
  }
}

export function getMemoryUrlCacheSize() {
  return memoryUrlCache.size;
}

function getDB() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = (event) => {
          const db = event.target.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'path' });
          }
        };
        request.onsuccess = (event) => resolve(event.target.result);
        request.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
  }
  return dbPromise;
}

async function pruneOldCoversInDB(db) {
  if (!db) return;
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const countReq = store.count();
    countReq.onsuccess = () => {
      const total = countReq.result || 0;
      if (total <= MAX_DB_ENTRIES) return;
      const toRemove = total - MAX_DB_ENTRIES;
      const entries = [];
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = (event) => {
        const cursor = event.target.result;
        if (cursor) {
          entries.push({ path: cursor.value?.path ?? cursor.key, savedAt: cursor.value?.savedAt || 0 });
          cursor.continue();
        } else {
          entries.sort((a, b) => a.savedAt - b.savedAt);
          for (let i = 0; i < toRemove && i < entries.length; i += 1) {
            store.delete(entries[i].path);
          }
        }
      };
    };
  } catch (_) { }
}

export async function getCoverBlobFromDB(path) {
  if (!path) return null;
  const db = await getDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(path);
      req.onsuccess = () => resolve(req.result?.blob || null);
      req.onerror = () => resolve(null);
    } catch (_) {
      resolve(null);
    }
  });
}

export async function saveCoverBlobToDB(path, blob) {
  if (!path || !blob) return;
  const db = await getDB();
  if (!db) return;
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put({
      path,
      blob,
      size: blob.size,
      savedAt: Date.now()
    });
    tx.oncomplete = () => {
      pruneOldCoversInDB(db);
    };
  } catch (_) {
    // Игнорируем квоты или ошибки хранилища
  }
}

export async function removeCoverBlobFromDB(path) {
  if (!path) return;
  const memUrl = memoryUrlCache.get(path);
  if (memUrl) revokeIfBlobUrl(memUrl);
  memoryUrlCache.delete(path);

  const cache = getCachedSignedUrlsFromStorage();
  if (cache[path]) {
    delete cache[path];
    saveCachedSignedUrlsToStorage(cache);
  }

  const db = await getDB();
  if (!db) return;
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(path);
  } catch (_) { }
}

export async function clearCoverCache() {
  for (const url of memoryUrlCache.values()) {
    revokeIfBlobUrl(url);
  }
  memoryUrlCache.clear();
  inFlightRequests.clear();

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(SIGNED_URLS_STORAGE_KEY);
    }
  } catch (_) { }

  const db = await getDB();
  if (!db) return;
  await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const req = tx.objectStore(STORE_NAME).clear();
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    } catch (_) {
      resolve();
    }
  });
}

export function getCoverUrlSync(path) {
  if (!path) return null;
  if (!memoryUrlCache.has(path)) return null;
  const url = memoryUrlCache.get(path);
  // Обновляем LRU-позицию
  memoryUrlCache.delete(path);
  memoryUrlCache.set(path, url);
  return url;
}

export async function loadCoverImage(path, networkUrl) {
  if (!path) return networkUrl || '';
  const cachedSync = getCoverUrlSync(path);
  if (cachedSync) return cachedSync;

  // Предотвращаем дублирование одновременных сетевых запросов к одной картинке
  if (inFlightRequests.has(path)) {
    return inFlightRequests.get(path);
  }

  const loadPromise = (async () => {
    try {
      // 1. Проверяем локальную базу IndexedDB
      const cachedBlob = await getCoverBlobFromDB(path);
      if (cachedBlob) {
        const objectUrl = URL.createObjectURL(cachedBlob);
        touchMemoryUrl(path, objectUrl);
        return objectUrl;
      }

      // 2. Если в кэше нет — скачиваем один раз из сети
      if (!networkUrl) return '';
      const response = await fetch(networkUrl);
      if (!response.ok) {
        return networkUrl;
      }
      const blob = await response.blob();
      await saveCoverBlobToDB(path, blob);
      const objectUrl = URL.createObjectURL(blob);
      touchMemoryUrl(path, objectUrl);
      return objectUrl;
    } catch (err) {
      console.warn('Cover load/cache error for path:', path, err);
      return networkUrl || '';
    } finally {
      inFlightRequests.delete(path);
    }
  })();

  inFlightRequests.set(path, loadPromise);
  return loadPromise;
}

export function getCachedSignedUrlsFromStorage() {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(SIGNED_URLS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (_) {
    return {};
  }
}

export function saveCachedSignedUrlsToStorage(cache) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SIGNED_URLS_STORAGE_KEY, JSON.stringify(cache));
    }
  } catch (_) { }
}

export async function getOrFetchSignedUrls(supabase, bucketName, paths, expiresIn = 604800) {
  if (!paths || !paths.length || !supabase) return new Map();

  // Если бакет переведен в Public, отдаем постоянные публичные URL через CDN Cloudflare без задержек и токенов
  const config = typeof window !== 'undefined' ? window.SUPABASE_CONFIG : undefined;
  const isPublic = Boolean(
    config?.isStoragePublic ||
    (bucketName === 'game-covers' && config?.isGameCoversPublic)
  );

  if (isPublic) {
    const resultMap = new Map();
    for (const path of paths) {
      if (!path) continue;
      const { data } = supabase.storage.from(bucketName).getPublicUrl(path);
      if (data?.publicUrl) resultMap.set(path, data.publicUrl);
    }
    return resultMap;
  }

  const cache = getCachedSignedUrlsFromStorage();
  const now = Date.now();
  let cacheDirty = false;
  for (const [key, entry] of Object.entries(cache)) {
    if (!entry || !entry.url || !entry.exp || entry.exp <= now) {
      delete cache[key];
      cacheDirty = true;
    }
  }

  const resultMap = new Map();
  const pathsToFetch = [];

  for (const path of paths) {
    if (!path) continue;
    const entry = cache[path];
    if (entry && entry.url && entry.exp && entry.exp > (now + SIGNED_URL_SAFETY_MARGIN_MS)) {
      resultMap.set(path, entry.url);
    } else {
      pathsToFetch.push(path);
    }
  }

  if (pathsToFetch.length > 0) {
    try {
      const { data: signedImages, error } = await supabase.storage
        .from(bucketName)
        .createSignedUrls(pathsToFetch, expiresIn);

      if (error) {
        console.error('Storage createSignedUrls error:', error);
      } else if (signedImages) {
        for (const item of signedImages) {
          if (item?.path && item?.signedUrl) {
            resultMap.set(item.path, item.signedUrl);
            cache[item.path] = {
              url: item.signedUrl,
              exp: now + expiresIn * 1000
            };
            cacheDirty = true;
          }
        }
      }
    } catch (err) {
      console.error('Failed to fetch signed URLs:', err);
    }
  }

  if (cacheDirty) {
    saveCachedSignedUrlsToStorage(cache);
  }

  return resultMap;
}
