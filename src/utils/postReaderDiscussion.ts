import type { HivePost } from '../services/hiveApi';

type PostId = Pick<HivePost, 'author' | 'permlink'>;
type Discussion = Record<string, HivePost>;
export const discussionKey = ({ author, permlink }: PostId): string => `${author.toLowerCase().replace(/^@/, '')}/${permlink}`;

export interface PendingPostReply {
  root: string;
  author: string;
  permlink: string;
  parent_author: string;
  parent_permlink: string;
  category: string;
  body: string;
  acceptedAt: number;
}

/** Short-lived confirmation UI only. Never write drafts or Keychain response data here. */
const PENDING_KEY = 'nebulosa:accepted-discussion-replies';
const PENDING_TTL = 15 * 60_000;
const MAX_PENDING = 24;
export const MAX_PENDING_REPLY_BODY = 64_000;
let pendingInMemory: PendingPostReply[] = [];
let storageWriteFailed = false;
const validAuthor = (value: unknown): value is string => typeof value === 'string' && /^[a-z][a-z0-9.-]{1,15}$/.test(value);
const validPermlink = (value: unknown): value is string => typeof value === 'string' && /^[a-z0-9-]{1,256}$/.test(value);

export function validPendingReplies(input: unknown, now = Date.now()): PendingPostReply[] {
  if (!Array.isArray(input)) return [];
  const rows = new Map<string, PendingPostReply>();
  for (const value of input) {
    if (!value || typeof value !== 'object') continue;
    const row = value as Partial<PendingPostReply>;
    if (!validAuthor(row.author) || !validPermlink(row.permlink) || !validAuthor(row.parent_author)
      || !validPermlink(row.parent_permlink) || typeof row.root !== 'string' || typeof row.category !== 'string'
      || typeof row.body !== 'string' || !row.body || row.body.length > MAX_PENDING_REPLY_BODY
      || typeof row.acceptedAt !== 'number' || !Number.isFinite(row.acceptedAt)
      || row.acceptedAt > now || now - row.acceptedAt > PENDING_TTL) continue;
    const [rootAuthor, rootPermlink, extra] = row.root.split('/');
    if (extra !== undefined || !validAuthor(rootAuthor) || !validPermlink(rootPermlink)) continue;
    rows.set(discussionKey({ author: row.author, permlink: row.permlink }), row as PendingPostReply);
  }
  return [...rows.values()].sort((a, b) => b.acceptedAt - a.acceptedAt).slice(0, MAX_PENDING);
}

function readPending(): PendingPostReply[] {
  if (storageWriteFailed) return validPendingReplies(pendingInMemory);
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    const rows = validPendingReplies(parsed);
    if (!Array.isArray(parsed) || rows.length !== parsed.length) writePending(rows);
    return rows;
  } catch {
    return validPendingReplies(pendingInMemory);
  }
}

function writePending(rows: PendingPostReply[]): void {
  pendingInMemory = validPendingReplies(rows);
  try {
    if (pendingInMemory.length) sessionStorage.setItem(PENDING_KEY, JSON.stringify(pendingInMemory));
    else sessionStorage.removeItem(PENDING_KEY);
    storageWriteFailed = false;
  } catch {
    storageWriteFailed = true;
  }
}

export function rememberAcceptedReply(reply: PendingPostReply): void {
  writePending([...readPending(), reply]);
}

export function pendingRepliesFor(root: PostId, viewer?: string): PendingPostReply[] {
  if (!viewer) return [];
  const key = discussionKey(root);
  return readPending().filter(row => row.author === viewer.toLowerCase() &&
    (row.root === key || discussionKey({ author: row.parent_author, permlink: row.parent_permlink }) === key));
}

export function forgetIndexedReplies(discussion: Discussion): void {
  const rows = readPending();
  if (!rows.length) return;
  const keys = new Set(Object.values(discussion).filter(isPostId).map(discussionKey));
  const stillPending = rows.filter(row => !keys.has(discussionKey(row)));
  if (stillPending.length !== rows.length) writePending(stillPending);
}

function isPostId(item: unknown): item is HivePost {
  return Boolean(item && typeof item === 'object' && 'author' in item && typeof item.author === 'string'
    && 'permlink' in item && typeof item.permlink === 'string' && item.author && item.permlink);
}

function pendingPost(row: PendingPostReply): HivePost {
  const [root_author, root_permlink] = row.root.split('/');
  return {
    post_id: 0, author: row.author, permlink: row.permlink, parent_author: row.parent_author,
    parent_permlink: row.parent_permlink, root_author, root_permlink, body: row.body, title: '',
    depth: 1, category: row.category, json_metadata: {}, children: 0, net_rshares: 0, payout: 0,
    pending_payout_value: '0.000 HBD', is_paidout: false, author_reputation: 0,
    created: new Date(row.acceptedAt).toISOString(),
  };
}

/** Edges are primarily the reply's parent metadata; reply arrays are only a fallback for omitted edges. */
export function indexPostDiscussion(root: HivePost, discussion: Discussion, pending: PendingPostReply[] = [],
  isHidden: (post: HivePost) => boolean = () => false) {
  const rootKey = discussionKey(root);
  const byKey = new Map<string, HivePost>([[rootKey, root]]);
  const aliases = new Map<string, string>();
  for (const [key, post] of Object.entries(discussion)) {
    if (!isPostId(post)) continue;
    const canonical = discussionKey(post);
    byKey.set(canonical, post);
    aliases.set(key, canonical);
  }

  const pendingKeys = new Set<string>();
  for (const row of pending) {
    const key = discussionKey(row);
    if (!byKey.has(key)) {
      byKey.set(key, pendingPost(row));
      pendingKeys.add(key);
    }
  }

  const parentHints = new Map<string, string | null>();
  for (const [key, post] of byKey) {
    if (!Array.isArray(post.replies)) continue;
    for (const rawChild of post.replies) {
      if (typeof rawChild !== 'string') continue;
      const child = aliases.get(rawChild) ?? rawChild.replace(/^@/, '');
      const hint = parentHints.get(child);
      parentHints.set(child, hint === undefined || hint === key ? key : null);
    }
  }

  const edges = new Map<string, HivePost[]>();
  for (const [key, post] of byKey) {
    if (key === rootKey) continue;
    // Explicit parent fields win even if that parent was absent from this RPC response.
    const parent = post.parent_author && post.parent_permlink
      ? discussionKey({ author: post.parent_author, permlink: post.parent_permlink })
      : parentHints.get(key);
    if (!parent || parent === key || !byKey.has(parent)) continue;
    const children = edges.get(parent) ?? [];
    children.push(post);
    edges.set(parent, children);
  }

  const visibleChildren = new Map<string, HivePost[]>();
  const queue = [{ key: rootKey, hidden: false }];
  const visited = new Set([rootKey]);
  let hiddenCount = 0;
  let pendingCount = 0;
  let firstPending: PostId | undefined;
  for (const { key, hidden } of queue) {
    for (const reply of edges.get(key) ?? []) {
      const child = discussionKey(reply);
      if (visited.has(child)) continue;
      visited.add(child);
      const hiddenChild = hidden || isHidden(reply);
      queue.push({ key: child, hidden: hiddenChild });
      if (pendingKeys.has(child)) {
        pendingCount++;
        firstPending ??= reply;
      }
      if (hiddenChild) {
        hiddenCount++;
      } else {
        const children = visibleChildren.get(key) ?? [];
        children.push(reply);
        visibleChildren.set(key, children);
      }
    }
  }
  return { visibleChildren, pendingKeys, indexedCount: visited.size - 1 - pendingCount, pendingCount,
    hiddenCount, firstPending, reportedCount: Number(byKey.get(rootKey)?.children) || 0 };
}
