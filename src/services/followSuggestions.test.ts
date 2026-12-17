import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiCache } from './apiCache';
import { getFollowing, getRankedPosts, type HivePost } from './hiveApi';
import {
  candidatesFromPosts, eligibleFollowCandidates, EMPTY_FOLLOW_ROTATION, loadFollowCandidatePool,
  loadFollowExclusions, nextFollowRotation,
} from './followSuggestions';

vi.mock('./hiveApi', () => ({ getFollowing: vi.fn(), getRankedPosts: vi.fn() }));

const post = (author: string, extra: Partial<HivePost> = {}) => ({ author, ...extra } as HivePost);
const creators = Array.from({ length: 18 }, (_, i) => ({ username: 'creator' + i, community: 'hive-' + (i % 3) }));
const seed = 'test-day';

beforeEach(() => {
  vi.resetAllMocks();
  apiCache.clear();
});

describe('who to follow', () => {
  it('does not duplicate authors or recommend self, already followed or hidden accounts', () => {
    const posts = [
      post('@Creator1'), post('CREATOR1'), post('viewer'), post('followed'), post('muted'), post('bad/user'),
      post('adult', { is_nsfw: true }), post('hiddenpost', { stats: { hide: true } }),
    ];
    const eligible = eligibleFollowCandidates(candidatesFromPosts(posts),
      [{ username: 'viewer' }, { username: 'muted' }, { username: 'fallback' }], 'viewer', ['@Followed'], name => name === 'muted');
    expect(eligible.map(row => row.username)).toEqual(['creator1', 'fallback']);
  });

  it('rotates without repeats until needed and stays stable when inputs reorder or an unrelated render happens', () => {
    const first = nextFollowRotation(creators, EMPTY_FOLLOW_ROTATION, seed);
    const second = nextFollowRotation(creators, first, seed, true);
    const third = nextFollowRotation(creators, second, seed, true);
    expect(new Set([...first.current, ...second.current, ...third.current]).size).toBe(18);
    expect(nextFollowRotation([...creators].reverse(), second, seed)).toBe(second);
    expect(new Set(first.current.map(name => creators.find(row => row.username === name)?.community)).size).toBe(3);
  });

  it('fills only the vacated slot after following a displayed author', () => {
    const first = nextFollowRotation(creators, EMPTY_FOLLOW_ROTATION, seed);
    const toFollow = first.current[1];
    const remaining = creators.filter(row => row.username !== toFollow);
    const next = nextFollowRotation(remaining, first, seed);
    expect(next.current.slice(0, 5)).toEqual(first.current.filter(name => name !== toFollow));
    expect(next.current).not.toContain(toFollow);
    expect(next.current).toHaveLength(6);
  });

  it('duplicates only unavoidable rows when rotating small pools', () => {
    const small = creators.slice(0, 8);
    const a = nextFollowRotation(small, EMPTY_FOLLOW_ROTATION, seed);
    const b = nextFollowRotation(small, a, seed, true);
    expect(new Set([...a.current, ...b.current]).size).toBe(8);
  });

  it('shares a short-lived public pool and keeps an available source if the other rejects', async () => {
    vi.mocked(getRankedPosts).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([post('new-creator')]);
    const both = await Promise.all([loadFollowCandidatePool(), loadFollowCandidatePool()]);
    expect(both[0]).toEqual([{ username: 'new-creator' }]);
    expect(both[1]).toEqual(both[0]);
    await loadFollowCandidatePool();
    expect(getRankedPosts).toHaveBeenCalledTimes(2);
  });

  it('finds followed authors behind the first RPC page and stops on the inclusive short page', async () => {
    const names = Array.from({ length: 1000 }, (_, i) => 'follow' + i.toString().padStart(4, '0'));
    vi.mocked(getFollowing).mockResolvedValueOnce(names).mockResolvedValueOnce([names[999], 'writer']);
    const following = await loadFollowExclusions('viewer');
    expect(following.names).toContain('writer');
    expect(following.names).toHaveLength(1001);
    expect(following.verifiedThrough).toBeUndefined();
    expect(getFollowing).toHaveBeenLastCalledWith('viewer', names[999], 1000, false);
  });

  it('limits giant following lists to a verified prefix and bounds catalog requests', async () => {
    const paginated = (start: number) => Array.from({ length: 1000 }, (_, i) => 'follow' + (start + i).toString().padStart(4, '0'));
    vi.mocked(getFollowing).mockResolvedValueOnce(paginated(0)).mockResolvedValueOnce(paginated(999)).mockResolvedValueOnce(paginated(1998));
    const following = await loadFollowExclusions('viewer');
    expect(following.verifiedThrough).toBe('follow2997');
    expect(getFollowing).toHaveBeenCalledTimes(3);
  });
});
