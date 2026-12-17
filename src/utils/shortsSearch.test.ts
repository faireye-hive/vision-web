import { normalizeShortsTag } from './shortsNoiseFilter';
import { describe, expect, it, vi } from 'vitest';
import {
  filterShortsText, getShortsHashtagCounts, indexShortsPost, isShortsAuthorBlocked, makeShortsBlocklist,
  matchesShortsBlocklist, matchesShortsTag, normalizeShortsSearch, rankShorts
} from './shortsSearch';

const snap = (body: string, options = {}) => ({
  author: 'ann.artist', category: 'hive-101', body, json_metadata: '{}', ...options
});

describe('Shorts search', () => {
  it('matches exact body, metadata or category hashtags, without prefix or URL-fragment matches', () => {
    const art = snap('Read #ART, experiment #art-history');
    const artist = snap('Read #artist');
    const hyphenated = snap('Read #art-history');
    const fragment = snap('Read https://example.org/find#art');
    const metadata = snap('', { json_metadata: '{"tags":["#Art",6]}' });
    const category = snap('', { category: 'ART' });
    const items = [art, artist, hyphenated, fragment, metadata, category];
    const tag = normalizeShortsTag(' #ART ');
    expect(items.filter(item => matchesShortsTag(item, tag))).toEqual([art, metadata, category]);
    expect(filterShortsText(items, normalizeShortsSearch(' #ART '))).toEqual([art, metadata, category]);
    expect(filterShortsText(items, normalizeShortsSearch('#ART-HISTORY'))).toEqual([art, hyphenated]);
  });

  it('keeps text, author and category searches case-insensitive without filtering an empty query', () => {
    const result = snap('Uma ARTE', { author: 'Ann.Artist', category: 'Comunidade' });
    const posts = [result, snap('Outro', { author: 'other', category: 'different' })];
    for (const query of [' @ANN ', ' arte ', 'COMUNI']) {
      expect(filterShortsText(posts, normalizeShortsSearch(query))).toEqual([result]);
    }
    expect(filterShortsText(posts, '')).toBe(posts);
  });

  it('reuses normalized metadata for tags and every edit, and indexes replacement posts independently', () => {
    const json_metadata = '{"tags":["#ação","art"]}';
    const original = snap('Body #AÇÃO (#Ação) #123', { json_metadata });
    const parse = vi.spyOn(JSON, 'parse');
    try {
      const index = indexShortsPost(original);
      expect(indexShortsPost(original)).toBe(index);
      expect(getShortsHashtagCounts([original])).toEqual([{ tag: 'ação', count: 1 }, { tag: 'art', count: 1 }]);
      expect(filterShortsText([original], normalizeShortsSearch('#ação'))).toEqual([original]);
      expect(filterShortsText([original], 'body')).toEqual([original]);
      expect(parse.mock.calls.filter(([text]) => text === json_metadata)).toHaveLength(1);
      expect(matchesShortsTag({ ...original, json_metadata: 'oops' }, 'art')).toBe(false);
    } finally {
      parse.mockRestore();
    }
  });

  it('normalizes blocked authors and terms once, applying exact hashtag rules separately from phrases', () => {
    const blocklist = makeShortsBlocklist(['   ', '#ART', ' coUpOn '], ['  @MARK.TEST ', 'mark.test']);
    expect(blocklist.authors.size).toBe(1);
    expect(isShortsAuthorBlocked('Mark.Test', blocklist)).toBe(true);
    expect(matchesShortsBlocklist(snap('#artist #art-history'), blocklist)).toBe(false);
    expect(matchesShortsBlocklist(snap('Coupon today'), blocklist)).toBe(true);
    expect(matchesShortsBlocklist(snap('Good morning', { author: 'MARK.test' }), blocklist)).toBe(true);
    expect(matchesShortsBlocklist(snap('#art'), blocklist)).toBe(true);
    expect(matchesShortsBlocklist(snap('', { json_metadata: { tags: ['Art'] } }), blocklist)).toBe(true);
  });
});

describe('recent and hot ranking', () => {
  it('computes scores once per Snap, orders equal scores by date and leaves the input intact', () => {
    const first = { created: '2026-12-10T00:02:00', replies: 2 };
    const second = { created: '2026-12-10T00:01:00Z', replies: 2 };
    const hottest = { created: '2026-12-09T20:00:00-03:00', replies: 5 };
    const started = [second, hottest, first];
    const score = vi.fn((item: typeof first) => item.replies);
    expect(rankShorts(started, score)).toEqual([hottest, first, second]);
    expect(rankShorts(started)).toEqual([first, second, hottest]);
    expect(started).toEqual([second, hottest, first]);
    expect(score).toHaveBeenCalledTimes(3);
  });
});
