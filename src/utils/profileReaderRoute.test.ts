import { describe, expect, it } from 'vitest';
import { readProfileReaderRoute } from './profileReaderRoute';

describe('profile reader history', () => {
  it('restores the visited profile independently of the post author', () => {
    const state = { readerOrigin: 'profile', profileUsername: 'topic-curator' };
    expect(readProfileReaderRoute(state)).toEqual(state);
  });

  it.each([null, {}, { readerOrigin: 'profile' }, { readerOrigin: 'profile', profileUsername: '/bad' },
    { readerOrigin: 'feed', profileUsername: 'reader' }])('keeps unmatched or legacy states on the ordinary reader: %j', state => {
    expect(readProfileReaderRoute(state)).toBeNull();
  });
});
