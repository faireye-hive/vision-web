import type { ProfileReaderAppearance } from '../features/profile/profileStyleTypes';

export interface ProfileReaderRoute {
  readerOrigin: 'profile';
  profileUsername: string;
  readerAppearance?: ProfileReaderAppearance | null;
}

export function readProfileReaderRoute(state: unknown): ProfileReaderRoute | null {
  if (!state || typeof state !== 'object') return null;
  const route = state as Partial<ProfileReaderRoute>;
  if (route.readerOrigin !== 'profile' || typeof route.profileUsername !== 'string'
      || !/^[a-z][a-z0-9.-]{0,15}$/.test(route.profileUsername)) return null;
  return route as ProfileReaderRoute;
}
