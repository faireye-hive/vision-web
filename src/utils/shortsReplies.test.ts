import { describe, expect, it, vi } from 'vitest';
import { buildCommentTree } from '../services/shortsApi';
import type { HivePost } from '../services/hiveApi';
import { makePublishedShortReply, mergePublishedShortReplies, readPublishedShortReplies, rememberPublishedShortReply, storePublishedShortReply } from './shortsReplies';

const root = {
  author: 'alice', permlink: 'snap', depth: 1, category: 'snaps',
  root_author: 'peak.snaps', root_permlink: 'container',
} as HivePost;
const direct = makePublishedShortReply('bob', root, 'Direct reply', 'official-1', 1000);
const nested = makePublishedShortReply('bob', direct, 'Nested reply', 'official-2', 2000);

describe('just-published Shorts replies', () => {
  it('attaches direct and nested replies to the published parent even while the RPC is stale', () => {
    const merged = mergePublishedShortReplies({ 'alice/snap': root }, [direct, nested], 'bob');
    const tree = buildCommentTree('alice', 'snap', merged);
    expect(tree).toHaveLength(1);
    expect(tree[0].comment).toMatchObject({ permlink: 'official-1', parent_author: 'alice', parent_permlink: 'snap' });
    expect(tree[0].replies[0].comment).toMatchObject({
      permlink: 'official-2', parent_author: 'bob', parent_permlink: 'official-1', root_permlink: 'container'
    });
  });

  it('does not duplicate a reply once the real permlink appears in the index', () => {
    const indexed = { ...direct, author_reputation: 78, post_id: 4100 };
    const merged = mergePublishedShortReplies({ 'alice/snap': root, 'bob/official-1': indexed }, [direct, nested], 'bob');
    const tree = buildCommentTree('alice', 'snap', merged);
    expect(tree).toHaveLength(1);
    expect(tree[0].comment).toBe(indexed);
    expect(tree[0].replies).toHaveLength(1);
  });

  it('survives a tab reload only for the active account and expires after 10 minutes', () => {
    const backing = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      setItem: (key: string, data: string) => backing.set(key, data),
      getItem: (key: string) => backing.get(key)
    });
    const now = Date.now();
    const published = makePublishedShortReply('bob', root, 'Public acknowledged reply', 'official-10', now);
    try {
      storePublishedShortReply(published);
      expect(readPublishedShortReplies('bob', now + 15_000)).toEqual([published]);
      expect(readPublishedShortReplies('carol', now + 15_000)).toEqual([]);
      expect(readPublishedShortReplies('bob', now + 600_000)).toEqual([]);
    } finally { vi.unstubAllGlobals(); }
  });

  it('does not mix local history across accounts and bounds the retained rows', () => {
    let recent: HivePost[] = [];
    for (let i = 0; i < 125; i++) {
      recent = rememberPublishedShortReply(recent, { ...direct, permlink: 'official-' + i });
    }
    expect(recent).toHaveLength(100);
    expect(recent[0].permlink).toBe('official-25');
    expect(rememberPublishedShortReply(recent, recent[0]).at(-1)?.permlink).toBe('official-25');
    expect(mergePublishedShortReplies({}, recent, 'carol')).toEqual({});
    expect(mergePublishedShortReplies({}, recent)).toEqual({});
  });
});
