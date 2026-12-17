import type { HivePost } from '../../services/hiveApi';
import type { ProfileMetadataForm } from './components/ProfileCustomizerDrawer';

// Hive metadata is public JSON, not necessarily the shape the editor writes.
// Avoid rendering objects as React children or dropping fields when Bridge
// returns a partial profile.
export function readProfileFields(raw: unknown, postingMetadata?: string): ProfileMetadataForm {
  let fallback: unknown;
  try { fallback = postingMetadata && JSON.parse(postingMetadata)?.profile; } catch { /* optional metadata */ }

  const field = (key: keyof ProfileMetadataForm) => {
    for (const source of [raw, fallback]) {
      if (!source || typeof source !== 'object') continue;
      const value = (source as Record<string, unknown>)[key];
      if (typeof value === 'string') return value;
    }
    return '';
  };
  return {
    name: field('name'), about: field('about'), location: field('location'),
    website: field('website'), profile_image: field('profile_image'), cover_image: field('cover_image')
  };
}

// Hive permlinks are unique per author, not across a thread.
export const profilePostKey = (post: Pick<HivePost, 'author' | 'permlink'>) => `${post.author}/${post.permlink}`;

export function newProfilePosts(items: HivePost[], existing: HivePost[] = []): HivePost[] {
  const seen = new Set(existing.map(profilePostKey));
  return items.filter(post => {
    if (!post || typeof post.author !== 'string' || !post.author || typeof post.permlink !== 'string' || !post.permlink) return false;
    const key = profilePostKey(post);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
