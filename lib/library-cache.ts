import type { PointActivity, PointCandidate } from "./point-recommendations";
import type { Category, Topic } from "./types";

export type TopicInsight = {
  pointCount: number;
  verifiedCount: number;
  viewedCount: number;
  lastViewedAt: string | null;
};

export type LibraryCacheEntry = {
  version: 1;
  userId: string;
  savedAt: number;
  topics: Topic[];
  categories: Category[];
  insights: Record<string, TopicInsight>;
  searchPoints: PointCandidate[];
  activity: Record<string, PointActivity>;
  insightsReady: boolean;
};

export const LIBRARY_CACHE_FRESH_MS = 5 * 60 * 1000;
export const LIBRARY_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const CACHE_KEY_PREFIX = "im:library-cache:v1:";
const LEGACY_SNAPSHOT_PREFIX = "im:library-snapshot:";
const SCOPE_KEY_PREFIX = "im:library-scope:";
const SCOPE_INDEX_PREFIX = "im:library-scope-index:";
const MAX_SCOPE_ENTRIES = 12;
const DATABASE = "interview-master-cache";
const STORE = "library";

const memoryCache = new Map<string, LibraryCacheEntry>();

export function isValidLibraryCacheEntry(value: unknown, userId: string, now = Date.now()): value is LibraryCacheEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as Partial<LibraryCacheEntry>;
  if (entry.version !== 1 || entry.userId !== userId) return false;
  if (typeof entry.savedAt !== "number" || !Number.isFinite(entry.savedAt)) return false;
  if (now - entry.savedAt > LIBRARY_CACHE_MAX_AGE_MS) return false;
  if (!Array.isArray(entry.topics) || !Array.isArray(entry.categories) || !Array.isArray(entry.searchPoints)) return false;
  if (!entry.insights || typeof entry.insights !== "object" || !entry.activity || typeof entry.activity !== "object") return false;
  return typeof entry.insightsReady === "boolean";
}

export function isLibraryCacheFresh(entry: Pick<LibraryCacheEntry, "savedAt" | "insightsReady"> | null | undefined, now = Date.now()): boolean {
  if (!entry || !entry.insightsReady) return false;
  const age = now - entry.savedAt;
  return age >= 0 && age < LIBRARY_CACHE_FRESH_MS;
}

function openCacheDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE, { keyPath: "userId" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readIdbCache(userId: string): Promise<LibraryCacheEntry | null> {
  if (typeof indexedDB === "undefined") return null;
  const database = await openCacheDatabase();
  try {
    return await new Promise<LibraryCacheEntry | null>((resolve, reject) => {
      const request = database.transaction(STORE, "readonly").objectStore(STORE).get(userId);
      request.onsuccess = () => resolve((request.result as LibraryCacheEntry | undefined) || null);
      request.onerror = () => reject(request.error);
    });
  } finally {
    database.close();
  }
}

async function writeIdbCache(entry: LibraryCacheEntry): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const database = await openCacheDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE, "readwrite");
      transaction.objectStore(STORE).put(entry);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

function pruneStorageScopes(storage: Storage, userId: string, keepLatest = MAX_SCOPE_ENTRIES) {
  const indexKey = `${SCOPE_INDEX_PREFIX}${userId}`;
  let tracked: string[] = [];
  try {
    const parsed: unknown = JSON.parse(storage.getItem(indexKey) || "[]");
    if (Array.isArray(parsed)) tracked = parsed.filter((item): item is string => typeof item === "string");
  } catch {
    tracked = [];
  }
  const prefix = `${SCOPE_KEY_PREFIX}${userId}:`;
  const discovered: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key && key.startsWith(prefix)) discovered.push(key);
  }
  const trackedSet = new Set(tracked);
  for (const key of discovered) {
    if (!trackedSet.has(key)) storage.removeItem(key);
  }
  while (tracked.length > keepLatest) {
    const oldest = tracked.shift();
    if (oldest) storage.removeItem(oldest);
  }
  if (keepLatest > 0) storage.setItem(indexKey, JSON.stringify(tracked));
  else storage.removeItem(indexKey);
}

export function readLibraryCacheSync(userId: string, storage: Storage | null = typeof window !== "undefined" ? window.localStorage : null, now = Date.now()): LibraryCacheEntry | null {
  const inMemory = memoryCache.get(userId);
  if (inMemory && isValidLibraryCacheEntry(inMemory, userId, now)) return inMemory;
  if (inMemory) memoryCache.delete(userId);
  if (!storage) return null;
  try {
    const raw = storage.getItem(`${CACHE_KEY_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isValidLibraryCacheEntry(parsed, userId, now)) {
      storage.removeItem(`${CACHE_KEY_PREFIX}${userId}`);
      return null;
    }
    memoryCache.set(userId, parsed);
    return parsed;
  } catch {
    return null;
  }
}

export async function readLibraryCache(userId: string, storage: Storage | null = typeof window !== "undefined" ? window.localStorage : null, now = Date.now()): Promise<LibraryCacheEntry | null> {
  const syncEntry = readLibraryCacheSync(userId, storage, now);
  if (syncEntry) return syncEntry;
  try {
    const idbEntry = await readIdbCache(userId);
    if (!isValidLibraryCacheEntry(idbEntry, userId, now)) return null;
    memoryCache.set(userId, idbEntry);
    return idbEntry;
  } catch {
    return null;
  }
}

export function writeLibraryCache(
  entry: Omit<LibraryCacheEntry, "version">,
  storage: Storage | null = typeof window !== "undefined" ? window.localStorage : null,
): LibraryCacheEntry {
  const record: LibraryCacheEntry = { ...entry, version: 1 };
  memoryCache.set(entry.userId, record);
  if (storage) {
    try {
      storage.removeItem(`${LEGACY_SNAPSHOT_PREFIX}${entry.userId}`);
      storage.setItem(`${CACHE_KEY_PREFIX}${entry.userId}`, JSON.stringify(record));
    } catch {
      try {
        pruneStorageScopes(storage, entry.userId, 0);
        storage.setItem(`${CACHE_KEY_PREFIX}${entry.userId}`, JSON.stringify(record));
      } catch {
        // IndexedDB fallback still persists large libraries when localStorage quota is full.
      }
    }
  }
  void writeIdbCache(record).catch(() => {});
  return record;
}

export function clearLibraryCache(userId: string, storage: Storage | null = typeof window !== "undefined" ? window.localStorage : null) {
  memoryCache.delete(userId);
  if (storage) {
    try {
      storage.removeItem(`${CACHE_KEY_PREFIX}${userId}`);
      storage.removeItem(`${LEGACY_SNAPSHOT_PREFIX}${userId}`);
    } catch {}
  }
  if (typeof indexedDB !== "undefined") {
    void openCacheDatabase().then(database => {
      const tx = database.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(userId);
      tx.oncomplete = () => database.close();
      tx.onerror = () => database.close();
    }).catch(() => {});
  }
}

export function saveLibraryScope(userId: string, ids: string[], storage: Storage | null = typeof window !== "undefined" ? window.localStorage : null): string {
  const key = crypto.randomUUID();
  if (!storage) return key;
  const fullKey = `${SCOPE_KEY_PREFIX}${userId}:${key}`;
  const indexKey = `${SCOPE_INDEX_PREFIX}${userId}`;
  try {
    pruneStorageScopes(storage, userId, MAX_SCOPE_ENTRIES - 1);
    const parsed: unknown = JSON.parse(storage.getItem(indexKey) || "[]");
    const tracked = Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
    storage.setItem(fullKey, JSON.stringify(ids));
    tracked.push(fullKey);
    storage.setItem(indexKey, JSON.stringify(tracked.slice(-MAX_SCOPE_ENTRIES)));
  } catch {
    pruneStorageScopes(storage, userId, 0);
  }
  return key;
}

export function readLibraryScope(userId: string, search = typeof window !== "undefined" ? window.location.search : "", storage: Storage | null = typeof window !== "undefined" ? window.localStorage : null): string[] {
  const key = new URLSearchParams(search).get("scope");
  if (!key || !storage) return [];
  try {
    const ids: unknown = JSON.parse(storage.getItem(`${SCOPE_KEY_PREFIX}${userId}:${key}`) || "[]");
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string").slice(0, 500) : [];
  } catch {
    return [];
  }
}
