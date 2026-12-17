/** Detect URL userinfo using the browser's URL rules, including encoded names,
 * protocol-relative URLs and backslashes. An @ in a path/query is harmless. */
export function hasUrlCredentials(value: string): boolean {
  try {
    const url = new URL(value, 'https://nebulosa.invalid/');
    return Boolean(url.username || url.password);
  } catch {
    return false; // Malformed URLs are rejected by the caller's URL policy.
  }
}

/** Profile metadata may contain a bare domain, but never accept other schemes
 * or credentials, or reinterpret them as the host of an HTTPS link. */
export function getSafeProfileWebsite(raw: unknown): URL | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value || /[\\\u0000-\u001f\u007f]/.test(value)) return null;
  const absolute = /^https?:\/\//i.test(value);
  if (!absolute && /^(?:[^/?#]*:|\/)/.test(value)) return null;
  try {
    const url = new URL(absolute ? value : 'https://' + value);
    if (url.username || url.password || !url.hostname.includes('.') || url.port) return null;
    return url;
  } catch {
    return null;
  }
}

/** Final browser-parsed navigation check, including relative Hive routes. */
export function isSafeContentLink(value: string): boolean {
  if (!value.trim() || /[\\\u0000-\u001f\u007f]/.test(value)) return false;
  try {
    const url = new URL(value, 'https://nebulosa.invalid/');
    return ['https:', 'http:', 'mailto:'].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}
