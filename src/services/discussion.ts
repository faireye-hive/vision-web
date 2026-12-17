import type { HivePost } from './hiveApi';

interface PostRef { author: string; permlink: string }
export type DiscussionMap = Record<string, HivePost>;
export interface DiscussionReadOptions {
  /** Hivemind's advertised descendant count, before client-side moderation. */
  expectedChildren?: number;
  /** A successful Keychain write can be missing even when the old count matches. */
  expectedReply?: PostRef;
}

export class IncompleteDiscussionError extends Error {
  constructor(public readonly partial: DiscussionMap) {
    super('Hive returned an incomplete discussion. Try refreshing the replies.');
    this.name = 'IncompleteDiscussionError';
  }
}

type DiscussionReader = (node: string, method: string, params: unknown, timeout: number) => Promise<unknown>;
const MAX_RECOVERY_READS = 8;
const PER_READ_MS = 2800;
const DISCUSSION_DEADLINE_MS = 9500;
const keyFor = (author: string, permlink: string) => `${author.toLowerCase()}/${permlink}`;
const postKey = (post: PostRef) => keyFor(post.author, post.permlink);
const parentKey = (post: HivePost) => keyFor(post.parent_author || '', post.parent_permlink || '');
const count = (value: unknown) => Math.max(0, Math.trunc(Number(value) || 0));

function parsePost(value: unknown): HivePost | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const row = value as Partial<HivePost> & { id?: number; last_update?: string };
  if (typeof row.author !== 'string' || !row.author ||
      typeof row.permlink !== 'string' || !row.permlink || typeof row.body !== 'string') return undefined;
  // Condenser and Bridge use different names/units for some fields. Keep
  // Bridge's community and moderation metadata when it supplied the row.
  return {
    ...row,
    author: row.author,
    permlink: row.permlink,
    body: row.body,
    post_id: Number(row.post_id || row.id) || 0,
    created: typeof row.created === 'string' ? row.created : '',
    updated: row.updated ?? row.last_update,
    category: typeof row.category === 'string' ? row.category : '',
    title: typeof row.title === 'string' ? row.title : '',
    parent_author: typeof row.parent_author === 'string' ? row.parent_author : '',
    parent_permlink: typeof row.parent_permlink === 'string' ? row.parent_permlink : '',
    json_metadata: typeof row.json_metadata === 'object' || typeof row.json_metadata === 'string' ? row.json_metadata ?? {} : {},
    children: count(row.children),
    depth: count(row.depth),
    net_rshares: Number(row.net_rshares) || 0,
    is_paidout: Boolean(row.is_paidout),
    payout: Number(row.payout) || parseFloat(row.pending_payout_value || '') || 0,
    pending_payout_value: row.pending_payout_value || '0.000 HBD',
    author_reputation: Number(row.author_reputation) || 0,
    active_votes: Array.isArray(row.active_votes) ? row.active_votes : [],
    replies: Array.isArray(row.replies) ? row.replies.filter(k => typeof k === 'string') : [],
  };
}

/** Only actual parent links count. An indexed replies array can be stale or incomplete. */
function inspect(map: DiscussionMap, rootKey: string, options: DiscussionReadOptions) {
  const root = map[rootKey];
  const direct = new Map<string, string[]>();
  for (const [key, row] of Object.entries(map)) {
    if (key === rootKey) continue;
    const parent = parentKey(row);
    if (!map[parent]) continue;
    const children = direct.get(parent);
    if (children) children.push(key);
    else direct.set(parent, [key]);
  }
  const keys = root ? [rootKey] : [];
  const reachable = new Set(keys);
  for (let i = 0; i < keys.length; i++) {
    for (const child of direct.get(keys[i]) ?? []) {
      if (reachable.has(child)) continue;
      reachable.add(child);
      keys.push(child);
    }
  }
  const missing = new Set<string>();
  const counts = new Map<string, number>();
  const thread: DiscussionMap = Object.create(null);
  for (let i = keys.length - 1; i >= 0; i--) {
    const key = keys[i];
    const row = map[key];
    const children = direct.get(key) ?? [];
    const n = children.reduce((n, child) => n + 1 + (counts.get(child) ?? 0), 0);
    counts.set(key, n);
    if (n < count(row.children) || row.replies?.some(ref => !reachable.has(ref.toLowerCase()))) missing.add(key);
    thread[key] = { ...row, replies: children };
  }
  const total = Math.max(0, keys.length - 1);
  return {
    missing,
    keys,
    total,
    thread,
    complete: !!root && !missing.size && total >= count(options.expectedChildren) &&
      (!options.expectedReply || reachable.has(postKey(options.expectedReply))),
  };
}

export function discussionMatches(map: DiscussionMap, root: PostRef, options: DiscussionReadOptions): boolean {
  return inspect(map, postKey(root), options).complete;
}

export async function readDiscussion(
  root: PostRef,
  nodes: string[],
  read: DiscussionReader,
  options: DiscussionReadOptions,
  refresh: boolean
): Promise<DiscussionMap> {
  const rootKey = postKey(root);
  const map: DiscussionMap = Object.create(null);
  let attempts = 0;
  const deadline = Date.now() + DISCUSSION_DEADLINE_MS;
  const readOnce = async (node: string, method: string, params: unknown): Promise<unknown> => {
    const remaining = deadline - Date.now();
    if (attempts >= MAX_RECOVERY_READS || remaining <= 0) return undefined;
    attempts++;
    try {
      return await read(node, method, params, Math.min(PER_READ_MS, remaining));
    } catch {
      return undefined;
    }
  };
  const indexed = async (node: string) => {
    const raw = await readOnce(node, 'bridge.get_discussion', root);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
    for (const value of Object.values(raw)) {
      const row = parsePost(value);
      if (!row) continue;
      const key = postKey(row);
      const existing = map[key];
      // Preserve moderation fields reported by either indexed node.
      map[key] = existing ? { ...row, ...existing, children: Math.max(row.children, existing.children),
        replies: [...new Set([...(existing.replies ?? []), ...(row.replies ?? [])])] } : row;
    }
  };
  const directReplies = async (node: string, parent: PostRef): Promise<boolean> => {
    const raw = await readOnce(node, 'condenser_api.get_content_replies', [parent.author, parent.permlink]);
    if (!Array.isArray(raw)) return false;
    const key = postKey(parent);
    for (const item of raw) {
      const row = parsePost(item);
      if (!row || parentKey(row) !== key || postKey(row) === rootKey || postKey(row) === key) continue;
      const id = postKey(row);
      const previous = map[id];
      if (!previous) map[id] = row;
      else if (row.children > previous.children) map[id] = { ...previous, children: row.children };
    }
    return true;
  };

  for (const node of nodes) {
    await indexed(node);
    let current = inspect(map, rootKey, options);
    if (current.complete && (!refresh || current.total > 0)) return current.thread;

    // Reserve a bounded share of the budget for the alternate node.
    const first = node === nodes[0];
    const thisNodeLimit = first && nodes.length > 1 ? 4 : MAX_RECOVERY_READS;
    const mayRead = () => attempts < thisNodeLimit && Date.now() < deadline;
    if (!map[rootKey] && mayRead()) {
      const row = parsePost(await readOnce(node, 'condenser_api.get_content', [root.author, root.permlink]));
      if (row && postKey(row) === rootKey) map[rootKey] = row;
    }
    const target = options.expectedReply;
    if (target && !map[postKey(target)] && mayRead()) {
      const row = parsePost(await readOnce(node, 'condenser_api.get_content', [target.author, target.permlink]));
      if (row && postKey(row) === postKey(target)) map[postKey(row)] = row;
      current = inspect(map, rootKey, options);
      if (current.complete) return current.thread;
    }
    if (!mayRead()) continue;
    const checkedRoot = await directReplies(node, root);
    current = inspect(map, rootKey, options);
    if (current.complete && checkedRoot) return current.thread;

    // Confirm only branches with evidence of omitted descendants; do not
    // crawl every comment on a large thread, nor follow dangling/cyclic keys.
    const checked = new Set([rootKey]);
    while (mayRead()) {
      const next = current.keys.find(key => current.missing.has(key) && !checked.has(key));
      if (!next) break;
      checked.add(next);
      await directReplies(node, map[next]);
      current = inspect(map, rootKey, options);
      if (current.complete) return current.thread;
    }
  }

  // Usable rows go back to the view, but this isn't a verified empty thread
  // and must not replace a complete cached copy.
  throw new IncompleteDiscussionError(inspect(map, rootKey, options).thread);
}
