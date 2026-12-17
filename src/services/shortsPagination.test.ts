import { describe, expect, it, vi } from 'vitest';
import type { HivePost } from './hiveApi';
import type { PeakSnapsContainer, PeakSnapsCursor } from './shortsApi';
import { initialShortsPagination, scanShortsContainers } from './shortsPagination';

const container = (n: number): PeakSnapsContainer => ({
  author: 'peak.snaps', permlink: `snap-container-${n}`, title: '', created: new Date().toISOString(),
  children: 0, payout: 0
});
const c1 = container(1), c2 = container(2), c3 = container(3);
const snap = { author: 'writer', permlink: 'short-reply' } as HivePost;
const result = (target: PeakSnapsContainer, snaps: HivePost[] = []) => ({ container: target, snaps, discussionMap: {} });
const isCurrent = () => true;

describe('bounded Shorts scanning', () => {
  it('finds the first nonempty older container even when the viewport has no cards', async () => {
    const page = vi.fn(async () => ({ containers: [c1, c2, c3], nextCursor: null }));
    const replies = vi.fn(async target => result(target, target === c3 ? [snap] : []));
    const feed = await scanShortsContainers(initialShortsPagination(), [], { page, replies, isCurrent });
    expect(feed).toMatchObject({ posts: [snap], status: 'end', progress: { nextIndex: 3 } });
    expect(replies.mock.calls.map(([target]) => target)).toEqual([c1, c2, c3]);
  });

  it('limits reads and resumes after empty containers instead of repeating them', async () => {
    const all = Array.from({ length: 9 }, (_, i) => container(i + 1));
    const page = vi.fn(async () => ({ containers: all, nextCursor: null }));
    const replies = vi.fn(async target => result(target));
    const readers = { page, replies, isCurrent };
    const first = await scanShortsContainers(initialShortsPagination(), [], readers);
    expect(first).toMatchObject({ posts: [], status: 'manual', progress: { nextIndex: 3 } });
    expect(page.mock.calls.length + replies.mock.calls.length).toBe(4);
    const second = await scanShortsContainers(first.progress, [], readers);
    expect(second).toMatchObject({ posts: [], status: 'manual', progress: { nextIndex: 7 } });
    expect(new Set(replies.mock.calls.map(([target]) => target)).size).toBe(7);
  });

  it('stops a cursor cycle, never refetches duplicate containers', async () => {
    const page = vi.fn(async (cursor: PeakSnapsCursor | null) => ({
      containers: [c1], nextCursor: cursor === c2 ? c1 : c2
    })).mockResolvedValueOnce({ containers: [c1, c1], nextCursor: c1 });
    const replies = vi.fn(async target => result(target));
    const feed = await scanShortsContainers(initialShortsPagination(), [], { page, replies, isCurrent });
    expect(replies).toHaveBeenCalledTimes(1);
    expect(feed.status).toBe('end');
    expect(page.mock.calls.map(([cursor]) => cursor)).toEqual([null, c1, c2]);
  });

  it('preserves progress before failure and retries only that target', async () => {
    const page = vi.fn(async () => ({ containers: [c1, c2, c3], nextCursor: null }));
    const offline = new Error('offline');
    const replies = vi.fn(async target => result(target, target === c2 ? [snap] : []))
      .mockResolvedValueOnce(result(c1)).mockRejectedValueOnce(offline);
    const readers = { page, replies, isCurrent };
    const initial = await scanShortsContainers(initialShortsPagination(), [], readers);
    expect(initial).toMatchObject({ status: 'retry', error: offline, progress: { nextIndex: 1 } });
    const retry = await scanShortsContainers(initial.progress, [], readers);
    expect(retry).toMatchObject({ status: 'ready', posts: [snap], progress: { nextIndex: 2 } });
    expect(page).toHaveBeenCalledTimes(1);
    expect(replies.mock.calls.map(([target]) => target)).toEqual([c1, c2, c2]);
  });
});
