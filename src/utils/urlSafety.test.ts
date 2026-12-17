import { describe, expect, it } from 'vitest';
import { getSafeProfileWebsite, hasUrlCredentials, isSafeContentLink } from './urlSafety';

describe('credential-based domain disguises in user-posted links', () => {
  it.each([
    'https://ecency.com@evil.com/login',
    'http://ecency.com@evil.com/login',
    'https://ecency.com:password@evil.com/login',
    'https://:password@evil.com/login',
    'https://%65cency.com@evil.com/login',
    'https://ecency.com%40support@evil.com/login',
    'https://evil.com@ecency.com/@alice/post',
    '//ecency.com@evil.com/login',
    'https:\\\\ecency.com@evil.com/login',
    ' https://ecency.com@evil.com/login ',
    'https://ecency.com\t@evil.com/login',
  ])('blocks embedded credentials in %j', (url) => {
    expect(hasUrlCredentials(url)).toBe(true);
  });

  it.each([
    'https://ecency.com/@alice/post',
    'https://example.com/path/@alice',
    'https://example.com/?email=alice@example.com',
    'https://example.com/#alice@example.com',
    'https://example.com/path/ecency.com%40evil.com',
    '//ecency.com/@alice/post',
    '/post/@alice/post',
    '/profile/@alice',
    '#post-heading-1',
    'mailto:alice@example.com',
    '',
  ])('preserves ordinary URLs and @ outside the authority in %j', (url) => {
    expect(hasUrlCredentials(url)).toBe(false);
  });
});

describe('profile links and Markdown anchors', () => {
  it('normalizes a website without changing the visible destination', () => {
    expect(getSafeProfileWebsite(' example.org/about ')?.href).toBe('https://example.org/about');
    expect(getSafeProfileWebsite('http://example.org/@alice')?.href).toBe('http://example.org/@alice');
    for (const value of [null, false, {}, ['example.org'], '/path', 'ftp://example.org', 'https://alice@example.org']) {
      expect(getSafeProfileWebsite(value)).toBeNull();
    }
  });

  it('keeps Hive routes, mentions and ordinary public links', () => {
    for (const href of ['/@alice', '/post/@alice/title', '#heading', 'mailto:alice@example.org', 'https://example.org']) {
      expect(isSafeContentLink(href)).toBe(true);
    }
    for (const href of ['', 'https://', 'file:///example.txt', 'https://alice@example.org/about']) {
      expect(isSafeContentLink(href)).toBe(false);
    }
  });
});
