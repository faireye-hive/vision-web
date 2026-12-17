import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { CurrentUser, KeychainService } from '../services/keychain';
import { VOTE_PUBLISHED_EVENT } from '../utils/authEvents';
import { accountVotingPower } from '../utils/votingPower';
import { pollWhileVisible } from '../utils/visiblePolling';
import { getAccount, getFollowing, getMutedAccounts, getSubscriptions } from '../services/hiveApi';

export interface AuthContextType {
  currentUser: CurrentUser | null;
  votingPower: number | null;
  setCurrentUser: (user: CurrentUser | null) => void;
  login: (user: CurrentUser) => void;
  logout: () => void;
  followingUsersList: string[];
  setFollowingUsersList: React.Dispatch<React.SetStateAction<string[]>>;
  refreshFollowing: () => Promise<void>;
  isFollowing: (username: string) => boolean;
  mutedUsersList: string[];
  mutedUsersLoading: boolean;
  setMutedUsersList: React.Dispatch<React.SetStateAction<string[]>>;
  refreshMuted: () => Promise<void>;
  isMuted: (username: string) => boolean;
  toggleMuteUser: (username: string) => Promise<string | null>;
  joinedCommunities: Record<string, boolean>;
  setCommunitySubscription: (communityName: string, subscribed: boolean) => void;
  toggleJoinCommunity: (communityName: string) => Promise<string | null>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(() => {
    return KeychainService.getCurrentUser();
  });

  const viewer = currentUser?.username.trim().toLowerCase();
  const [mana, setMana] = useState<{ username: string; value: number | null } | null>(null);
  const votingPower = mana?.username === viewer && mana ? mana.value : null;
  useEffect(() => {
    setMana(null);
    if (!viewer) return;
    let active = true;
    let reading = false;
    let voteTimer: ReturnType<typeof setTimeout> | undefined;
    const refreshMana = async () => {
      if (reading || !active || document.visibilityState === 'hidden') return;
      reading = true;
      try {
        const row = await getAccount(viewer, true).catch(() => null);
        if (active) setMana({ username: viewer, value: row?.name === viewer ? accountVotingPower(row) : null });
      } finally {
        reading = false;
      }
    };
    // One visible-tab poll shared by all avatars. Coalesce consecutive votes
    // and give the RPC node one block to reflect the confirmed operation.
    const stop = pollWhileVisible(refreshMana, 60_000);
    const afterVote = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== viewer) return;
      clearTimeout(voteTimer);
      voteTimer = setTimeout(() => { void refreshMana(); }, 3500);
    };
    window.addEventListener(VOTE_PUBLISHED_EVENT, afterVote);
    return () => {
      active = false;
      stop();
      clearTimeout(voteTimer);
      window.removeEventListener(VOTE_PUBLISHED_EVENT, afterVote);
    };
  }, [viewer]);

  const [followingUsersList, setFollowingUsersList] = useState<string[]>([]);
  const [mutedUsersList, setMutedUsersList] = useState<string[]>([]);
  const [mutedLoadedFor, setMutedLoadedFor] = useState<string | null>(null);
  const muteRequest = useRef(0);
  const mutedUsersLoading = !!currentUser && mutedLoadedFor !== currentUser.username;
  const [joinedCommunities, setJoinedCommunities] = useState<Record<string, boolean>>({});

  const refreshFollowing = useCallback(async () => {
    if (!currentUser?.username) {
      setFollowingUsersList([]);
      return;
    }
    try {
      const users = await getFollowing(currentUser.username, '', 100);
      setFollowingUsersList(users || []);
    } catch {
      setFollowingUsersList([]);
    }
  }, [currentUser?.username]);

  const refreshMuted = useCallback(async () => {
    const request = ++muteRequest.current;
    if (!currentUser?.username) {
      setMutedLoadedFor(null);
      setMutedUsersList([]);
      return;
    }
    try {
      const list = await getMutedAccounts(currentUser.username, true);
      if (request !== muteRequest.current) return;
      setMutedUsersList(list || []);
      setMutedLoadedFor(currentUser.username);
    } catch {
      if (request !== muteRequest.current) return;
      setMutedLoadedFor(currentUser.username);
    }
  }, [currentUser?.username]);

  useEffect(() => {
    refreshFollowing();
    refreshMuted();
  }, [refreshFollowing, refreshMuted]);

  useEffect(() => {
    if (!currentUser?.username) {
      setJoinedCommunities({});
      return;
    }
    let mounted = true;
    getSubscriptions(currentUser.username, true)
      .then((rows) => {
        if (!mounted) return;
        const next: Record<string, boolean> = {};
        rows.forEach(([name]) => {
          if (name) next[name] = true;
        });
        setJoinedCommunities(next);
      })
      .catch(() => {
        if (mounted) setJoinedCommunities({});
      });
    return () => {
      mounted = false;
    };
  }, [currentUser?.username]);

  const login = useCallback((user: CurrentUser) => {
    KeychainService.saveCurrentUser(user);
    setCurrentUser(user);
  }, []);

  const logout = useCallback(() => {
    KeychainService.logout();
    setCurrentUser(null);
    setFollowingUsersList([]);
    setMutedUsersList([]);
    setJoinedCommunities({});
  }, []);

  const isFollowing = useCallback(
    (username: string) => {
      const clean = username.trim().toLowerCase().replace(/^@/, '');
      return followingUsersList.some((u) => u.toLowerCase() === clean);
    },
    [followingUsersList]
  );

  const isMuted = useCallback(
    (username: string) => {
      const clean = username.trim().toLowerCase().replace(/^@/, '');
      return mutedUsersList.some((u) => u.toLowerCase() === clean);
    },
    [mutedUsersList]
  );

  const toggleMuteUser = useCallback(
    async (targetUsername: string) => {
      if (!currentUser) {
        window.dispatchEvent(new CustomEvent('nebulosa:open-login'));
        return 'Connect Hive Keychain to mute on chain.';
      }
      const clean = targetUsername.trim().toLowerCase().replace(/^@/, '');
      const currentlyMuted = isMuted(clean);
      const nextMute = !currentlyMuted;
      const response = await KeychainService.muteUser(currentUser.username, clean, nextMute);
      if (!response.success) {
        return response.message || response.error || 'Hive did not accept mute operation.';
      }
      setMutedUsersList((prev) =>
        nextMute ? [...prev, clean] : prev.filter((u) => u.toLowerCase() !== clean)
      );
      return null;
    },
    [currentUser, isMuted]
  );

  const setCommunitySubscription = useCallback((communityName: string, subscribed: boolean) => {
    setJoinedCommunities((prev) => ({ ...prev, [communityName]: subscribed }));
  }, []);

  const toggleJoinCommunity = useCallback(
    async (communityName: string) => {
      if (!currentUser) {
        window.dispatchEvent(new CustomEvent('nebulosa:open-login'));
        return 'Connect Hive Keychain to subscribe on chain.';
      }
      const next = !joinedCommunities[communityName];
      const response = await KeychainService.subscribeCommunity(currentUser.username, communityName, next);
      if (!response.success) {
        return response.message || response.error || 'Hive did not accept this subscription.';
      }
      setCommunitySubscription(communityName, next);
      return null;
    },
    [currentUser, joinedCommunities, setCommunitySubscription]
  );

  const value = useMemo(
    () => ({
      currentUser,
      votingPower,
      setCurrentUser,
      login,
      logout,
      followingUsersList,
      setFollowingUsersList,
      refreshFollowing,
      isFollowing,
      mutedUsersList,
      mutedUsersLoading,
      setMutedUsersList,
      refreshMuted,
      isMuted,
      toggleMuteUser,
      joinedCommunities,
      setCommunitySubscription,
      toggleJoinCommunity,
    }),
    [
      currentUser,
      votingPower,
      login,
      logout,
      followingUsersList,
      refreshFollowing,
      isFollowing,
      mutedUsersList,
      mutedUsersLoading,
      refreshMuted,
      isMuted,
      toggleMuteUser,
      joinedCommunities,
      setCommunitySubscription,
      toggleJoinCommunity,
    ]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
