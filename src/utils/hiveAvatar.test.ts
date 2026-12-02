import { describe, expect, it, vi } from 'vitest';
import { getHiveAvatarUrl, getProxiedHiveAvatarUrl, resolveHiveAvatarUrl } from './hiveAvatar';
import { AVATAR_PLACEHOLDER } from './imageFallback';

// URL construction runs in Node; sanitizing HTML is exercised in the browser.
vi.mock('dompurify', () => ({ default: { addHook: vi.fn() } }));

describe('Hive avatar source', () => {
  it('uses Hive.blog through the existing safe proxy for every avatar size', () => {
    for (const [size, width] of [['small', '80'], ['medium', '200'], ['large', '400']] as const) {
      const url = new URL(getHiveAvatarUrl(' @SM-SILVA ', size));
      expect(url.hostname).toBe('wsrv.nl');
      expect(url.searchParams.get('url')).toBe(`https://images.hive.blog/u/sm-silva/avatar/${size}`);
      expect(url.searchParams.get('w')).toBe(width);
      expect(url.searchParams.has('default')).toBe(false);
    }
    expect(getHiveAvatarUrl('')).toBe(AVATAR_PLACEHOLDER);
  });

  it('migrates cached Ecency avatar endpoints without replacing custom profile images', () => {
    for (const suffix of ['', '/small', '/medium/', '/large']) {
      const migrated = resolveHiveAvatarUrl(`https://images.ecency.com/u/sm-silva/avatar${suffix}`, 'sm-silva');
      expect(migrated).toBe(getHiveAvatarUrl('sm-silva'));
      expect(migrated).not.toContain('ecency');
    }
    const customImage = 'https://i.ecency.com/profile-photo.png';
    expect(resolveHiveAvatarUrl(customImage, 'sm-silva')).toBe(customImage);
    expect(resolveHiveAvatarUrl(undefined, 'sm-silva')).toBe(getHiveAvatarUrl('sm-silva'));
  });

  it('rebuilds avatar proxy URLs with safe parameters and proxies 3Speak images too', () => {
    const original = 'https://images.3speak.tv/avatar.png?version=2';
    const previousProxy = new URL('https://wsrv.nl/');
    previousProxy.search = new URLSearchParams({ url: original, default: '1', output: 'svg', w: '2000' }).toString();

    for (const input of [original, previousProxy.href]) {
      const result = new URL(getProxiedHiveAvatarUrl(input, 'alice', 'small'));
      expect(result.origin).toBe('https://wsrv.nl');
      expect([...result.searchParams]).toEqual([['url', original], ['w', '80'], ['output', 'webp']]);
    }
  });

  it('uses the proxied Hive avatar when custom metadata is invalid or outside the allowlist', () => {
    const fallback = getHiveAvatarUrl('alice', 'small');
    const invalid = [
      null,
      { url: 'https://images.hive.blog/avatar.png' },
      'data:image/png;base64,AAAA',
      'https://untrusted.example/avatar.png',
      'https://wsrv.nl/?url=untrusted.example/avatar.png',
      'https://name:password@images.hive.blog/avatar.png',
      'https://images.hive.blog:8443/avatar.png'
    ];
    for (const input of invalid) expect(getProxiedHiveAvatarUrl(input, 'alice', 'small')).toBe(fallback);
    expect(getProxiedHiveAvatarUrl(null, '')).toBe(AVATAR_PLACEHOLDER);
  });
});
