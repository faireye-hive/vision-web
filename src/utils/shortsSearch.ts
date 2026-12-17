import type { HivePost } from '../services/hiveApi';
import { createShortsHashtagPattern, normalizeShortsTag } from './shortsNoiseFilter';

type SearchPost = Pick<HivePost, 'author' | 'body' | 'category' | 'json_metadata'>;

interface SnapSearchData {
  author: string;
  body: string;
  category: string;
  tags: ReadonlySet<string>;
}

const normalize = (value: unknown) => typeof value === 'string' ? value.trim().toLowerCase().normalize('NFC') : '';
const cleanAuthor = (value: unknown) => normalize(value).replace(/^@/, '');
export const normalizeShortsSearch = normalize;

// The feed and cache replace a Snap object when its contents change. The
// index follows that lifetime and never retains a list of discarded posts.
const searchCache = new WeakMap<SearchPost, SnapSearchData>();

const hashtag = createShortsHashtagPattern();

export function indexShortsPost(snap: SearchPost): SnapSearchData {
  const cached = searchCache.get(snap);
  if (cached) return cached;

  const body = normalize(snap.body);
  const tags = new Set<string>();
  for (const match of body.matchAll(hashtag)) tags.add(match[2]);
  try {
    const metadata = typeof snap.json_metadata === 'string' ? JSON.parse(snap.json_metadata) : snap.json_metadata;
    if (Array.isArray(metadata?.tags)) {
      for (const item of metadata.tags) {
        if (typeof item !== 'string') continue;
        const tag = normalizeShortsTag(item);
        if (tag) tags.add(tag);
      }
    }
  } catch {
    // Keep searchable body/category data when optional JSON metadata is malformed.
  }

  const entry = { author: cleanAuthor(snap.author), body, category: normalize(snap.category), tags };
  searchCache.set(snap, entry);
  return entry;
}

export function getShortsHashtagCounts(snaps: readonly SearchPost[]) {
  const counts = new Map<string, number>();
  for (const snap of snaps) {
    for (const tag of indexShortsPost(snap).tags) {
      if (tag.length >= 2 && !/^\d+$/.test(tag)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count);
}

export function makeShortsBlocklist(words: readonly string[], authors: readonly string[]) {
  const phrases = new Set<string>();
  const tags = new Set<string>();
  const blockedAuthors = new Set<string>();
  if (Array.isArray(authors)) {
    for (const author of authors) {
      const clean = cleanAuthor(author);
      if (clean) blockedAuthors.add(clean);
    }
  }
  if (Array.isArray(words)) {
    for (const word of words) {
      const clean = normalize(word);
      if (!clean) continue;
      if (clean.startsWith('#')) {
        const tag = normalizeShortsTag(clean);
        if (tag) tags.add(tag);
      } else {
        phrases.add(clean);
      }
    }
  }
  return { phrases, tags, authors: blockedAuthors };
}

function matchesTag(entry: SnapSearchData, tag: string): boolean {
  return entry.category === tag || entry.tags.has(tag);
}

export function matchesShortsTag(snap: SearchPost, tag: string): boolean {
  return matchesTag(indexShortsPost(snap), tag);
}

export function isShortsAuthorBlocked(author: string, blocklist: ReturnType<typeof makeShortsBlocklist>): boolean {
  return blocklist.authors.has(cleanAuthor(author));
}

export function matchesShortsBlocklist(snap: SearchPost, blocklist: ReturnType<typeof makeShortsBlocklist>): boolean {
  if (!blocklist.authors.size && !blocklist.phrases.size && !blocklist.tags.size) return false;

  const entry = indexShortsPost(snap);
  if (blocklist.authors.has(entry.author) || blocklist.phrases.has(entry.author)) return true;
  for (const tag of blocklist.tags) {
    if (matchesTag(entry, tag)) return true;
  }
  for (const phrase of blocklist.phrases) {
    if (entry.body.includes(phrase)) return true;
  }
  return false;
}

export function filterShortsText<T extends SearchPost>(snaps: readonly T[], query: string): readonly T[] {
  if (!query) return snaps;
  const match = query.startsWith('#') ? createShortsHashtagPattern().exec(query) : null;
  const tag = match?.[0] === query ? match[2] : '';
  const author = query.replace(/^@/, '');
  return snaps.filter(snap => {
    const entry = indexShortsPost(snap);
    if (tag) return matchesTag(entry, tag);
    return (Boolean(author) && entry.author.includes(author)) || entry.body.includes(query) || entry.category.includes(query);
  });
}

function snapCreatedTimestamp(created?: string): number {
  if (!created) return 0;
  const normalized = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(created) ? created : created + 'Z';
  return Date.parse(normalized) || 0;
}

/** Sort a snapshot, not every subsequent text/tag result. For the comparator
 * to stay cheap, compute each timestamp and reply score only once per Snap. */
export function rankShorts<T extends { created?: string }>(snaps: readonly T[], score?: (snap: T) => number): T[] {
  return snaps.map(snap => ({ snap, score: score?.(snap) ?? 0, createdAt: snapCreatedTimestamp(snap.created) }))
    .sort((left, right) => right.score - left.score || right.createdAt - left.createdAt)
    .map(row => row.snap);
}
