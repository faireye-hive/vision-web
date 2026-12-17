import { createShortsHashtagPattern, normalizeShortsTag } from '../utils/shortsNoiseFilter';
import { getCleanSnapText } from '../utils/snapText';
import { isNsfwContent } from '../utils/nsfw';
export { getCleanSnapText, getCleanSnapTextLength } from '../utils/snapText';
/**
 * SHORTS API SERVICE
 *
 * Powers the Twitter/microblogging "Shorts" feed by retrieving short-form
 * community snaps published to the Hive blockchain under @peak.snaps container posts.
 *
 * Architecture:
 * 1. @peak.snaps posts periodic container posts (depth 0).
 * 2. Community members publish short-form snaps as top-level comments (depth 1).
 * 3. Replies to snaps are subcomments (depth >= 2).
 * 4. As users scroll to the end of a container's snaps, the next container is automatically loaded.
 */

import { hiveRpcCall, HivePost, getDiscussion, getAccountPosts, getFollowedCommentsFeed, getMutedAccounts, getActiveNode, NON_POST_PERMLINKS } from './hiveApi';
import { fetchWithCache, apiCache, CACHE_TTL } from './apiCache';
import { IncompleteDiscussionError } from './discussion';
import {
  extract3SpeakVideoIds,
  extract3SpeakThumbnailFromHive,
  is3SpeakThumbnail,
  getCached3SpeakData
} from '../utils/videoEmbeds';

function hiveTime(value: string | undefined): number {
  if (!value) return 0;
  const safe = value.endsWith('Z') ? value : `${value}Z`;
  const time = new Date(safe).getTime();
  return Number.isNaN(time) ? 0 : time;
}

export interface PeakSnapsContainer {
  author: string;
  permlink: string;
  title: string;
  created: string;
  children: number;
  payout: number;
  is_paidout?: boolean;
}

export interface PeakSnapsCursor {
  author: string;
  permlink: string;
}

export interface PeakSnapsContainerPage {
  containers: PeakSnapsContainer[];
  nextCursor: PeakSnapsCursor | null;
}

export interface ContainerSnapsResult {
  container: PeakSnapsContainer;
  snaps: HivePost[];
  discussionMap: Record<string, HivePost>;
}

/**
 * Fetch container posts published by @peak.snaps
 */
function isSnapComment(post: HivePost): boolean {
  return (post.parent_author || '').toLowerCase() === 'peak.snaps';
}

// Maximum age for snap containers (3 to 5 days horizon)
export const MAX_CONTAINER_DAYS = 5;
export const MAX_CONTAINER_AGE_MS = MAX_CONTAINER_DAYS * 24 * 60 * 60 * 1000;

// Official Peak Snaps Community on Hive
export const PEAK_SNAPS_COMMUNITY = 'hive-124838';
export const MAX_REPLIES_DAYS = 3;
export const MAX_REPLIES_AGE_MS = MAX_REPLIES_DAYS * 24 * 60 * 60 * 1000;

/**
 * Checks if a reply post was made inside the Peak Snaps community.
 * Verifies:
 * - community: "hive-124838"
 * - category: "hive-124838"
 * - url: contains "/hive-124838/@peak.snaps/snap-container-"
 * - root_author / parent_author: "peak.snaps"
 * - root_permlink / parent_permlink: starts with "snap-container-"
 */
export function isPeakSnapReply(post: HivePost): boolean {
  if (!post) return false;

  const community = (post.community || '').toLowerCase();
  const category = (post.category || '').toLowerCase();
  const url = (post.url || '').toLowerCase();
  const rootAuthor = (post.root_author || '').toLowerCase();
  const rootPermlink = (post.root_permlink || '').toLowerCase();
  const parentAuthor = (post.parent_author || '').toLowerCase();
  const parentPermlink = (post.parent_permlink || '').toLowerCase();

  // 1. Peak Snaps official community ID check
  if (community === PEAK_SNAPS_COMMUNITY || category === PEAK_SNAPS_COMMUNITY) {
    return true;
  }

  // 2. URL containing /hive-124838/@peak.snaps/snap-container-
  if (
    url.includes(PEAK_SNAPS_COMMUNITY) ||
    url.includes('/@peak.snaps/snap-container-') ||
    url.includes('snap-container-')
  ) {
    return true;
  }

  // 3. Root author or parent author is peak.snaps
  if (rootAuthor === 'peak.snaps' || parentAuthor === 'peak.snaps') {
    return true;
  }

  // 4. Root or parent permlink is a snap-container
  if (rootPermlink.startsWith('snap-container-') || parentPermlink.startsWith('snap-container-')) {
    return true;
  }

  return false;
}

/**
 * Snaps written by followed accounts, from the same cached comments feed used
 * by the main Feed. The caller can raise `limit` page by page to include more
 * followed accounts without scanning Snaps containers.
 */
export interface FollowingSnapsPage {
  posts: HivePost[];
  hasMore: boolean;
  nextLimit: number;
}

export async function loadFollowingSnaps(
  account: string,
  forceRefresh: boolean = false,
  limit: number = 45
): Promise<FollowingSnapsPage> {
  const me = account.replace(/^@/, '').trim().toLowerCase();
  if (!me) return { posts: [], hasMore: false, nextLimit: limit + 45 };

  const safeLimit = Math.min(limit, 300);
  const comments = await getFollowedCommentsFeed(me, forceRefresh, safeLimit, 7);
  const posts = comments
    .filter((post) => post.author && isSnapComment(post))
    .sort((a, b) => hiveTime(b.created) - hiveTime(a.created));
  return {
    posts,
    hasMore: safeLimit < 300 && comments.length >= safeLimit,
    nextLimit: Math.min(safeLimit + 45, 300)
  };
}

/**
 * Replies on the current account's latest Snaps. The authored Snap list comes
 * from the same account-comments API used by the Profile > Comments tab; only
 * Snaps that report replies are opened, so this never scans Peak Snaps containers.
 */
export interface RepliesSourcePage {
  posts: HivePost[];
  hasMore: boolean;
  nextCursor: { author: string; permlink: string } | null;
}

export async function loadRepliesToAccount(
  account: string,
  limit: number = 20,
  forceRefresh: boolean = false,
  cursor?: { author: string; permlink: string } | null
): Promise<RepliesSourcePage> {
  const me = account.replace(/^@/, '').trim().toLowerCase();
  if (!me) return { posts: [], hasMore: false, nextCursor: null };

  const muted = await getMutedAccounts(me).catch(() => [] as string[]);
  const mutedNames = new Set(muted.map((name) => name.toLowerCase()));

  const ownComments = await getAccountPosts(
    'comments', me, limit, forceRefresh, cursor?.author, cursor?.permlink
  );
  const lastComment = ownComments[ownComments.length - 1];
  const nextCursor = lastComment?.author && lastComment?.permlink
    ? { author: lastComment.author, permlink: lastComment.permlink }
    : null;

  // Bridge includes the cursor itself at the start of the next page. Never
  // refetch that discussion, nor let a stalled cursor trigger another page.
  const isCursor = (post: { author: string; permlink: string }) =>
    post.author === cursor?.author && post.permlink === cursor?.permlink;
  const ownSnaps = ownComments
    .filter((post) => !isCursor(post))
    .filter((post) => isSnapComment(post) && post.author && post.permlink)
    .sort((a, b) => hiveTime(b.created) - hiveTime(a.created))
    .slice(0, 20);
  const snapsWithReplies = ownSnaps.filter((snap) =>
    Number(snap.children) > 0 || (Array.isArray(snap.replies) && snap.replies.length > 0)
  );

  // A profile can have many recent Snaps with replies. Bound the number of
  // simultaneous thread requests so one page does not burst dozens of large
  // discussions into memory and the RPC node at once.
  const discussionResults: Array<{ snap: HivePost; discussion: Record<string, HivePost> }> = [];
  const discussionBatchSize = 4;
  for (let i = 0; i < snapsWithReplies.length; i += discussionBatchSize) {
    const batch = snapsWithReplies.slice(i, i + discussionBatchSize);
    const results = await Promise.all(batch.map(async (snap) => ({
      snap,
      discussion: await getDiscussion(snap.author, snap.permlink, forceRefresh, { expectedChildren: snap.children })
        .catch((error: unknown) => error instanceof IncompleteDiscussionError ? error.partial : ({} as Record<string, HivePost>))
    })));
    discussionResults.push(...results);
  }
  const seenPermlinks = new Set<string>();
  const snapReplies = discussionResults.flatMap(({ snap, discussion }) => {
    const hideWithParent = isNsfwContent(snap);
    const replies = Object.values(discussion).filter((post) => {
      if (!post?.author || !post.permlink || mutedNames.has(post.author.toLowerCase())) return false;
      if ((post.parent_author || '').toLowerCase() !== snap.author.toLowerCase()) return false;
      if ((post.parent_permlink || '').toLowerCase() !== snap.permlink.toLowerCase()) return false;

      const key = `${post.author.toLowerCase()}/${post.permlink.toLowerCase()}`;
      if (seenPermlinks.has(key)) return false;
      seenPermlinks.add(key);
      return true;
    });
    return hideWithParent ? replies.map((post) => ({ ...post, is_nsfw: true })) : replies;
  });

  // Sort newest first
  snapReplies.sort((a, b) => hiveTime(b.created) - hiveTime(a.created));

  return {
    posts: snapReplies,
    hasMore: ownComments.length >= limit && !!nextCursor && !isCursor(nextCursor),
    nextCursor
  };
}

export async function getPeakSnapsContainers(
  limit: number = 10,
  cursor: PeakSnapsCursor | null = null,
  forceRefresh: boolean = false
): Promise<PeakSnapsContainerPage> {
  const cacheKey = `peak_snaps_page:${limit}:${cursor?.author || ''}:${cursor?.permlink || ''}`;

  return fetchWithCache(
    cacheKey,
    async () => {
      const params: Record<string, any> = {
        sort: 'posts',
        account: 'peak.snaps',
        limit
      };

      if (cursor) {
        params.start_author = cursor.author;
        params.start_permlink = cursor.permlink;
      }

      // Don't cache outages as an empty feed. fetchWithCache can still return
      // stale data for background reads and the user can retry a refresh.
      const posts = await hiveRpcCall<any[]>('bridge.get_account_posts', params);
      if (!Array.isArray(posts)) throw new Error('Invalid snap container response');

      // Filter to container posts and map essential properties
      const mappedContainers = posts
        .filter((p) => typeof p?.permlink === 'string' && p.permlink.startsWith('snap-container-'))
        .filter((p) => p.permlink !== cursor?.permlink)
        .map((p) => ({
          author: p.author || 'peak.snaps',
          permlink: p.permlink,
          title: p.title || 'Snaps Container',
          created: p.created || '',
          children: p.children || 0,
          payout: Number(p.payout) || 0,
          is_paidout: !!p.is_paidout
        }));

      const now = Date.now();
      const isRecent = (created: unknown) => {
        const time = typeof created === 'string' ? hiveTime(created) : 0;
        return time > 0 && (now - time) <= MAX_CONTAINER_AGE_MS;
      };
      const recent = mappedContainers.filter((c) => isRecent(c.created));
      const tail = posts[posts.length - 1];
      // Bridge pages are inclusive. Use the unfiltered tail: a page whose
      // rows aren't Snap containers may still advance the catalog.
      const nextCursor = posts.length >= limit && isRecent(tail?.created) &&
        typeof tail?.permlink === 'string' && tail.permlink && tail.permlink !== cursor?.permlink
        ? { author: tail.author || 'peak.snaps', permlink: tail.permlink }
        : null;

      // Retain the legacy three-container fallback for quiet periods, even
      // if the newest one is empty. Paging still honors the age cutoff.
      const containers = recent.length || cursor || nextCursor ? recent : mappedContainers.slice(0, 3);
      return { containers, nextCursor };
    },
    { ttl: CACHE_TTL.FEED, forceRefresh }
  );
}

function hiveAmount(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value !== 'string') return 0;
  const amount = parseFloat(value);
  return Number.isFinite(amount) ? amount : 0;
}

/** Condenser replies use chain fields. Map them onto the feed post shape. */
function normalizeSnapComment(raw: any): HivePost {
  const author = String(raw?.author || '');
  const permlink = String(raw?.permlink || '');
  return {
    post_id: Number(raw?.post_id || raw?.id || 0),
    author,
    permlink,
    category: raw?.category || PEAK_SNAPS_COMMUNITY,
    title: raw?.title || '',
    body: raw?.body || '',
    json_metadata: raw?.json_metadata || {},
    created: raw?.created || '',
    updated: raw?.updated || raw?.last_update,
    parent_author: raw?.parent_author,
    parent_permlink: raw?.parent_permlink,
    root_author: raw?.root_author,
    root_permlink: raw?.root_permlink,
    root_title: raw?.root_title,
    depth: Number(raw?.depth ?? 1),
    children: Number(raw?.children || 0),
    net_rshares: Number(raw?.net_rshares || 0),
    is_paidout: Boolean(raw?.is_paidout),
    payout: hiveAmount(raw?.payout ?? raw?.pending_payout_value ?? raw?.total_payout_value),
    pending_payout_value: String(raw?.pending_payout_value || '0.000 HBD'),
    author_payout_value: raw?.author_payout_value,
    curator_payout_value: raw?.curator_payout_value,
    replies: [],
    author_reputation: Number(raw?.author_reputation || 0),
    community: raw?.community || raw?.category || PEAK_SNAPS_COMMUNITY,
    active_votes: Array.isArray(raw?.active_votes) ? raw.active_votes : [],
    url: raw?.url || `/@${author}/${permlink}`,
    beneficiaries: raw?.beneficiaries
  };
}

/**
 * Fetch the snaps (direct comments) for a container post.
 * Uses get_content_replies so a busy container does not download every nested
 * reply. The container post itself is not part of that list. Opening a snap
 * still loads its own thread.
 */
export async function getContainerSnaps(
  containerPermlink: string,
  forceRefresh: boolean = false,
  _observer: string = '',
  expectedChildren: number = 0
): Promise<ContainerSnapsResult> {
  const cacheKey = `container_replies:peak.snaps:${containerPermlink}`;
  const replies = await fetchWithCache<any[]>(
    cacheKey,
    async () => {
      const result = await hiveRpcCall<any[]>(
        'condenser_api.get_content_replies',
        ['peak.snaps', containerPermlink],
        getActiveNode(),
        20000
      );
      if (!Array.isArray(result)) {
        throw new Error(`Snap replies missing for ${containerPermlink}`);
      }
      // Fail before this result can be cached as a successful empty page.
      if (!result.length && expectedChildren > 0) {
        throw new Error(`Snap replies empty for ${containerPermlink}`);
      }
      return result;
    },
    // The current list can report replies after an empty container was cached.
    { ttl: CACHE_TTL.DISCUSSION, forceRefresh: forceRefresh ||
      (expectedChildren > 0 && apiCache.getStale<any[]>(cacheKey)?.length === 0) }
  );
  // Also reject an empty result shared with another in-flight caller.
  if (!replies.length && expectedChildren > 0) {
    throw new Error(`Snap replies empty for ${containerPermlink}`);
  }

  const snaps = replies
    .map(normalizeSnapComment)
    .filter((post) => {
      if (!post.author || !post.permlink) return false;
      if (post.author.toLowerCase() === 'peak.snaps' && post.depth === 0) return false;
      const parentAuthor = (post.parent_author || '').toLowerCase();
      return post.depth === 1 || parentAuthor === 'peak.snaps';
    })
    .sort((a, b) => hiveTime(b.created) - hiveTime(a.created));

  const discussionMap: Record<string, HivePost> = {};
  snaps.forEach((snap) => {
    discussionMap[`${snap.author}/${snap.permlink}`] = snap;
  });

  const container: PeakSnapsContainer = {
    author: 'peak.snaps',
    permlink: containerPermlink,
    title: 'Snaps Container',
    created: '',
    children: expectedChildren || snaps.length,
    payout: 0
  };

  return {
    container,
    snaps,
    discussionMap
  };
}

/**
 * Extract subcomments (direct replies) for a given snap from the discussion map
 */
export function getSnapSubcomments(
  snap: HivePost,
  discussionMap: Record<string, HivePost>
): HivePost[] {
  if (!snap.replies || !Array.isArray(snap.replies) || snap.replies.length === 0) {
    // Fallback search in discussionMap where parent_permlink === snap.permlink
    return Object.values(discussionMap).filter(
      (p) => p && p.parent_author === snap.author && p.parent_permlink === snap.permlink
    );
  }

  const subcomments: HivePost[] = [];
  for (const replyKey of snap.replies) {
    const replyPost = discussionMap[replyKey];
    if (replyPost) {
      subcomments.push(replyPost);
    }
  }

  // Sort subcomments in conversational order (oldest to newest)
  subcomments.sort((a, b) => hiveTime(a.created) - hiveTime(b.created));

  return subcomments;
}

export interface ThreadCommentNode {
  comment: HivePost;
  replies: ThreadCommentNode[];
}

/**
 * Recursively build a structured comment tree for a snap or comment
 * from a discussion map. Supports nested comments ("comment of a comment") to arbitrary depth.
 */
export function buildCommentTree(
  parentAuthor: string,
  parentPermlink: string,
  discussionMap: Record<string, HivePost>,
  visited: Set<string> = new Set()
): ThreadCommentNode[] {
  const directReplies: HivePost[] = [];

  // Look up parent in discussionMap to see if replies array is present
  const parentKey = `${parentAuthor}/${parentPermlink}`;
  const parentPost = discussionMap[parentKey];

  if (parentPost && Array.isArray(parentPost.replies) && parentPost.replies.length > 0) {
    for (const replyKey of parentPost.replies) {
      const child = discussionMap[replyKey];
      if (child && !visited.has(`${child.author}/${child.permlink}`)) {
        directReplies.push(child);
      }
    }
  }

  // Also match any child whose parent_author and parent_permlink match
  Object.values(discussionMap).forEach((p) => {
    if (
      p &&
      p.parent_author === parentAuthor &&
      p.parent_permlink === parentPermlink &&
      !visited.has(`${p.author}/${p.permlink}`) &&
      !directReplies.some((d) => d.author === p.author && d.permlink === p.permlink)
    ) {
      directReplies.push(p);
    }
  });

  // Sort direct replies chronologically (oldest to newest)
  directReplies.sort((a, b) => hiveTime(a.created) - hiveTime(b.created));

  // Recursively process each child reply and its nested subcomments
  const tree: ThreadCommentNode[] = [];
  for (const child of directReplies) {
    const key = `${child.author}/${child.permlink}`;
    visited.add(key);
    const childReplies = buildCommentTree(child.author, child.permlink, discussionMap, visited);
    tree.push({
      comment: child,
      replies: childReplies
    });
  }

  return tree;
}

/** Same photo even when one copy is proxied or has a cache query. */
export function imageIdentity(url: string): string {
  let current = url.trim();
  for (let hop = 0; hop < 3; hop++) {
    try {
      const parsed = new URL(current);
      if (parsed.hostname === 'wsrv.nl') {
        const inner = parsed.searchParams.get('url');
        if (!inner) break;
        current = inner.startsWith('http') ? inner : `https://${inner}`;
        continue;
      }
      const wrapped = parsed.pathname.match(/^\/0x0\/(.+)$/);
      if ((parsed.hostname === 'images.hive.blog' || parsed.hostname === 'images.ecency.com') && wrapped) {
        const inner = decodeURIComponent(wrapped[1]);
        current = inner.startsWith('http') ? inner : `https://${inner}`;
        continue;
      }
      return `${parsed.hostname}${decodeURIComponent(parsed.pathname)}`.replace(/\/+$/, '').toLowerCase();
    } catch {
      return current.toLowerCase();
    }
  }
  return current.toLowerCase();
}

export interface HivePostLink {
  author: string;
  permlink: string;
  raw: string;
}

export { NON_POST_PERMLINKS };

const HIVE_LINK_RE = /https?:\/\/(?:www\.)?(?:peakd\.com|ecency\.com|hive\.blog)\/(?:[a-z0-9-]+\/)?@([a-z0-9.-]+)\/([a-z0-9-]+)/gi;

export function extractHivePostLinks(body: string, self?: { author: string; permlink: string }): HivePostLink[] {
  const seen = new Set<string>();
  const links: HivePostLink[] = [];
  const selfKey = self ? `${self.author.toLowerCase()}/${self.permlink.toLowerCase()}` : '';
  let match: RegExpExecArray | null;
  const source = body || '';
  HIVE_LINK_RE.lastIndex = 0;
  while ((match = HIVE_LINK_RE.exec(source)) !== null) {
    const author = match[1].toLowerCase();
    const permlink = match[2].toLowerCase();
    if (NON_POST_PERMLINKS.has(permlink)) continue;
    const key = `${author}/${permlink}`;
    if (key === selfKey || seen.has(key)) continue;
    seen.add(key);
    links.push({ author, permlink, raw: match[0] });
  }
  return links;
}

export function extractHashtags(body: string): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  const hashRegex = createShortsHashtagPattern();
  let match: RegExpExecArray | null;
  const source = body || '';
  while ((match = hashRegex.exec(source)) !== null) {
    const tag = normalizeShortsTag(match[2]);
    if (tag.length < 2 || /^\d+$/.test(tag) || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
  }
  return tags;
}

/** Keep the first copy of each hashtag in the text. */
export function collapseDuplicateHashtags(body: string): string {
  if (typeof body !== 'string') return '';
  const seen = new Set<string>();
  return body.replace(createShortsHashtagPattern(), (full, lead: string, tag: string) => {
    const key = normalizeShortsTag(tag);
    if (seen.has(key)) return lead;
    seen.add(key);
    return full;
  });
}

/** Drop loaded image URLs and resnap links so the text does not repeat the card. */
export function stripResolvedSnapUrls(body: string, urls: string[]): string {
  if (typeof body !== 'string') return '';
  const exact = new Set(urls.filter(Boolean));
  const keys = new Set(urls.filter(Boolean).map(imageIdentity));
  const imageNames = new Set(urls.map((url) => {
    try {
      return decodeURIComponent(new URL(url).pathname.split('/').pop() || '').toLowerCase();
    } catch {
      return '';
    }
  }).filter(Boolean));
  const isResolved = (url: string) => {
    if (exact.has(url) || keys.has(imageIdentity(url))) return true;
    // Hive image uploads can store a relative filename in Markdown while
    // json_metadata.image contains the full images.hive.blog URL.
    if (/^image-\d+-[a-z0-9_.-]+\.(?:jpe?g|png|gif|webp|svg)$/i.test(url)) {
      return imageNames.has(url.toLowerCase());
    }
    return false;
  };
  let next = body.replace(/!\[[^\]]*\]\(([^\s)]+)\)/gi, (full, url: string) => {
    return isResolved(url) ? '' : full;
  });
  next = next.replace(/https?:\/\/[^\s<>"')\]]+/gi, (found) => {
    const clean = found.replace(/[),.;]+$/, '');
    const tail = found.slice(clean.length);
    if (isResolved(found) || isResolved(clean)) return '';
    return clean + tail;
  });
  return next.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Extract image URLs from a Snap markdown body.
 * The same photo is returned once, even if metadata and the body both include it.
 */
export function extractSnapImages(
  body: string,
  jsonMetadata?: any,
  threeSpeakThumbnails?: Record<string, string>
): string[] {
  const images: string[] = [];
  const metadataImages: string[] = [];
  const seen = new Set<string>();
  const push = (url: string) => {
    const key = imageIdentity(url);
    if (seen.has(key)) return;
    seen.add(key);
    images.push(url);
  };

  // 1. Check json_metadata image array if available
  if (jsonMetadata) {
    try {
      const meta = typeof jsonMetadata === 'string' ? JSON.parse(jsonMetadata) : jsonMetadata;
      if (Array.isArray(meta.image)) {
        meta.image.forEach((img: any) => {
          if (typeof img === 'string' && img.startsWith('http')) {
            metadataImages.push(img);
            push(img);
          }
        });
      }
    } catch {
      // Ignore parse error
    }
  }

  // 2. Markdown image URLs. Hive uploaders sometimes store only the image
  // filename in the body and keep the canonical URL in json_metadata.image.
  const mdRegex = /!\[[^\]]*\]\(([^\s)]+)\)/gi;
  let match: RegExpExecArray | null;
  while ((match = mdRegex.exec(body)) !== null) {
    const reference = match[1];
    if (!reference) continue;
    if (/^https?:\/\//i.test(reference)) {
      push(reference);
      continue;
    }

    const safeHiveFilename = /^image-\d+-[a-z0-9_.-]+\.(?:jpe?g|png|gif|webp|svg)$/i.test(reference);
    if (!safeHiveFilename) continue;
    const metadataMatch = metadataImages.find((url) => {
      try {
        return decodeURIComponent(new URL(url).pathname.split('/').pop() || '').toLowerCase() === reference.toLowerCase();
      } catch {
        return false;
      }
    });
    push(metadataMatch || `https://images.hive.blog/1536x0/${encodeURIComponent(reference)}`);
  }

  // 3. Regex for raw image URLs ending in jpg, jpeg, png, gif, webp
  const urlRegex = /(https?:\/\/[^\s<>"']+\.(?:jpg|jpeg|png|gif|webp|svg)(?:\?[^\s<>"']*)?)/gi;
  while ((match = urlRegex.exec(body)) !== null) {
    if (match[1]) push(match[1]);
  }

  // 4. IPFS URLs
  const ipfsRegex = /(https?:\/\/[^\s<>"']*ipfs[^\s<>"']+)/gi;
  while ((match = ipfsRegex.exec(body)) !== null) {
    if (match[1]) push(match[1]);
  }

  // 5. Exclude any image that belongs to a 3Speak video thumbnail!
  // The video player will display this thumbnail in the facade poster,
  // so it must NOT be duplicated as an extra image attachment.
  const threeSpeakVideoIds = extract3SpeakVideoIds(body, jsonMetadata);
  const hiveThumbnail = extract3SpeakThumbnailFromHive(jsonMetadata, body);

  // Filter out invalid, deceptive, tracking URLs, and 3Speak video thumbnails
  return images.filter((url) => {
    if (!url || typeof url !== 'string') return false;
    const lower = url.toLowerCase().trim();
    if (!lower.startsWith('http://') && !lower.startsWith('https://')) return false;
    // Exclude tracking pixels, badges, spacer gifs and small icons
    if (lower.includes('1x1') || lower.includes('pixel') || lower.includes('spacer.gif') || lower.includes('badge')) return false;

    // Check if this image is a 3Speak video thumbnail
    if (threeSpeakVideoIds.length > 0) {
      for (const id of threeSpeakVideoIds) {
        const thumb = threeSpeakThumbnails?.[id] || hiveThumbnail || getCached3SpeakData(id)?.thumbnail;
        if (is3SpeakThumbnail(url, thumb, id)) {
          return false;
        }
      }
      if (hiveThumbnail && is3SpeakThumbnail(url, hiveThumbnail)) {
        return false;
      }
    }

    return true;
  });
}

/**
 * Clean up microblogging body by stripping image markdown tags
 * so they don't duplicate when rendered in dedicated media cards.
 */
export function cleanSnapBody(body: string): string {
  if (!body) return '';

  return body
    // Remove markdown images: ![...](...)
    .replace(/!\[.*?\]\((https?:\/\/[^\s\)]+)\)/gi, '')
    // Remove standalone image URLs
    .replace(/(?:^|\s)(https?:\/\/[^\s<>"']+\.(?:jpg|jpeg|png|gif|webp)(?:\?[^\s<>"']*)?)(?=\s|$)/gi, '')
    // Remove bot/app footer signatures
    .replace(/<sub>.*?Posted (?:via|using).*?<\/sub>/gi, '')
    .trim();
}

/**
 * Truncates markdown text to a maximum number of clean visible characters (default 300),
 * ignoring image markdown, URLs, and link target destinations.
 */
export function truncateSnapText(markdown: string, charLimit: number = 300): {
  isTruncated: boolean;
  truncatedText: string;
  cleanLength: number;
} {
  if (!markdown) {
    return { isTruncated: false, truncatedText: '', cleanLength: 0 };
  }

  const cleanText = getCleanSnapText(markdown);
  const cleanLength = cleanText.length;

  if (cleanLength <= charLimit) {
    return { isTruncated: false, truncatedText: markdown, cleanLength };
  }

  // Iterate through markdown while only counting characters that contribute to cleanText
  let visibleCount = 0;
  let cutIndex = markdown.length;
  let i = 0;

  while (i < markdown.length) {
    // Check if at markdown image: ![alt](url)
    if (markdown.slice(i).startsWith('![')) {
      const match = markdown.slice(i).match(/^!\[.*?\]\([^\s\)]+\)/);
      if (match) {
        i += match[0].length;
        continue;
      }
    }

    // Check if at HTML image or media tag: <img ... />
    if (markdown.slice(i).match(/^<(?:img|video|iframe|audio|source)[^>]*\/?>/i)) {
      const match = markdown.slice(i).match(/^<(?:img|video|iframe|audio|source)[^>]*\/?>/i);
      if (match) {
        i += match[0].length;
        continue;
      }
    }

    // Check if at raw URL: https?://...
    if (markdown.slice(i).match(/^https?:\/\/[^\s<>"')]+/i)) {
      const match = markdown.slice(i).match(/^https?:\/\/[^\s<>"')]+/i);
      if (match) {
        i += match[0].length;
        continue;
      }
    }

    // Check if at markdown link: [label](url)
    if (markdown.slice(i).startsWith('[')) {
      const match = markdown.slice(i).match(/^\[(.*?)\]\([^\s\)]+\)/);
      if (match) {
        const label = match[1];
        if (visibleCount + label.length > charLimit) {
          cutIndex = i;
          break;
        }
        visibleCount += label.length;
        i += match[0].length;
        continue;
      }
    }

    // Check if at general HTML tag: <...>
    if (markdown[i] === '<') {
      const match = markdown.slice(i).match(/^<[^>]+>/);
      if (match) {
        i += match[0].length;
        continue;
      }
    }

    // Regular visible character
    visibleCount++;
    if (visibleCount >= charLimit) {
      cutIndex = i + 1;
      break;
    }
    i++;
  }

  // Snap to previous space boundary within 40 chars if possible
  let trimmed = markdown.slice(0, cutIndex);
  const lastSpace = trimmed.lastIndexOf(' ');
  if (lastSpace > cutIndex - 40 && lastSpace > 0) {
    trimmed = trimmed.slice(0, lastSpace);
  }

  return {
    isTruncated: true,
    truncatedText: trimmed.trimEnd() + '…',
    cleanLength
  };
}
