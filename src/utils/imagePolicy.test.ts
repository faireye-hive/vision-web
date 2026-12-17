import { describe, expect, it } from 'vitest';
import { getSafeImageUrl, isAllowedImageHost } from './imagePolicy';
import { resolveProtectedImageUrl } from './imageLoaderQueue';
import { getPostGallery, getPostThumbnail } from './postImages';

const photo = 'https://images.hive.blog/photos/casa.jpg?a=1&b=2';
const poster = 'https://images.3speak.tv/video/preview.webp';

describe('single mandatory image proxy', () => {
  it.each([photo, poster, 'http://i.imgur.com/lake.png'])('canonicalizes %s for every caller', raw => {
    const safe = getSafeImageUrl(raw + '#section', { width: 400, requireProxy: false });
    const url = new URL(safe!);
    expect(url.origin).toBe('https://wsrv.nl');
    expect([...url.searchParams]).toEqual([['url', raw], ['w', '400'], ['output', 'webp']]);
    expect(getSafeImageUrl(safe, { width: 400 })).toBe(safe);
    expect(resolveProtectedImageUrl(raw, 400)).toBe(safe);
  });

  it('rebuilds legacy wrappers and discards fallback or output choices', () => {
    const legacy = 'https://wsrv.nl/?url=i.ytimg.com/vi/demo/preview.jpg&default=1&output=png';
    const original = 'https://i.ytimg.com/vi/demo/preview.jpg';
    expect(getSafeImageUrl(legacy, { width: 3000 })).toBe(getSafeImageUrl(original, { width: 1600 }));
    expect(getSafeImageUrl(legacy, { width: NaN })).toBe(getSafeImageUrl(original));
  });

  it('rejects malformed, credentialed, local, unlisted and ambiguous sources', () => {
    const blocked = [
      null, 3, {}, [], '/image.jpg', 'https://127.0.0.1/avatar',
      'https://example.org/thumbnail', 'https://images.hive.blog:8443/a.jpg',
      'https://user@images.hive.blog/a.jpg', 'https://wsrv.nl/?url=example.org/image.jpg',
      'https://wsrv.nl/?url=images.hive.blog/a&url=images.hive.blog/b',
      'https://wsrv.nl/?url=wsrv.nl', 'http://wsrv.nl/?url=images.hive.blog/a',
      'https://wsrv.nl/?url=user@images.hive.blog/a'
    ];
    for (const raw of blocked) {
      expect(isAllowedImageHost(raw)).toBe(false);
      expect(getSafeImageUrl(raw)).toBeNull();
    }
  });
});

describe('post thumbnails and gallery', () => {
  it('checks every candidate and deduplicates normalized sources', () => {
    const post = {
      json_metadata: { video: { thumbnail: poster }, image: [null, 'https://example.org/photo.jpg', photo] },
      body: '![](https://images.3speak.tv/video/preview.webp) <img src="' + getSafeImageUrl(photo) + '">'
    };
    expect(getPostThumbnail(post)).toBe(getSafeImageUrl(poster));
    expect(getPostGallery(post)).toEqual([poster, photo].map(url => getSafeImageUrl(url, { width: 1600 })));
  });

  it('falls through malformed metadata without trusting raw body images', () => {
    const post = { json_metadata: '{', body: '![Lake](https://example.org/img.png) <IMG SRC="' + photo + '">' };
    expect(getPostThumbnail(post)).toBe(getSafeImageUrl(photo));
    expect(getPostGallery({ body: '![Lake](https://example.org/img.png)' })).toEqual([]);
  });
});

describe('Blossom post images', () => {
  it.each(['blossom.mypathtofire.de', 'blossom.mptfire.de'])('allows %s only through the existing proxy', host => {
    const source = 'https://' + host + '/photo.webp';
    const proxied = new URL(getSafeImageUrl(source)!);
    expect(proxied.origin).toBe('https://wsrv.nl');
    expect(proxied.searchParams.get('url')).toBe(source);
    expect(proxied.searchParams.has('default')).toBe(false);
    expect(getSafeImageUrl('https://' + host.replace('blossom.', '') + '/photo.webp')).toBeNull();
    expect(getSafeImageUrl('https://other.' + host + '/photo.webp')).toBeNull();
  });
});
