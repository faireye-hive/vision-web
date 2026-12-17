import { describe, expect, it } from 'vitest';
import { navbarSearchTarget, readRecentSearches } from './navbarSearch';

describe('navbar search', () => {
  it('distinguishes accounts, community IDs and ordinary topics', () => {
    expect(navbarSearchTarget(' @Alice ')).toEqual({ kind: 'account', value: 'alice' });
    expect(navbarSearchTarget('HIVE-123')).toEqual({ kind: 'community', value: 'hive-123' });
    expect(navbarSearchTarget('#hive-123')).toEqual({ kind: 'tag', value: 'hive-123' });
    expect(navbarSearchTarget('hive-news')).toEqual({ kind: 'tag', value: 'hive-news' });
    expect(navbarSearchTarget(' #Arte ')).toEqual({ kind: 'tag', value: 'arte' });
  });

  it.each(['', '#', '@', ' @  ', '@alice/bob', '.', '#..'])('does not navigate for %j', input => {
    expect(navbarSearchTarget(input)).toBeNull();
  });

  it('keeps only usable recent searches', () => {
    expect(readRecentSearches('["#hive", null, 1, "  ", "@alice"]')).toEqual(['#hive', '@alice']);
    expect(readRecentSearches('{"q":"#hive"}')).toEqual([]);
    expect(readRecentSearches('invalid')).toEqual([]);
  });
});
