import type { HivePost } from './hiveApi';
import type { ContainerSnapsResult, PeakSnapsContainer, PeakSnapsContainerPage, PeakSnapsCursor } from './shortsApi';

const MAX_CATALOG_PAGES = 10;
const MAX_READS_PER_SCAN = 4;

// Cursor progress is independent of rendered/cached replies: containers can
// legitimately contain zero posts, or a page can contain no containers.
export interface ShortsPagination {
  containers: PeakSnapsContainer[];
  nextIndex: number;
  nextCursor: PeakSnapsCursor | null;
  readCursors: string[];
}

export type ShortsPageStatus = 'ready' | 'manual' | 'retry' | 'end';

export function initialShortsPagination(): ShortsPagination {
  return { containers: [], nextIndex: 0, nextCursor: null, readCursors: [] };
}

function cursorKey(cursor: PeakSnapsCursor | null): string {
  return cursor ? `${cursor.author}/${cursor.permlink}`.toLowerCase() : '';
}

function canReadCatalog(progress: ShortsPagination): boolean {
  return progress.readCursors.length < MAX_CATALOG_PAGES &&
    !progress.readCursors.includes(cursorKey(progress.nextCursor));
}

function hasMore(progress: ShortsPagination): boolean {
  return progress.nextIndex < progress.containers.length || canReadCatalog(progress);
}

const snapKey = (snap: HivePost) => `${snap.author}/${snap.permlink}`.toLowerCase();

export function mergeSnaps(existing: HivePost[], incoming: HivePost[]): HivePost[] {
  const seen = new Set(existing.map(snapKey));
  const merged = [...existing];
  for (const snap of incoming) {
    const key = snapKey(snap);
    if (!snap.author || !snap.permlink || seen.has(key)) continue;
    seen.add(key);
    merged.push(snap);
  }
  return merged;
}

interface ContainerReaders {
  page: (cursor: PeakSnapsCursor | null) => Promise<PeakSnapsContainerPage>;
  replies: (container: PeakSnapsContainer) => Promise<ContainerSnapsResult>;
  isCurrent: () => boolean;
}

export async function scanShortsContainers(
  progress: ShortsPagination,
  existing: HivePost[],
  { page, replies, isCurrent }: ContainerReaders
): Promise<{ progress: ShortsPagination; posts: HivePost[]; status: ShortsPageStatus; error?: unknown }> {
  // A batch can skip a few empty containers, but never drain the full catalog.
  // Commit the result together and leave the failing cursor/target retryable.
  for (let reads = 0; reads < MAX_READS_PER_SCAN && isCurrent() && hasMore(progress); reads++) {
    try {
      const target = progress.containers[progress.nextIndex];
      if (!target) {
        const result = await page(progress.nextCursor);
        if (!isCurrent()) break;
        const seen = new Set(progress.containers.map(cursorKey));
        const containers = [...progress.containers];
        for (const candidate of result.containers) {
          const key = cursorKey(candidate);
          if (seen.has(key)) continue;
          seen.add(key);
          containers.push(candidate);
        }
        progress = {
          ...progress,
          containers,
          nextCursor: result.nextCursor,
          readCursors: [...progress.readCursors, cursorKey(progress.nextCursor)]
        };
        continue;
      }

      const result = await replies(target);
      if (!isCurrent()) break;
      progress = { ...progress, nextIndex: progress.nextIndex + 1 };
      const posts = mergeSnaps(existing, result.snaps).slice(existing.length);
      if (posts.length) {
        return { progress, posts, status: hasMore(progress) ? 'ready' : 'end' };
      }
    } catch (error) {
      return { progress, posts: [], status: 'retry', error };
    }
  }
  return { progress, posts: [], status: hasMore(progress) ? 'manual' : 'end' };
}
