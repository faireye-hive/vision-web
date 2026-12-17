export const ALLOWED_IMAGE_DOMAINS = [
  'hive.blog',
  'ecency.com',
  'peakd.com',
  'steemitimages.com',
  'ipfs.io',
  'inleo.io',
  'leopedia.io',
  'liketu.com',
  'tenor.com',
  'giphy.com',
  'giphyusercontent.com',
  'static.klipy.com',
  'static1.klipy.com',
  'static2.klipy.com',
  'imgur.com',
  'ytimg.com',
  '3speak.tv',
  '3speak.online',
  'ipfs-3speak.b-cdn.net',
  'actifit.io',
  'skatehype.com',
  'img.truvvle.com'
] as const;

const PROXY_ORIGIN = 'https://wsrv.nl';
// Blossom hosts serving public post images. Their parent domains, and
// subdomains of these image endpoints, are not implicitly trusted.
const EXACT_IMAGE_HOSTS = new Set(['blossom.mypathtofire.de', 'blossom.mptfire.de']);

function parseWebUrl(value: string): URL | null {
  if (!/^https?:\/\//i.test(value) || /[\\\u0000-\u001f\u007f]/.test(value)) return null;
  try {
    const parsed = new URL(value);
    if (parsed.username || parsed.password || parsed.port) return null;
    parsed.hash = '';
    return parsed;
  } catch {
    return null;
  }
}

/** Accept a source or one legacy proxy wrapper. Never trust a wrapper's
 * output, size, redirects or fallback URL. Never recursively unwrap. */
function validatedImageSource(value: unknown): URL | null {
  if (typeof value !== 'string') return null;
  let source = parseWebUrl(value.trim());
  if (!source) return null;
  if (source.origin === PROXY_ORIGIN) {
    if (source.pathname !== '/') return null;
    const sources = source.searchParams.getAll('url');
    if (sources.length !== 1 || !sources[0]) return null;
    const inner = sources[0];
    if (/^[/?#]/.test(inner)) return null;
    // Old thumbnails use bare "host/path" while newer links include a scheme.
    source = parseWebUrl(/^https?:\/\//i.test(inner) ? inner : 'https://' + inner);
    if (!source) return null;
  }
  const host = source.hostname;
  return (EXACT_IMAGE_HOSTS.has(host) || ALLOWED_IMAGE_DOMAINS.some(domain => host === domain || host.endsWith('.' + domain)))
    ? source : null;
}

export function isAllowedImageHost(value: unknown): boolean {
  return validatedImageSource(value) !== null;
}

interface ImageOptions {
  width?: number;
  /** Kept for existing callers. Proxying is mandatory, regardless of this flag. */
  requireProxy?: boolean;
}

/** The only URL suitable for rendering a remote image. On failure callers
 * must omit the image or use a bundled placeholder, never the original URL. */
export function getSafeImageUrl(value: unknown, options?: ImageOptions): string | null {
  const source = validatedImageSource(value);
  if (!source) return null;
  const width = options?.width ?? 800;
  const size = Number.isFinite(width) ? Math.max(1, Math.min(1600, Math.round(width))) : 800;
  const params = new URLSearchParams({ url: source.href, w: String(size), output: 'webp' });
  return PROXY_ORIGIN + '/?' + params.toString();
}
