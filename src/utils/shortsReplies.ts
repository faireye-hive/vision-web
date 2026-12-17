import type { HivePost } from '../services/hiveApi';

export function makePublishedShortReply(
  author: string, parent: HivePost, body: string, permlink: string, now = Date.now()
): HivePost {
  return {
    author, permlink, body,
    post_id: now,
    category: parent.category || 'shorts',
    parent_author: parent.author,
    parent_permlink: parent.permlink,
    root_author: parent.root_author || parent.author,
    root_permlink: parent.root_permlink || parent.permlink,
    title: '',
    created: new Date(now).toISOString(),
    depth: (parent.depth || 0) + 1,
    json_metadata: { app: 'nebulosa-web', format: 'markdown' },
    children: 0,
    net_rshares: 0,
    payout: 0,
    pending_payout_value: '0.000 HBD',
    is_paidout: false,
    author_reputation: 25,
    replies: [],
  };
}

const MAX_RECENT_REPLIES = 100;
const REPLY_TTL_MS = 10 * 60 * 1000;
const MAX_STORED_REPLY_CHARS = 128 * 1024;
const storageKey = (viewer: string) => `nebulosa:shorts-replies:${viewer}`;

export function readPublishedShortReplies(viewer?: string, now = Date.now()): HivePost[] {
  if (!viewer) return [];
  try {
    const raw = sessionStorage.getItem(storageKey(viewer));
    if (!raw || raw.length > MAX_STORED_REPLY_CHARS) return [];
    const rows: unknown = JSON.parse(raw);
    if (!Array.isArray(rows)) return [];
    const validText = (v: unknown) => typeof v === 'string' && !!v;
    return rows.filter(row => row?.author === viewer &&
      Number.isFinite(row.post_id) && row.post_id <= now && now - row.post_id < REPLY_TTL_MS &&
      validText(row.permlink) && validText(row.parent_author) && validText(row.parent_permlink) &&
      validText(row.body) && validText(row.created)
    ).slice(-MAX_RECENT_REPLIES);
  } catch { return []; }
}

export function storePublishedShortReply(reply: HivePost): void {
  // Only Keychain-acknowledged public comments, not drafts or private messages.
  // Tab-scoped and short-lived so a reload can ride out indexing lag.
  try {
    const rows = rememberPublishedShortReply(readPublishedShortReplies(reply.author), reply);
    let packed = JSON.stringify(rows);
    while (rows.length && packed.length > MAX_STORED_REPLY_CHARS) {
      rows.shift();
      packed = JSON.stringify(rows);
    }
    sessionStorage.setItem(storageKey(reply.author), packed);
  } catch { /* The in-memory copy can still show the reply if storage is unavailable. */ }
}

export function rememberPublishedShortReply(recent: HivePost[], reply: HivePost): HivePost[] {
  return recent.filter(post => post.author !== reply.author || post.permlink !== reply.permlink)
    .concat(reply).slice(-MAX_RECENT_REPLIES);
}

/** Only the active author sees their just-published replies until the index serves them.
 * Actual RPC rows, when present, always replace the locally acknowledged version. */
export function mergePublishedShortReplies(
  discussion: Record<string, HivePost>, recent: HivePost[], viewer?: string
): Record<string, HivePost> {
  const merged = { ...discussion };
  for (const post of recent) {
    if (post.author !== viewer) continue;
    const key = `${post.author}/${post.permlink}`;
    if (!merged[key]) merged[key] = post;
  }
  return merged;
}
