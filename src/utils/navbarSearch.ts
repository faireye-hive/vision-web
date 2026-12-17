import { COMMUNITY_NAME } from './communityRoutes';

type SearchTarget = { kind: 'account' | 'community' | 'tag'; value: string };

/** Enter, preview actions and history all use the same navigation rules. */
export function navbarSearchTarget(input: string): SearchTarget | null {
  const query = input.trim().toLowerCase();
  if (query.startsWith('@')) {
    const value = query.slice(1).trim();
    return /^[a-z][a-z0-9.-]*$/.test(value) ? { kind: 'account', value } : null;
  }
  if (COMMUNITY_NAME.test(query)) return { kind: 'community', value: query };
  const value = query.replace(/^#/, '').trim();
  return value && value !== '.' && value !== '..' ? { kind: 'tag', value } : null;
}

/** Browser storage can be unavailable or hold a previous, incompatible format. */
export function readRecentSearches(stored: string | null): string[] {
  if (!stored) return [];
  try {
    const values: unknown = JSON.parse(stored);
    return Array.isArray(values) ? values.filter(value => typeof value === 'string' && value.trim()) : [];
  } catch {
    return [];
  }
}
