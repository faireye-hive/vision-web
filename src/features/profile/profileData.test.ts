import { describe, it, expect } from 'vitest';
import type { HivePost } from '../../services/hiveApi';
import { newProfilePosts, profilePostKey, readProfileFields } from './profileData';

describe('Profile data', () => {
  it('accepts partial metadata and preserves intentionally cleared fields', () => {
    const posting = JSON.stringify({ profile: { name: 'Alice', location: 'Here', about: 'Old' } });
    expect(readProfileFields({ name: 'Ali', about: '' }, posting)).toMatchObject({ name: 'Ali', location: 'Here', about: '' });
  });

  it('does not pass objects to components, inputs or URL validators', () => {
    expect(readProfileFields({ name: {}, about: [{}], website: 1, profile_image: [] }, '{')).toEqual({
      name: '', about: '', website: '', location: '', cover_image: '', profile_image: ''
    });
  });

  const first = { author: 'alice', permlink: 'shared' } as HivePost;
  const other = { author: 'bob', permlink: 'shared' } as HivePost;
  it('keeps quick replies from different authors separate despite equal permlinks', () => {
    expect(profilePostKey(first)).not.toEqual(profilePostKey(other));
    expect(newProfilePosts([first, first, other, other])).toEqual([first, other]);
  });

  it('ignores inclusive cursors, duplicate pages and malformed posts', () => {
    expect(newProfilePosts([first, {} as HivePost, other], [first, other])).toEqual([]);
    expect(newProfilePosts([first, other, other], [first])).toEqual([other]);
  });
});
