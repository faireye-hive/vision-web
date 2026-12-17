import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HivePost } from '../services/hiveApi';
import {
  discussionKey, forgetIndexedReplies, indexPostDiscussion, pendingRepliesFor, rememberAcceptedReply, validPendingReplies,
} from './postReaderDiscussion';

function post(author: string, permlink: string, fields: Partial<HivePost> = {}): HivePost {
  return { author, permlink, children: 0, body: 'Reply text', ...fields } as HivePost;
}

const root = post('author', 'article', { children: 4, replies: ['bob/old', 'alice/first'] });
const first = post('alice', 'first', { parent_author: 'author', parent_permlink: 'article', replies: ['clara/another'] });
const second = post('bob', 'second', { parent_author: 'author', parent_permlink: 'article' });
const nested = post('clara', 'another', { parent_author: 'alice', parent_permlink: 'first' });
const nestedUnlisted = post('dan', 'new-child', { parent_author: 'alice', parent_permlink: 'first' });

describe('reader thread index', () => {
  it('finds all explicit children regardless of the root and child reply lists', () => {
    const tree = indexPostDiscussion(root, {
      'author/article': root, wrongRpcKey: first, 'bob/second': second, nested, nestedUnlisted,
    });
    expect(tree.visibleChildren.get('author/article')).toEqual([first, second]);
    expect(tree.visibleChildren.get('alice/first')).toEqual([nested, nestedUnlisted]);
    expect(tree.indexedCount).toBe(4);
  });

  it('uses listing aliases only as a hint and never imports wrong-parent or cyclic records', () => {
    const onlyHint = post('legacy', 'entry');
    const knownParent = post('clara', 'different', { parent_author: 'unseen', parent_permlink: 'parent' });
    const self = post('eve', 'cycle', { parent_author: 'eve', parent_permlink: 'cycle' });
    const tree = indexPostDiscussion({ ...root, replies: ['rpcAlias', 'clara/different', 'eve/cycle'] }, {
      rpcAlias: onlyHint, explicit: knownParent, cycle: self, duplicate: onlyHint,
    });
    expect(tree.visibleChildren.get('author/article')).toEqual([onlyHint]);
    expect(tree.indexedCount).toBe(1);
  });

  it('keeps moderation hidden counts separate, including replies under a hidden parent', () => {
    const tree = indexPostDiscussion(root, { first, second, nested, nestedUnlisted }, [], reply => reply.author === 'alice');
    expect(tree.visibleChildren.get('author/article')).toEqual([second]);
    expect(tree.visibleChildren.get('alice/first')).toBeUndefined();
    expect(tree.indexedCount).toBe(4);
    expect(tree.hiddenCount).toBe(3);
  });
});

describe('awaiting Hive indexing', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('stores only bounded accepted replies by root and account, recovers them, and drops them after exact indexing', () => {
    const memory = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => memory.set(key, value),
      removeItem: (key: string) => memory.delete(key),
    });
    const pending = {
      root: 'author/article', body: '#ciphertext-as-broadcast', category: 'hive',
      author: 'viewer', permlink: 'reply-1', parent_author: 'alice', parent_permlink: 'first', acceptedAt: Date.now(),
    };
    rememberAcceptedReply(pending);
    expect(pendingRepliesFor(root, 'other')).toEqual([]);
    expect(pendingRepliesFor(root, 'viewer')).toEqual([pending]);
    expect(pendingRepliesFor(first, 'viewer')).toEqual([pending]);
    const tree = indexPostDiscussion(root, { first }, pendingRepliesFor(root, 'viewer'));
    const reply = tree.visibleChildren.get('alice/first')![0];
    expect(reply.body).toBe(pending.body);
    expect(tree.pendingKeys.has(discussionKey(reply))).toBe(true);
    const confirmed = post('viewer', 'reply-1', { parent_author: 'alice', parent_permlink: 'first' });
    const settled = indexPostDiscussion(root, { first, confirmed }, pendingRepliesFor(root, 'viewer'));
    expect(settled.visibleChildren.get('alice/first')).toEqual([confirmed]);
    expect(settled.pendingCount).toBe(0);
    forgetIndexedReplies({ serverReply: confirmed });
    expect(pendingRepliesFor(root, 'viewer')).toEqual([]);
  });

  it('uses the same-tab memory fallback if storage reads work but writes are blocked', () => {
    vi.stubGlobal('sessionStorage', {
      getItem: () => null,
      setItem: () => { throw new Error('Quota exceeded'); },
      removeItem: () => {},
    });
    const reply = { root: 'author/article', body: 'Published reply', category: 'hive', author: 'viewer',
      permlink: 'over-quota', parent_author: 'author', parent_permlink: 'article', acceptedAt: Date.now() };
    rememberAcceptedReply(reply);
    expect(pendingRepliesFor(root, 'viewer')).toEqual([reply]);
    forgetIndexedReplies({ confirmed: post('viewer', 'over-quota') });
    expect(pendingRepliesFor(root, 'viewer')).toEqual([]);
  });

  it('discards malformed, oversized, expired and future records', () => {
    const now = 1_000_000;
    const reply = { root: 'author/article', body: 'text', category: 'hive', author: 'winner',
      permlink: 'pending-1', parent_author: 'author', parent_permlink: 'article', acceptedAt: now - 1 };
    expect(validPendingReplies([reply, null, {}, { ...reply, permlink: '/invalid' },
      { ...reply, acceptedAt: 0 }, { ...reply, acceptedAt: now + 5 },
      { ...reply, body: 'X'.repeat(70_000) }, { ...reply, root: 'bad/root/tail' },
    ], now)).toEqual([reply]);
    const many = Array.from({ length: 34 }, (_, i) => ({ ...reply, permlink: `pending-${i}`, acceptedAt: now - i }));
    expect(validPendingReplies(many, now)).toHaveLength(24);
  });
});
