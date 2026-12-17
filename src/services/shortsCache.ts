import type { HivePost } from './hiveApi';
import type { ShortsPagination, ShortsPageStatus } from './shortsPagination';

interface FeedCacheData {
  snaps: HivePost[];
  progress: ShortsPagination;
  status: ShortsPageStatus;
  discussionMap: Record<string, HivePost>;
  timestamp: number;
}

interface RepliesCacheData {
  replies: HivePost[];
  timestamp: number;
}

// A v1 cache inferred its cursor from the displayed posts, so empty and
// truncated containers could not be restored faithfully.
const FEED_CACHE_KEY = 'nebulosa_shorts_feed_cache_v2';
const LEGACY_FEED_CACHE_KEY = 'nebulosa_shorts_feed_cache';
const MAX_PERSISTED_SNAPS = 100;
const REPLIES_CACHE_PREFIX = 'nebulosa_shorts_replies_';
const FEED_CACHE_DURATION = 1000 * 60 * 10; // 10 minutes
const REPLIES_CACHE_DURATION = 1000 * 60 * 5; // 5 minutes
const MAX_CACHED_REPLY_ACCOUNTS = 5;

// In-memory cache for fastest synchronous access
let memoryFeedCache: FeedCacheData | null = null;
let memoryRepliesCache: Record<string, RepliesCacheData> = {};

function safeSessionGet(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSessionSet(key: string, value: string): void {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // SessionStorage may fail on quota or incognito mode
  }
}

function safeSessionRemove(key: string): void {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Ignore
  }
}

function trimOldest<T extends { timestamp: number }>(cache: Record<string, T>, limit: number): void {
  const now = Date.now();
  for (const [key, value] of Object.entries(cache)) {
    if (now - value.timestamp > FEED_CACHE_DURATION) delete cache[key];
  }
  while (Object.keys(cache).length > limit) {
    const oldestKey = Object.keys(cache)[0];
    if (!oldestKey) break;
    delete cache[oldestKey];
  }
}

// ================= SHORTS FEED CACHE =================

export const getCachedShortsFeed = (): FeedCacheData | null => {
  if (memoryFeedCache && Date.now() - memoryFeedCache.timestamp < FEED_CACHE_DURATION) return memoryFeedCache;
  memoryFeedCache = null;

  safeSessionRemove(LEGACY_FEED_CACHE_KEY);
  const raw = safeSessionGet(FEED_CACHE_KEY);
  if (!raw) return null;
  try {
    const parsed: FeedCacheData = JSON.parse(raw);
    if (Date.now() - parsed.timestamp < FEED_CACHE_DURATION && Array.isArray(parsed.snaps) &&
        Array.isArray(parsed.progress?.readCursors) && Array.isArray(parsed.progress?.containers) &&
        Number.isInteger(parsed.progress?.nextIndex) && parsed.progress.nextIndex >= 0 &&
        parsed.progress.nextIndex <= parsed.progress.containers.length &&
        ['ready', 'manual', 'end'].includes(parsed.status)) {
      parsed.discussionMap = {};
      memoryFeedCache = parsed;
      return parsed;
    }
  } catch {
    // Ignore unreadable caches.
  }
  safeSessionRemove(FEED_CACHE_KEY);
  return null;
};

export const setCachedShortsFeed = (
  snaps: HivePost[],
  progress: ShortsPagination,
  status: ShortsPageStatus,
  discussionMap: Record<string, HivePost>,
  replacePersisted = false
): void => {
  const data: FeedCacheData = { snaps, progress, status, discussionMap, timestamp: Date.now() };
  memoryFeedCache = data;

  if (replacePersisted) safeSessionRemove(FEED_CACHE_KEY);
  // Retain the last lossless, explicitly scanned snapshot. A 100-post
  // preview paired with a cursor past those posts would silently bury them.
  if (status === 'retry' || snaps.length > MAX_PERSISTED_SNAPS) return;
  try {
    safeSessionSet(FEED_CACHE_KEY, JSON.stringify({ ...data, discussionMap: {} }));
  } catch {
    // Ignore serialization or quota issues.
  }
};

// ================= SHORTS REPLIES CACHE =================

export const getCachedReplies = (account: string): HivePost[] | null => {
  const clean = account.replace(/^@/, '').trim().toLowerCase();
  if (!clean) return null;

  // 1. Memory check
  const mem = memoryRepliesCache[clean];
  if (mem && Date.now() - mem.timestamp < REPLIES_CACHE_DURATION) {
    delete memoryRepliesCache[clean];
    memoryRepliesCache[clean] = mem;
    return mem.replies;
  }
  if (mem) delete memoryRepliesCache[clean];

  // 2. SessionStorage check
  const raw = safeSessionGet(`${REPLIES_CACHE_PREFIX}${clean}`);
  if (raw) {
    try {
      const parsed: RepliesCacheData = JSON.parse(raw);
      if (Date.now() - parsed.timestamp < REPLIES_CACHE_DURATION && Array.isArray(parsed.replies)) {
        memoryRepliesCache[clean] = parsed;
        trimOldest(memoryRepliesCache, MAX_CACHED_REPLY_ACCOUNTS);
        return parsed.replies;
      }
    } catch {
      safeSessionRemove(`${REPLIES_CACHE_PREFIX}${clean}`);
    }
  }

  return null;
};

export const setCachedReplies = (account: string, replies: HivePost[]): void => {
  const clean = account.replace(/^@/, '').trim().toLowerCase();
  if (!clean) return;

  const data: RepliesCacheData = {
    replies,
    timestamp: Date.now()
  };

  memoryRepliesCache[clean] = data;
  trimOldest(memoryRepliesCache, MAX_CACHED_REPLY_ACCOUNTS);

  try {
    safeSessionSet(`${REPLIES_CACHE_PREFIX}${clean}`, JSON.stringify(data));
    const cachedKeys: Array<{ key: string; timestamp: number }> = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i);
      if (!key?.startsWith(REPLIES_CACHE_PREFIX)) continue;
      try {
        const entry = JSON.parse(sessionStorage.getItem(key) || 'null') as RepliesCacheData | null;
        if (!entry || !Array.isArray(entry.replies) || Date.now() - entry.timestamp >= REPLIES_CACHE_DURATION) {
          safeSessionRemove(key);
        } else {
          cachedKeys.push({ key, timestamp: entry.timestamp });
        }
      } catch {
        safeSessionRemove(key);
      }
    }
    cachedKeys.sort((a, b) => b.timestamp - a.timestamp);
    cachedKeys.slice(MAX_CACHED_REPLY_ACCOUNTS).forEach(({ key }) => safeSessionRemove(key));
  } catch {
    // Ignore quota issues
  }
};

// ================= CLEAR CACHE =================

export const clearShortsCache = (): void => {
  memoryFeedCache = null;
  memoryRepliesCache = {};
  safeSessionRemove(FEED_CACHE_KEY);
  safeSessionRemove(LEGACY_FEED_CACHE_KEY);
  try {
    const keys: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i);
      if (key?.startsWith(REPLIES_CACHE_PREFIX)) keys.push(key);
    }
    keys.forEach(safeSessionRemove);
  } catch {
    // SessionStorage may be disabled.
  }
};
