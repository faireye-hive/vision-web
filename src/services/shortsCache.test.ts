import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HivePost } from './hiveApi';

const legacy = 'nebulosa_shorts_feed_cache';
const storage = new Map<string, string>();
const container = { author: 'peak.snaps', permlink: 'snap-container-one', created: new Date().toISOString(), title: '', children: 0, payout: 0 };
const progress = { containers: [container], nextCursor: container, nextIndex: 1, readCursors: [''] };
const post = (index: number) => ({ author: 'writer', permlink: String(index), parent_permlink: container.permlink }) as HivePost;

beforeEach(() => {
  storage.clear();
  vi.resetModules();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key)
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('Shorts checkpoint persistence', () => {
  it('restores scanned progress even when all scanned containers are empty', async () => {
    const first = await import('./shortsCache');
    first.setCachedShortsFeed([], progress, 'manual', {});
    vi.resetModules();
    const reloaded = await import('./shortsCache');
    expect(reloaded.getCachedShortsFeed()).toMatchObject({ snaps: [], progress, status: 'manual' });
  });

  it('restores the last complete checkpoint rather than pairing trimmed posts with an advanced cursor', async () => {
    const first = await import('./shortsCache');
    first.setCachedShortsFeed([post(1)], progress, 'ready', {});
    const next = { ...progress, containers: [...progress.containers, { ...container, permlink: 'snap-container-two' }], nextIndex: 2 };
    first.setCachedShortsFeed(Array.from({ length: 101 }, (_, i) => post(i + 1)), next, 'ready', {});
    expect(first.getCachedShortsFeed()).toMatchObject({ progress: next });
    vi.resetModules();
    const reloaded = await import('./shortsCache');
    expect(reloaded.getCachedShortsFeed()).toMatchObject({ snaps: [post(1)], progress });
  });

  it('ignores old session feeds that never recorded actual scan progress', async () => {
    storage.set(legacy, JSON.stringify({ snaps: [post(1)], timestamp: Date.now(), containers: [container] }));
    const cache = await import('./shortsCache');
    expect(cache.getCachedShortsFeed()).toBeNull();
    expect(storage.has(legacy)).toBe(false);
  });
});
