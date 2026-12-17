/**
 * High-performance client-side cache manager for Hive RPC queries.
 * Prevents redundant network calls when switching tabs, routes, communities, or user profiles.
 * Respects the 'new' (created) feed by bypassing cache to ensure fresh block data.
 */

export interface CacheEntry<T> {
  data: T;
  timestamp: number;
  ttl: number; // in milliseconds
  persistent?: boolean; // Se true, salva no localStorage em vez do sessionStorage
}

export interface CacheStats {
  hits: number;
  misses: number;
  entries: number;
  savedRequests: number;
  hitRatio: number;
}

const MAX_PERSISTED_CHARS = 100_000;
// Route and cursor keys are highly variable. Keep cache lifetime from turning
// into unbounded process lifetime when someone browses many feeds/profiles.
const MAX_MEMORY_ENTRIES = 100;
// Keep an expired result briefly for offline fallback, without treating it as fresh.
const STALE_RETENTION_MS = 30 * 60 * 1000;
const inflightFetches = new Map<string, { promise: Promise<unknown>; bypass: boolean }>();

function validEntry(entry: CacheEntry<unknown>, now: number): boolean {
  return !!entry && Number.isFinite(entry.timestamp) && entry.timestamp <= now &&
    Number.isFinite(entry.ttl) && entry.ttl > 0 && entry.data != null;
}

function isPostLike(value: unknown): boolean {
  return !!value && typeof value === 'object' && 'permlink' in value && 'body' in value;
}

/** Feed lists and discussion maps are too large to stringify into storage on the main thread. */
function isBulkPostPayload(data: unknown): boolean {
  if (Array.isArray(data)) {
    return data.length > 0 && isPostLike(data[0]);
  }
  if (data && typeof data === 'object') {
    const values = Object.values(data as Record<string, unknown>);
    return values.length > 1 && isPostLike(values[0]);
  }
  return false;
}

class ApiCacheManager {
  private memoryCache: Map<string, CacheEntry<any>> = new Map();
  private stats: { hits: number; misses: number; entries: number; savedRequests: number } = {
    hits: 0,
    misses: 0,
    entries: 0,
    savedRequests: 0
  };
  private subscribers: Set<(stats: CacheStats) => void> = new Set();
  private storagePrefix = 'hive_cache_v1:';
  private notifyScheduled = false;

  constructor() {
    this.hydrateFromStorage();
  }

  /**
   * Subscribe to cache changes (useful for stats UI)
   */
  public subscribe(callback: (stats: CacheStats) => void): () => void {
    this.subscribers.add(callback);
    return () => {
      this.subscribers.delete(callback);
    };
  }

  private notify() {
    this.stats.entries = this.memoryCache.size;
    if (this.subscribers.size === 0 || this.notifyScheduled) return;

    this.notifyScheduled = true;
    const flush = () => {
      this.notifyScheduled = false;
      this.stats.entries = this.memoryCache.size;
      const currentStats = this.getStats();
      this.subscribers.forEach((cb) => {
        try {
          cb(currentStats);
        } catch {
          // Ignore subscriber errors
        }
      });
    };

    if (typeof window === 'undefined') {
      flush();
      return;
    }
    window.setTimeout(flush, 300);
  }

  /**
   * Hydrate in-memory cache from sessionStorage and localStorage on startup
   */
  private hydrateFromStorage() {
    if (typeof window === 'undefined') return;
    const now = Date.now();

    const loadStorage = (storage: Storage) => {
      try {
        const keys: string[] = [];
        for (let i = 0; i < storage.length; i++) {
          const key = storage.key(i);
          if (key && key.startsWith(this.storagePrefix)) keys.push(key);
        }

        for (const key of keys) {
          const raw = storage.getItem(key);
          if (!raw || raw.length > MAX_PERSISTED_CHARS) {
            storage.removeItem(key);
            continue;
          }
          try {
            const entry: CacheEntry<any> = JSON.parse(raw);
            if (validEntry(entry, now) && now - entry.timestamp < entry.ttl + STALE_RETENTION_MS && !isBulkPostPayload(entry.data)) {
              this.memoryCache.set(key.replace(this.storagePrefix, ''), entry);
            } else {
              storage.removeItem(key);
            }
          } catch {
            storage.removeItem(key);
          }
        }
      } catch {
        // Fallback em caso de restrição de storage
      }
    };

    try { loadStorage(window.sessionStorage); } catch { /* Storage access can be denied. */ }
    try { loadStorage(window.localStorage); } catch { /* Memory caching still works. */ }

    this.trimMemoryCache();

    this.stats.entries = this.memoryCache.size;
  }

  private trimMemoryCache() {
    const now = Date.now();
    for (const [key, entry] of this.memoryCache) {
      if (now - entry.timestamp >= entry.ttl + STALE_RETENTION_MS) {
        this.memoryCache.delete(key);
        this.removeStorage(key, entry.persistent);
      }
    }

    while (this.memoryCache.size > MAX_MEMORY_ENTRIES) {
      const oldestKey = this.memoryCache.keys().next().value as string | undefined;
      if (!oldestKey) break;
      const oldest = this.memoryCache.get(oldestKey);
      this.memoryCache.delete(oldestKey);
      this.removeStorage(oldestKey, oldest?.persistent);
    }
  }

  /**
   * Get cached item if present and not expired
   */
  public get<T>(key: string): T | null {
    const entry = this.memoryCache.get(key);
    if (!entry) {
      this.stats.misses++;
      this.notify();
      return null;
    }

    const now = Date.now();
    if (now - entry.timestamp >= entry.ttl) {
      // Retain expired entries only for bounded offline fallback.
      if (now - entry.timestamp >= entry.ttl + STALE_RETENTION_MS) {
        this.memoryCache.delete(key);
        this.removeStorage(key, entry.persistent);
      }
      this.stats.misses++;
      this.notify();
      return null;
    }

    this.stats.hits++;
    this.stats.savedRequests++;
    // Map insertion order doubles as a small LRU: recently used entries survive.
    this.memoryCache.delete(key);
    this.memoryCache.set(key, entry);
    this.notify();
    return entry.data as T;
  }

  /**
   * Check if a valid, unexpired item exists in cache
   */
  public has(key: string): boolean {
    const entry = this.memoryCache.get(key);
    if (!entry) return false;
    const now = Date.now();
    if (now - entry.timestamp >= entry.ttl) {
      return false;
    }
    return true;
  }

  /**
   * Get cached item even if it has expired (useful for offline/network failure fallback)
   */
  public getStale<T>(key: string): T | null {
    const entry = this.memoryCache.get(key);
    if (entry && Date.now() - entry.timestamp >= entry.ttl + STALE_RETENTION_MS) {
      this.memoryCache.delete(key);
      this.removeStorage(key, entry.persistent);
      return null;
    }
    if (entry && entry.data !== undefined && entry.data !== null) {
      return entry.data as T;
    }
    return null;
  }

  /**
   * Store item in memory and storage (localStorage if persistent, else sessionStorage)
   */
  public set<T>(key: string, data: T, ttlMs: number = 180000, persistent: boolean = false): void {
    if (ttlMs <= 0) return;

    const entry: CacheEntry<T> = {
      data,
      timestamp: Date.now(),
      ttl: ttlMs,
      persistent
    };

    this.memoryCache.delete(key);
    this.memoryCache.set(key, entry);
    // A direct/optimistic write supersedes any older read still in flight.
    inflightFetches.delete(key);
    // Remove an older persisted value even when the replacement is memory-only.
    this.removeStorage(key);
    this.setStorage(key, entry);
    this.trimMemoryCache();
    this.notify();
  }

  /**
   * Invalidate a specific cache key
   */
  public invalidate(key: string): void {
    inflightFetches.delete(key);
    const entry = this.memoryCache.get(key);
    this.memoryCache.delete(key);
    this.removeStorage(key, entry?.persistent);
    this.notify();
  }

  /**
   * Invalidate keys matching a pattern (string or RegExp)
   */
  public invalidatePattern(pattern: RegExp | string): void {
    const regex = typeof pattern === 'string' ? new RegExp(pattern) : pattern;
    const matches = (key: string) => { regex.lastIndex = 0; return regex.test(key); };
    for (const key of inflightFetches.keys()) {
      if (matches(key)) inflightFetches.delete(key);
    }
    for (const [key, entry] of this.memoryCache.entries()) {
      if (matches(key)) {
        this.memoryCache.delete(key);
        this.removeStorage(key, entry.persistent);
      }
    }
    this.notify();
  }

  /**
   * Purge all cached data
   */
  public clear(): void {
    inflightFetches.clear();
    this.memoryCache.clear();
    if (typeof window !== 'undefined') {
      const purge = (storage: Storage) => {
        try {
          const keysToRemove: string[] = [];
          for (let i = 0; i < storage.length; i++) {
            const key = storage.key(i);
            if (key && key.startsWith(this.storagePrefix)) {
              keysToRemove.push(key);
            }
          }
          keysToRemove.forEach((k) => storage.removeItem(k));
        } catch {}
      };

      try { purge(window.sessionStorage); } catch { /* Storage access can be denied. */ }
      try { purge(window.localStorage); } catch { /* Memory cache is already cleared. */ }
    }
    this.stats.entries = 0;
    this.notify();
  }

  public getStats(): CacheStats {
    const total = this.stats.hits + this.stats.misses;
    const hitRatio = total > 0 ? Math.round((this.stats.hits / total) * 100) : 0;
    return {
      ...this.stats,
      entries: this.memoryCache.size,
      hitRatio
    };
  }

  private setStorage(key: string, entry: CacheEntry<any>) {
    if (typeof window === 'undefined') return;
    if (isBulkPostPayload(entry.data)) return;
    try {
      const storage = entry.persistent ? window.localStorage : window.sessionStorage;
      if (!storage) return;
      const json = JSON.stringify(entry);
      if (json.length > MAX_PERSISTED_CHARS) return;
      storage.setItem(this.storagePrefix + key, json);
    } catch {
      // Storage cheio/desativado; o cache em memória continua operando
    }
  }

  private removeStorage(key: string, persistent?: boolean) {
    if (typeof window === 'undefined') return;
    try {
      if (persistent !== undefined) {
        const storage = persistent ? window.localStorage : window.sessionStorage;
        storage?.removeItem(this.storagePrefix + key);
      } else {
        window.sessionStorage?.removeItem(this.storagePrefix + key);
        window.localStorage?.removeItem(this.storagePrefix + key);
      }
    } catch {}
  }
}

export const apiCache = new ApiCacheManager();

/**
 * Standard TTL Presets (in milliseconds)
 */
export const CACHE_TTL = {
  NONE: 0,
  FAST: 15 * 1000,               // 15s (Blockchain dynamic global props)
  FEED: 5 * 60 * 1000,           // 5 minutos
  FEED_PAGE: 5 * 60 * 1000,      // 5 minutos
  DISCUSSION: 5 * 60 * 1000,     // 5 minutos
  ACCOUNT: 5 * 60 * 1000,        // 5 minutos
  COMMUNITY: 10 * 60 * 1000,     // 10 minutos
  TRENDING_TAGS: 7 * 24 * 60 * 60 * 1000 // 7 DIAS (1 semana)
};

/**
 * Wrapper to fetch with automatic caching, TTL expiration, and manual refresh bypass.
 */
export async function fetchWithCache<T>(
  cacheKey: string,
  fetchFn: () => Promise<T>,
  options?: {
    ttl?: number;
    bypassCache?: boolean;
    forceRefresh?: boolean;
    persistent?: boolean;
    allowStaleOnError?: boolean;
  }
): Promise<T> {
  const bypass = options?.bypassCache || options?.forceRefresh;
  const ttl = options?.ttl ?? CACHE_TTL.FEED;
  const persistent = options?.persistent ?? false;

  if (!bypass) {
    const cached = apiCache.get<T>(cacheKey);
    if (cached !== null && cached !== undefined) {
      return cached;
    }
  }
  // A forced read may share another forced read, but must not inherit stale fallback.
  const pending = inflightFetches.get(cacheKey);
  if (pending && (!bypass || pending.bypass)) return pending.promise as Promise<T>;

  let promise!: Promise<T>;
  promise = (async () => {
    try {
      const fresh = await fetchFn();
      if (inflightFetches.get(cacheKey)?.promise === promise && ttl > 0 && fresh !== null && fresh !== undefined) {
        apiCache.set<T>(cacheKey, fresh, ttl, persistent);
      }
      return fresh;
    } catch (err) {
      // Explicit refresh is also used to verify roles before signing operations.
      const stale = bypass || options?.allowStaleOnError === false ? null : apiCache.getStale<T>(cacheKey);
      if (stale !== null && stale !== undefined) {
        console.warn(`[fetchWithCache] fetch failed for ${cacheKey}, returning stale cache fallback:`, err);
        return stale;
      }
      throw err;
    }
  })();

  inflightFetches.set(cacheKey, { promise, bypass: !!bypass });
  const cleanup = () => {
    if (inflightFetches.get(cacheKey)?.promise === promise) {
      inflightFetches.delete(cacheKey);
    }
  };
  // Avoid creating an unobserved rejected Promise from `promise.finally()`.
  void promise.then(cleanup, cleanup);

  return promise;
}
