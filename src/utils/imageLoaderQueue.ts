/**
 * Image URL helpers for shorts.
 *
 * Fake-image protection is the whitelist proxy in `getSafeImageUrl` (wsrv.nl
 * re-encodes to webp). Callers must render that URL only — never the raw host.
 * A hidden Image() preload is intentionally not used: it downloaded every file
 * twice and treated a missing CORS header as a broken image.
 */
import { getSafeImageUrl } from './imagePolicy';

export interface VerificationResult {
  valid: boolean;
  resolvedUrl: string;
  width?: number;
  height?: number;
  error?: string;
}

export function isPlausibleImageUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  if (/^(javascript|data|blob|vbscript):/i.test(trimmed)) return false;
  if (
    trimmed.includes('pixel') &&
    (trimmed.includes('1x1') || trimmed.includes('spacer') || trimmed.includes('tracking'))
  ) {
    return false;
  }
  return true;
}

/**
 * URL safe to put in an <img>. Proxy URLs pass through only when their
 * embedded source host is on the image whitelist.
 * Returns null when the origin is not allowed — the raw URL must not be loaded.
 */
export function resolveProtectedImageUrl(rawUrl: string, width = 1200): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!isPlausibleImageUrl(trimmed)) return null;
  return getSafeImageUrl(trimmed, { width });
}
