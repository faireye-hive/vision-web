import { getSafeImageUrl } from './imagePolicy';

interface PostMedia {
  body?: string;
  json_metadata?: unknown;
}

/** Preserve server ordering. Do not stop on a malformed metadata entry:
 * an approved source may still be present in the rest of the post. */
function* imageCandidates(post: PostMedia): Generator<unknown> {
  const raw = post.json_metadata;
  try {
    const meta = typeof raw === 'string' ? JSON.parse(raw) : raw;
    yield meta?.video?.thumbnail;
    const sources = meta?.video?.info?.sourceMap;
    if (Array.isArray(sources)) {
      for (const item of sources) {
        if (typeof item?.url === 'string' &&
          (item.type === 'thumbnail' || /thumbnail|images\.3speak\.tv/i.test(item.url))) {
          yield item.url;
        }
      }
    }
    yield meta?.thumbnail;
    if (Array.isArray(meta?.image)) yield* meta.image;
  } catch { /* Malformed JSON: look for images in the post instead. */ }

  if (typeof post.body !== 'string') return;
  const image = /!\[[^\]\n]*\]\((https?:\/\/[^\s)]+)\)|<img\b[^<>]*?\s+src\s*=\s*["'](https?:\/\/[^"']+)["']/gi;
  for (const match of post.body.matchAll(image)) yield match[1] || match[2];
}

export function getPostThumbnail(post: PostMedia, width = 800): string | null {
  for (const candidate of imageCandidates(post)) {
    const url = getSafeImageUrl(candidate, { width });
    if (url) return url;
  }
  return null;
}

/** Lightbox, grid and post card all share the same policy. Normalize before
 * deduplication so a legacy proxy and its source only appear once. */
export function getPostGallery(post: PostMedia): string[] {
  const result = new Set<string>();
  let first: string | undefined;
  for (const candidate of imageCandidates(post)) {
    const url = getSafeImageUrl(candidate, { width: 1600 });
    if (!url) continue;
    first ??= url;
    if (!url.includes('avatar')) result.add(url);
  }
  if (!result.size && first) result.add(first);
  return [...result];
}
