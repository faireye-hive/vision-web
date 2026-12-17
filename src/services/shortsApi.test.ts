import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiCache } from './apiCache';
import { getAccountPosts, getDiscussion, hiveRpcCall, type HivePost } from './hiveApi';
import { getPeakSnapsContainers, loadRepliesToAccount, MAX_CONTAINER_AGE_MS } from './shortsApi';

vi.mock('./hiveApi', () => ({
  getAccountPosts: vi.fn(),
  getDiscussion: vi.fn(),
  getMutedAccounts: vi.fn(async () => []),
  hiveRpcCall: vi.fn(),
  NON_POST_PERMLINKS: new Set(),
}));

beforeEach(() => {
  apiCache.clear();
  vi.clearAllMocks();
});

describe('Shorts pagination', () => {
  const account = 'reader';
  const cursor = { author: account, permlink: 'first' };
  const first = { ...cursor, parent_author: 'peak.snaps', children: 1 } as HivePost;
  const older = { ...first, permlink: 'older' };

  it('does not re-open the discussion repeated by inclusive pagination', async () => {
    vi.mocked(getAccountPosts).mockResolvedValueOnce([first, older]);
    vi.mocked(getDiscussion).mockResolvedValueOnce({});
    const page = await loadRepliesToAccount(account, 2, false, cursor);
    expect(getDiscussion).toHaveBeenCalledTimes(1);
    expect(getDiscussion).toHaveBeenCalledWith(account, 'older', false);
    expect(page).toMatchObject({ hasMore: true, nextCursor: { author: account, permlink: 'older' } });
  });

  it('stops pagination when the RPC returns the same cursor', async () => {
    vi.mocked(getAccountPosts).mockResolvedValueOnce([first, first]);
    const page = await loadRepliesToAccount(account, 2, false, cursor);
    expect(page.hasMore).toBe(false);
    expect(getDiscussion).not.toHaveBeenCalled();
  });

  it('propagates an offline replies page so the same cursor can be retried manually', async () => {
    vi.mocked(getAccountPosts).mockRejectedValueOnce(new Error('offline'));
    await expect(loadRepliesToAccount(account, 20, false, cursor)).rejects.toThrow('offline');
  });

  it('does not cache an outage as a successful empty list', async () => {
    const container = { permlink: 'snap-container-test', created: new Date().toISOString() };
    vi.mocked(hiveRpcCall).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([container]);
    await expect(getPeakSnapsContainers()).rejects.toThrow('offline');
    await expect(getPeakSnapsContainers()).resolves.toMatchObject([container]);
    expect(hiveRpcCall).toHaveBeenCalledTimes(2);
  });

  it('respects the age horizon when paging, even if every container is old', async () => {
    const container = {
      permlink: 'snap-container-old',
      created: new Date(Date.now() - MAX_CONTAINER_AGE_MS - 1000).toISOString(),
    };
    vi.mocked(hiveRpcCall).mockResolvedValueOnce([container]).mockResolvedValueOnce([container]);
    await expect(getPeakSnapsContainers()).resolves.toMatchObject([container]);
    await expect(getPeakSnapsContainers(10, 'peak.snaps', 'snap-container-last')).resolves.toEqual([]);
  });
});
