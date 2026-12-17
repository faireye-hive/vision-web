import { AVATAR_PLACEHOLDER } from './imageFallback';
import { getSafeImageUrl } from './imagePolicy';

export type HiveAvatarSize = 'small' | 'medium' | 'large';
const AVATAR_WIDTHS: Record<HiveAvatarSize, number> = { small: 80, medium: 200, large: 400 };

/** Serve account avatars through Hive.blog and the existing safe image proxy. */
export function getHiveAvatarUrl(username: string, size: HiveAvatarSize = 'medium'): string {
  const clean = (username || '').trim().replace(/^@/, '').toLowerCase();
  if (!clean) return AVATAR_PLACEHOLDER;
  const direct = `https://images.hive.blog/u/${encodeURIComponent(clean)}/avatar/${size}`;
  return getSafeImageUrl(direct, { width: AVATAR_WIDTHS[size], requireProxy: true }) || AVATAR_PLACEHOLDER;
}

/** Preserve custom profile images while migrating legacy Ecency avatar URLs. */
export function resolveHiveAvatarUrl(imageUrl: string | undefined, username: string, size: HiveAvatarSize = 'medium'): string {
  if (!imageUrl) return getHiveAvatarUrl(username, size);
  try {
    const url = new URL(imageUrl);
    if (url.hostname === 'images.ecency.com' && /^\/u\/[^/]+\/avatar(?:\/(?:small|medium|large))?\/?$/.test(url.pathname)) {
      return getHiveAvatarUrl(username, size);
    }
  } catch { /* Existing custom image handling remains with the caller. */ }
  return imageUrl;
}

/** Accept profile metadata only when it can be served through the image proxy. */
export function getProxiedHiveAvatarUrl(imageUrl: unknown, username: string, size: HiveAvatarSize = 'medium'): string {
  if (typeof imageUrl === 'string' && imageUrl.trim()) {
    const resolved = resolveHiveAvatarUrl(imageUrl.trim(), username, size);
    const proxied = getSafeImageUrl(resolved, { width: AVATAR_WIDTHS[size], requireProxy: true });
    if (proxied) return proxied;
  }
  return getHiveAvatarUrl(username, size);
}
