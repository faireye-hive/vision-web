import { getFollowing, getRankedPosts, type HivePost } from './hiveApi';
import { fetchWithCache } from './apiCache';
import { getContentCommunity, isNsfwContent } from '../utils/nsfw';

export const FOLLOW_SUGGESTION_COUNT = 6;
const DISCOVERY_LIMIT = 20;
const MAX_INPUT_POSTS = 40;
const FOLLOW_PAGE_SIZE = 1000;
const MAX_FOLLOW_PAGES = 3;
const POOL_TTL = 10 * 60_000;

export interface FollowCandidate {
  username: string;
  community?: string;
  label?: string;
  curated?: boolean;
}

export function candidateUsername(value: unknown): string {
  const name = typeof value === 'string' ? value.trim().replace(/^@/, '').toLowerCase() : '';
  return /^[a-z][a-z0-9.-]{2,15}$/.test(name) ? name : '';
}

export function candidatesFromPosts(posts: readonly HivePost[]): FollowCandidate[] {
  const seen = new Set<string>();
  return posts.slice(0, MAX_INPUT_POSTS).flatMap(post => {
    const username = candidateUsername(post?.author);
    if (!username || seen.has(username) || post.stats?.hide || isNsfwContent(post)) return [];
    seen.add(username);
    const community = getContentCommunity(post) || undefined;
    const label = typeof post.community_title === 'string' ? post.community_title.trim().slice(0, 60) || undefined : undefined;
    return [{ username, community, label }];
  });
}

export function loadFollowCandidatePool(forceRefresh = false): Promise<FollowCandidate[]> {
  // Cache only compact public candidates, not full post contents or user preferences.
  return fetchWithCache('follow-candidates:v1', async () => {
    const lists = await Promise.allSettled([
      getRankedPosts('hot', '', DISCOVERY_LIMIT, undefined, undefined, '', forceRefresh),
      getRankedPosts('created', '', DISCOVERY_LIMIT),
    ]);
    if (lists.every(result => result.status === 'rejected')) {
      throw new Error('Could not load creators from Hive');
    }
    return candidatesFromPosts(lists.flatMap(result => result.status === 'fulfilled' ? result.value.slice(0, DISCOVERY_LIMIT) : []));
  }, { ttl: POOL_TTL, forceRefresh });
}

export interface FollowExclusions {
  names: string[];
  /** If the budget ends early, only names through this sorted cursor are verified. */
  verifiedThrough?: string;
}

/** Fetch exclusions past the first 100 accounts without requesting profiles/metadata. */
export async function loadFollowExclusions(account: string, forceRefresh = false): Promise<FollowExclusions> {
  const observer = candidateUsername(account);
  if (!observer) return { names: [] };
  const excluded = new Set<string>();
  let cursor = '';
  for (let i = 0; i < MAX_FOLLOW_PAGES; i++) {
    const rows = (await getFollowing(observer, cursor, FOLLOW_PAGE_SIZE, forceRefresh)).map(candidateUsername);
    if (rows.some((name, j) => !name || name < (rows[j - 1] ?? cursor))) {
      if (!cursor) throw new Error('Hive returned an invalid following list');
      break;
    }
    for (const name of rows) excluded.add(name);
    if (rows.length < FOLLOW_PAGE_SIZE) return { names: [...excluded] };
    const next = rows[rows.length - 1];
    if (!next || next <= cursor) break;
    cursor = next;
  }
  return { names: [...excluded], verifiedThrough: cursor };
}

export function eligibleFollowCandidates(
  live: readonly FollowCandidate[],
  fallback: readonly FollowCandidate[],
  observer: string,
  following: readonly string[],
  isHidden: (name: string) => boolean
): FollowCandidate[] {
  const excluded = new Set([...following, observer].map(candidateUsername));
  const unique = new Map<string, FollowCandidate>();
  for (const entry of [...live, ...fallback]) {
    const username = candidateUsername(entry.username);
    if (excluded.has(username) || isHidden(username) || unique.has(username)) continue;
    unique.set(username, { ...entry, username });
  }
  return [...unique.values()];
}

export interface FollowRotation {
  readonly current: readonly string[];
  readonly history: readonly string[];
}

export const EMPTY_FOLLOW_ROTATION: FollowRotation = { current: [], history: [] };

function hash(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function nextFollowRotation(
  candidates: readonly FollowCandidate[],
  previous: FollowRotation,
  seed: string,
  rotate = false
): FollowRotation {
  const allowed = new Map(candidates.map(row => [row.username, row]));
  const selected = rotate ? [] : previous.current.filter(name => allowed.has(name));
  const shown = new Set(previous.current);
  const recent = new Map(previous.history.map((name, index) => [name, index + 1]));
  const pool = candidates.filter(row => !selected.includes(row.username));
  const score = (row: FollowCandidate) => hash(`${seed}/${row.username}`);
  while (selected.length < FOLLOW_SUGGESTION_COUNT && pool.length) {
    const groups = new Map<string, number>();
    for (const name of selected) {
      const group = allowed.get(name)?.community;
      if (group) groups.set(group, (groups.get(group) ?? 0) + 1);
    }
    const rank = (a: FollowCandidate, b: FollowCandidate) =>
      Number(rotate && shown.has(a.username)) - Number(rotate && shown.has(b.username)) ||
      Number(!!a.curated) - Number(!!b.curated) ||
      (groups.get(a.community || '') ?? 0) - (groups.get(b.community || '') ?? 0) ||
      (recent.get(a.username) ?? 0) - (recent.get(b.username) ?? 0) ||
      score(a) - score(b) || a.username.localeCompare(b.username);
    pool.sort(rank);
    selected.push(pool.shift()!.username);
  }
  if (selected.length === previous.current.length && selected.every((name, index) => name === previous.current[index])) return previous;
  const selectedNames = new Set(selected);
  return {
    current: selected,
    history: [...previous.history.filter(name => !selectedNames.has(name)), ...selected].slice(-100),
  };
}
