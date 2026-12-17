import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildShortsTagCatalog, createShortsHashtagPattern, filterShortsTagCatalog, normalizeShortsTag, SHORTS_TAG_PAGE_SIZE } from './shortsNoiseFilter';
import { lockShortsPanelScroll } from './shortsPanelScroll';

afterEach(() => vi.unstubAllGlobals());

describe('Shorts tag catalog', () => {
  const tags = [
    { tag: '#Artist', count: 90 }, { tag: 'Art', count: 31 }, { tag: 'Music', count: 42 },
    { tag: 'wordle', count: 30 }, { tag: 'Brazil', count: 24 }, { tag: 'Nature', count: 18 }
  ];
  const catalog = buildShortsTagCatalog(tags, [' #ART '], ['#Nature']);
  const select = (options: Parameters<typeof filterShortsTagCatalog>[1] = {}) =>
    filterShortsTagCatalog(catalog, options).cleanTags.map(({ tag }) => tag);

  it('separates active blocked tags and known noise without hiding prefix matches', () => {
    expect(select()).toEqual(['nature', 'artist', 'music', 'brazil']);
    expect(select({ category: 'noise' })).toEqual(['art', 'wordle']);
    expect(select({ hideSpam: false, searchQuery: '#art' })).toEqual(['artist', 'art']);
  });

  it('keeps pin-first order only for the default list and handles categories', () => {
    expect(select({ category: 'favorites' })).toEqual(['nature']);
    expect(select({ category: 'art' })).toEqual(['artist', 'music']);
    expect(select({ searchQuery: 'r' })).toEqual(['artist', 'brazil', 'nature']);
  });

  it('extracts full letter, accent and hyphen tokens but not a URL fragment', () => {
    const text = 'See (#art-history), #Cafe\u0301 and #bra_2 https://local.invalid/#not-a-tag';
    expect(Array.from(text.matchAll(createShortsHashtagPattern()), (match) => normalizeShortsTag(match[2])))
      .toEqual(['art-history', 'café', 'bra_2']);
  });

  it('searches beyond the first rendered page and normalizes Unicode', () => {
    const longList = buildShortsTagCatalog([
      ...Array.from({ length: SHORTS_TAG_PAGE_SIZE + 1 }, (_, index) => ({ tag: `topic${index}`, count: 100 })),
      { tag: 'Cafe\u0301', count: 1 }
    ]);
    expect(normalizeShortsTag(' #Cafe\u0301 ')).toBe('café');
    expect(filterShortsTagCatalog(longList, { searchQuery: '#CAFÉ' }).cleanTags.map(({ tag }) => tag)).toEqual(['café']);
  });
});

describe('Shorts panel scroll lock', () => {
  it('restores preexisting overflow after the last panel closes', () => {
    const style = { overflow: 'auto' };
    vi.stubGlobal('document', { body: { style } });
    const releaseTags = lockShortsPanelScroll();
    const releaseFilters = lockShortsPanelScroll();
    releaseTags();
    expect(style.overflow).toBe('hidden');
    releaseFilters();
    expect(style.overflow).toBe('auto');
  });
});
