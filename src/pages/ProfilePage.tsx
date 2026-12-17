import { BlacklistFlair } from '../components/BlacklistFlair';
import { PostNsfwGate } from '../components/NsfwGate';
import { COMMUNITY_NAME } from '../utils/communityRoutes';
import { Link, useSearchParams } from 'react-router-dom';
import { ProfileConnections } from '../features/profile/components/ProfileConnections';
import { isProfileRelation } from '../services/profileRelations';
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { newProfilePosts, readProfileFields } from '../features/profile/profileData';
import { getSafeImageUrl } from '../utils/sanitize';
import { getSmartTextColors } from '../features/profile/profileColorUtils';
import { getThemeById } from '../features/profile/themes';
import { getInitialTheme } from '../utils/theme';
import {
  HiveAccount,
  HivePost,
  HiveNotification,
  getAccount,
  getAccountPosts,
  getAccountMentions,
  getAccountHistory,
  getProfile,
  calculateReputation,
  calculateVotingPower
} from '../services/hiveApi';
import { useAuth } from '../context/AuthContext';
import { KeychainService } from '../services/keychain';
import {
  ProfileCustomStyle,
  DEFAULT_PROFILE_STYLE,
  FONT_STACKS,
  ProfileReaderAppearance
} from '../features/profile/profileStyleTypes';
import {
  loadProfileStyle,
  saveProfileStyleToBlockchain,
  saveProfileStyleLocal
} from '../services/profileStyleService';
import { getProfileCache, setProfileCache } from '../services/profileCache';
import { ProfilePageSkeleton } from '../features/profile/components/ProfileSkeleton';
import type { ProfileTab } from '../features/profile/components/ProfileFeedSection';
import { ProfileCustomizerDrawer, ProfileMetadataForm } from '../features/profile/components/ProfileCustomizerDrawer';

interface ProfilePageProps {
  username: string;
  onClose: () => void;
  onSelectPost: (post: HivePost, readerAppearance?: ProfileReaderAppearance) => void;
  onOpenUser: (username: string) => void;
  onOpenCommunity?: (communityName: string) => void;
}

export const ProfilePage: React.FC<ProfilePageProps> = (props) => {
  const username = props.username.replace(/^@/, '').trim().toLowerCase();
  // A different account must never inherit in-flight requests, unsaved edits or replies.
  if (!COMMUNITY_NAME.test(username)) return <ProfilePageContent key={username} {...props} />;

  return (
    <PostNsfwGate key={username} post={{ author: username, category: username }} onBack={props.onClose}>
      <ProfilePageContent {...props} />
    </PostNsfwGate>
  );
};

const ProfilePageContent: React.FC<ProfilePageProps> = ({
  username,
  onClose,
  onSelectPost,
  onOpenUser,
  onOpenCommunity
}) => {
  const { 
    currentUser: authUser, 
    isFollowing, 
    setFollowingUsersList,
    isMuted, 
    toggleMuteUser, 
    mutedUsersList 
  } = useAuth();
  const currentUser = username.replace(/^@/, '').trim().toLowerCase();
  const [retryProfile, setRetryProfile] = useState(0);
  const [pendingRelation, setPendingRelation] = useState<'follow' | 'mute' | null>(null);
  const [relationError, setRelationError] = useState('');
  const [tabError, setTabError] = useState<ProfileTab | null>(null);
  const [retryTab, setRetryTab] = useState(0);
  const [pageError, setPageError] = useState<ProfileTab | null>(null);
  const paginationPending = useRef(false);
  const [account, setAccount] = useState<HiveAccount | null>(null);
  const [profile, setProfile] = useState<any>(null);
  const [blogPosts, setBlogPosts] = useState<HivePost[]>([]);
  const [posts, setPosts] = useState<HivePost[]>([]);
  const [comments, setComments] = useState<HivePost[]>([]);
  const [replies, setReplies] = useState<HivePost[]>([]);
  const [mentions, setMentions] = useState<HiveNotification[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<ProfileTab>('blog');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadingComments, setLoadingComments] = useState(false);
  const [loadingReplies, setLoadingReplies] = useState(false);
  const [loadingMentions, setLoadingMentions] = useState(false);
  const [hasMoreBlog, setHasMoreBlog] = useState(true);
  const [hasMorePosts, setHasMorePosts] = useState(true);
  const [hasMoreComments, setHasMoreComments] = useState(true);
  const [hasMoreReplies, setHasMoreReplies] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const currentHasMore = useMemo(() => {
    if (activeTab === 'comments') return hasMoreComments;
    if (activeTab === 'replies') return hasMoreReplies;
    if (activeTab === 'posts') return hasMorePosts;
    if (activeTab === 'blog') return hasMoreBlog;
    return false;
  }, [activeTab, hasMoreComments, hasMoreReplies, hasMorePosts, hasMoreBlog]);

  // Profile Customizer State
  const [style, setStyle] = useState<ProfileCustomStyle>(DEFAULT_PROFILE_STYLE);
  const [isCustomizerOpen, setIsCustomizerOpen] = useState(false);
  const [isSavingStyle, setIsSavingStyle] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const isOwner = Boolean(authUser?.username && authUser.username.toLowerCase() === currentUser);
  const isUserFollowing = isFollowing(currentUser);

  // Detect current app theme for dynamic profile adaptation
  const [appTheme, setAppTheme] = useState(getInitialTheme());

  useEffect(() => {
    // Listen for theme changes (e.g. from the customizer or top nav)
    const observer = new MutationObserver(() => {
      const isDark = document.documentElement.classList.contains('dark');
      setAppTheme(isDark ? 'dark' : 'light');
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  // Compute effective style by merging saved style with theme defaults
  const effectiveStyle = useMemo(() => {
    const theme = getThemeById(style.themeId);
    const themeModeStyle = appTheme === 'dark' ? theme.dark : theme.light;
    
    return {
      ...themeModeStyle,
      themeId: style.themeId,
      sectionsOrder: style.sectionsOrder || themeModeStyle.sectionsOrder,
      hiddenSections: style.hiddenSections || themeModeStyle.hiddenSections,
    };
  }, [style, appTheme]);

  const handleTabChange = useCallback((tab: ProfileTab) => {
    if (tab === activeTab) return;
    setActiveTab(tab);
    setTabError(null);
    // If switching to a tab that is empty, trigger loading immediately if not already loading
    if (tab === 'comments' && comments.length === 0 && !loadingComments) {
      setLoadingComments(true);
    } else if (tab === 'replies' && replies.length === 0 && !loadingReplies) {
      setLoadingReplies(true);
    } else if (tab === 'mentions' && mentions.length === 0 && !loadingMentions) {
      setLoadingMentions(true);
    }
  }, [activeTab, comments.length, replies.length, mentions.length, loadingComments, loadingReplies, loadingMentions]);

  // Load custom profile style for the active user
  useEffect(() => {
    let active = true;
    loadProfileStyle(currentUser).then((loaded) => {
      if (active) setStyle(loaded);
    });
    return () => {
      active = false;
    };
  }, [currentUser]);

  // Load account data, blog, authored posts, and history with SWR caching
  useEffect(() => {
    let mounted = true;
    setError(null);
    setHasMoreBlog(true);
    setHasMorePosts(true);
    setHasMoreComments(true);
    setHasMoreReplies(true);

    // 1. Instant Cache Check (SWR - render instantly if previously visited)
    const cached = getProfileCache(currentUser);
    if (cached && cached.account) {
      setAccount(cached.account);
      setProfile(cached.profile);
      setBlogPosts(cached.blogPosts || []);
      setPosts(cached.posts || []);
      setComments(cached.comments || []);
      setReplies(cached.replies || []);
      setMentions(cached.mentions || []);
      setLoading(false);
    } else {
      setLoading(true);
      setBlogPosts([]);
      setPosts([]);
      setComments([]);
      setReplies([]);
      setMentions([]);
    }

    setLoadingComments(false);
    setLoadingReplies(false);
    setLoadingMentions(false);

    // 2. Resolve through the service TTL; reopening a fresh profile shares its data.
    Promise.all([
      getAccount(currentUser),
      getProfile(currentUser),
      getAccountPosts('blog', currentUser, 20),
      getAccountPosts('posts', currentUser, 20),
      getAccountHistory(currentUser, 25).catch(() => [])
    ])
      .then(([acc, prof, userBlog, userPosts, userHistory]) => {
        if (!mounted) return;
        if (!acc) {
          if (!cached?.account) {
            setError(`@${currentUser} was not found on Hive.`);
            setAccount(null);
          }
        } else {
          setAccount(acc);
          setProfile(prof);
          
          const uniqueBlog = newProfilePosts(userBlog);
          const uniquePosts = newProfilePosts(userPosts);
          setBlogPosts(uniqueBlog);
          setPosts(uniquePosts);
          setHasMoreBlog(userBlog.length === 20);
          setHasMorePosts(userPosts.length === 20);

          setHistory((userHistory || []).slice().reverse());

          // Save fresh snapshot to SWR cache
          setProfileCache(currentUser, {
            account: acc,
            profile: prof,
            blogPosts: uniqueBlog,
            posts: uniquePosts
          });
        }
        setLoading(false);
      })
      .catch((err) => {
        if (!mounted) return;
        if (!cached?.account) {
          setError(err?.message || 'Could not load this profile.');
        }
        setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [currentUser, retryProfile]);

  // Blog and posts already load with the profile. Only fetch the secondary
  // activity tabs when selected, and never treat an empty result as 'loading'.
  useEffect(() => {
    if (activeTab !== 'comments' && activeTab !== 'replies') return;
    const isComments = activeTab === 'comments';
    const setPending = isComments ? setLoadingComments : setLoadingReplies;
    if ((isComments ? comments : replies).length > 0) {
      setPending(false);
      return;
    }
    let mounted = true;
    setPending(true);
    getAccountPosts(activeTab, currentUser, 20)
      .then(items => {
        if (!mounted) return;
        const unique = newProfilePosts(items);
        if (isComments) {
          setComments(unique);
          setHasMoreComments(items.length === 20);
          setProfileCache(currentUser, { comments: unique });
        } else {
          setReplies(unique);
          setHasMoreReplies(items.length === 20);
          setProfileCache(currentUser, { replies: unique });
        }
      })
      .catch(() => { if (mounted) setTabError(activeTab); })
      .finally(() => { if (mounted) setPending(false); });
    return () => { mounted = false; };
  }, [activeTab, currentUser, retryTab]);

  useEffect(() => {
    if (activeTab !== 'mentions') return;
    if (mentions.length > 0) return;

    // Check SWR cache first for instant render
    const cached = getProfileCache(currentUser);
    if (cached && cached.mentions && cached.mentions.length > 0) {
      setMentions(cached.mentions);
      setLoadingMentions(false);
    } else {
      setLoadingMentions(true);
    }

    let mounted = true;
    getAccountMentions(currentUser, 40)
      .then((items) => {
        if (mounted) {
          setMentions(items || []);
          setProfileCache(currentUser, { mentions: items || [] });
        }
      })
      .catch(() => {
        if (mounted && mentions.length === 0) setMentions([]);
      })
      .finally(() => {
        if (mounted) setLoadingMentions(false);
      });
    return () => {
      mounted = false;
    };
  }, [activeTab, currentUser]);

  const visibleBlogPosts = useMemo(() => blogPosts.filter(post =>
    !mutedUsersList.includes(post.author.toLowerCase())
  ), [blogPosts, mutedUsersList]);

  const visiblePosts = useMemo(() => posts.filter(post =>
    !mutedUsersList.includes(post.author.toLowerCase())
  ), [posts, mutedUsersList]);

  const visibleComments = useMemo(() => {
    return comments.filter((c) => !mutedUsersList.includes(c.author.toLowerCase()));
  }, [comments, mutedUsersList]);

  const visibleReplies = useMemo(() => {
    return replies.filter((r) => !mutedUsersList.includes(r.author.toLowerCase()));
  }, [replies, mutedUsersList]);

  const visibleMentions = useMemo(() => {
    return mentions.filter((m) => {
      const actor = (m.msg || '').match(/@([a-z0-9.-]+)/i)?.[1]?.toLowerCase();
      return !actor || !mutedUsersList.includes(actor);
    });
  }, [mentions, mutedUsersList]);

  const isTabLoading = (activeTab === 'comments' && loadingComments)
    || (activeTab === 'replies' && loadingReplies)
    || (activeTab === 'mentions' && loadingMentions);

  const loadMore = async () => {
    let list: HivePost[] = [];
    let sort: 'blog' | 'posts' | 'comments' | 'replies' = 'blog';
    if (activeTab === 'comments') {
      list = comments;
      sort = 'comments';
    } else if (activeTab === 'replies') {
      list = replies;
      sort = 'replies';
    } else if (activeTab === 'posts') {
      list = posts;
      sort = 'posts';
    } else {
      list = blogPosts;
      sort = 'blog';
    }

    if (paginationPending.current || list.length === 0 || !currentHasMore || pageError === activeTab) return;
    paginationPending.current = true;
    const last = list[list.length - 1];
    setLoadingMore(true);
    try {
      const more = await getAccountPosts(sort, currentUser, 20, true, last.author, last.permlink);
      const fresh = newProfilePosts(more, list);

      if (fresh.length === 0 || more.length < 20) {
        if (activeTab === 'comments') setHasMoreComments(false);
        else if (activeTab === 'replies') setHasMoreReplies(false);
        else if (activeTab === 'posts') setHasMorePosts(false);
        else setHasMoreBlog(false);
      }

      if (fresh.length > 0) {
        const next = [...list, ...fresh];
        if (sort === 'comments') setComments(next);
        else if (sort === 'replies') setReplies(next);
        else if (sort === 'posts') setPosts(next);
        else setBlogPosts(next);
        setProfileCache(currentUser, { [sort === 'blog' ? 'blogPosts' : sort]: next });
      }
    } catch {
      // A visible sentinel would otherwise request a failing page on every render.
      setPageError(activeTab);
    } finally {
      paginationPending.current = false;
      setLoadingMore(false);
    }
  };

  const metaProfile = useMemo(() => readProfileFields(profile?.metadata?.profile, account?.posting_json_metadata),
    [profile, account?.posting_json_metadata]);
  const isUserMuted = isMuted(currentUser);

  const changeRelation = async (kind: 'follow' | 'mute') => {
    if (pendingRelation || isOwner) return;
    if (!authUser) {
      window.dispatchEvent(new CustomEvent('nebulosa:open-login'));
      return;
    }
    setPendingRelation(kind);
    setRelationError('');
    try {
      if (kind === 'mute') {
        const error = await toggleMuteUser(currentUser);
        if (error) setRelationError(error);
      } else {
        const result = await KeychainService.followUser(authUser.username, currentUser, !isUserFollowing);
        if (!result.success) {
          setRelationError(result.message || result.error || 'Could not update following.');
          return;
        }
        setFollowingUsersList(previous => isUserFollowing
          ? previous.filter(name => name.toLowerCase() !== currentUser)
          : [...new Set([...previous, currentUser])]);
      }
    } catch {
      setRelationError('Could not update this account. Please try again.');
    } finally {
      setPendingRelation(null);
    }
  };

  const handleCommentReply = async (post: HivePost, body: string): Promise<boolean> => {
    if (!authUser) {
      window.dispatchEvent(new CustomEvent('nebulosa:open-login'));
      return false;
    }
    if (!body.trim()) return false;
    const res = await KeychainService.postComment(authUser.username, post.author, post.permlink, body.trim())
      .catch(() => ({ success: false, message: 'Could not submit your reply. Please try again.' }));
    if (res.success) {
      setTimeout(() => {
        getAccountPosts('replies', currentUser, 20, true).then((items) => {
          if (items) setReplies(items);
        }).catch(() => {});
      }, 2500);
      return true;
    } else {
      alert(res.message || 'Error broadcasting reply to Hive.');
      return false;
    }
  };

  const handleSaveToBlockchain = async (profileData?: ProfileMetadataForm) => {
    if (!authUser || !isOwner || isSavingStyle) return;
    setIsSavingStyle(true);
    setSaveMessage(null);
    try {
      if (profileData) {
        const resProfile = await KeychainService.updateProfile(authUser.username, {
          ...profileData,
          theme_id: style.themeId
        });
        if (!resProfile.success) {
          setSaveMessage({ type: 'error', text: resProfile.message || resProfile.error || 'Profile update was not approved.' });
          return; // Do not open a second signing request after a rejected first one.
        }

        setAccount((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            posting_json_metadata: JSON.stringify({
              profile: {
                ...profileData,
                theme_id: style.themeId,
                version: 2
              }
            })
          };
        });

        setProfile((prev: any) => ({
          ...prev,
          metadata: {
            ...(prev?.metadata || {}),
            profile: {
              ...(prev?.metadata?.profile || {}),
              ...profileData,
              theme_id: style.themeId
            }
          }
        }));
      }

      const resStyle = await saveProfileStyleToBlockchain(authUser.username, style);

      if (!resStyle.success) {
        const prefix = profileData ? 'Profile updated, but the layout was not published. ' : '';
        setSaveMessage({ type: 'error', text: prefix + (resStyle.message || 'Could not publish the layout.') });
        return;
      }
      setSaveMessage({ type: 'success', text: profileData ? 'Profile and layout published to Hive.' : 'Layout published to Hive.' });
    } catch (err: any) {
      setSaveMessage({ type: 'error', text: err?.message || 'Error saving profile.' });
    } finally {
      setIsSavingStyle(false);
    }
  };

  const handleSaveLocalDraft = (profileData?: ProfileMetadataForm) => {
    if (!authUser || !isOwner) return;
    if (!saveProfileStyleLocal(authUser.username, style)) {
      setSaveMessage({ type: 'error', text: 'Could not save the draft. Check browser storage and try again.' });
      return;
    }
    if (profileData) {
      setProfile((prev: any) => ({
        ...prev,
        metadata: {
          ...(prev?.metadata || {}),
          profile: {
            ...(prev?.metadata?.profile || {}),
            ...profileData,
            theme_id: style.themeId
          }
        }
      }));
    }
    setSaveMessage({
      type: 'success',
      text: 'Theme saved on this device. Profile edits are only a preview.'
    });
  };

  const handleVote = async (post: HivePost, weight: number) => {
    if (!authUser) {
      window.dispatchEvent(new CustomEvent('nebulosa:open-login'));
      return;
    }
    const res = await KeychainService.vote(authUser.username, post.author, post.permlink, weight);
    if (!res.success) {
      alert(res.message || 'Error voting');
    }
  };

  const handleReblog = async (post: HivePost) => {
    if (!authUser) {
      window.dispatchEvent(new CustomEvent('nebulosa:open-login'));
      return;
    }
    const confirmed = window.confirm(`Reblog post by @${post.author} to your followers?`);
    if (!confirmed) return;
    const res = await KeychainService.reblog(authUser.username, post.author, post.permlink);
    if (res.success) {
      alert('Post reblogged successfully!');
    } else {
      alert(res.message || 'Error reblogging');
    }
  };

  const retryActivity = () => {
    if (tabError === activeTab) {
      setTabError(null);
      setRetryTab(value => value + 1);
    } else {
      setPageError(null);
    }
  };
  const wallpaper = getSafeImageUrl(effectiveStyle.backgroundUrl, { width: 1600, requireProxy: true });
  const isDefaultTheme = getThemeById(style.themeId).id === 'clean-slate';
  const [connectionParams] = useSearchParams();
  const connectionType = connectionParams.get('list');

  const smartPageColors = getSmartTextColors(effectiveStyle.textColor, effectiveStyle.textSecondaryColor, effectiveStyle.backgroundColor);

  return (
    <div
      id="profile-page-container"
      className="relative min-h-screen transition-colors duration-200"
      style={
        {
          fontFamily: FONT_STACKS[effectiveStyle.fontFamily as keyof typeof FONT_STACKS] || undefined,
          '--profile-accent': effectiveStyle.accentColor,
          '--profile-bg': effectiveStyle.backgroundColor || undefined,
          '--profile-card-bg': effectiveStyle.cardBackgroundColor || undefined,
          '--profile-header-bg': effectiveStyle.headerBackgroundColor || undefined,
          '--profile-text': smartPageColors.textColor || undefined,
          '--profile-text-muted': smartPageColors.textSecondaryColor || undefined,
          backgroundColor: effectiveStyle.backgroundColor || undefined,
          color: smartPageColors.textColor || undefined
        } as React.CSSProperties
      }
    >
      {/* Solid Background Color Layer if defined */}
      {effectiveStyle.backgroundColor && (
        <div
          className="fixed inset-0 pointer-events-none z-0 transition-colors duration-300"
          style={{ backgroundColor: effectiveStyle.backgroundColor }}
        />
      )}

      {/* Isolated Wallpaper Background Layer for Profile */}
      {wallpaper && (
        <div
          className="fixed inset-0 pointer-events-none z-0 bg-cover bg-center transition-all duration-300"
          style={{
            backgroundImage: `url("${wallpaper}")`,
            filter: (effectiveStyle.backgroundBlur > 0 && !isCustomizerOpen) ? `blur(${effectiveStyle.backgroundBlur}px)` : undefined,
            transform: (effectiveStyle.backgroundBlur > 0 && !isCustomizerOpen) ? 'scale(1.05)' : undefined
          }}
        >
          <div
            className="absolute inset-0 bg-black transition-opacity duration-300"
            style={{ opacity: effectiveStyle.backgroundOverlayOpacity / 100 }}
          />
        </div>
      )}

      <div className="relative z-10 max-w-full mx-auto px-2 sm:px-6 pb-16 animate-in fade-in duration-150">


        {!isProfileRelation(connectionType) && !isDefaultTheme && (
            <nav aria-label="Connections and moderation" className="mx-auto flex w-full max-w-[1392px] flex-wrap justify-end gap-2 pt-4 text-xs font-semibold text-slate-500 dark:text-slate-400">
              <BlacklistFlair username={currentUser} />
              {!isOwner && <Link to={`/chat?to=${encodeURIComponent(currentUser)}`} className="rounded-xl bg-blue-600 px-3 py-2 text-white hover:bg-blue-700">Send message</Link>}
              <Link className="rounded-lg px-3 py-2 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-slate-800" to={`/lists?owner=${encodeURIComponent(currentUser)}`}>Public lists</Link>
              <Link className="rounded-lg px-3 py-2 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-slate-800" to={`?list=followers`}>Followers</Link>
              <Link className="rounded-lg px-3 py-2 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-slate-800" to={`?list=following`}>Following</Link>
              <Link className="rounded-lg px-3 py-2 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-slate-800" to={`?list=muted`}>Moderation lists</Link>
            </nav>
        )}

        {/* Loading and Error States */}
        {isProfileRelation(connectionType) ? (
          <ProfileConnections key={currentUser} username={currentUser} type={connectionType} />
        ) : loading ? (
          <ProfilePageSkeleton isOwner={isOwner} />
        ) : error ? (
          <div className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-md border border-rose-100 dark:border-rose-950/50 rounded-3xl p-12 text-center space-y-3 shadow-xs">
            <p className="text-sm font-bold text-rose-600 dark:text-rose-400">{error}</p>
            <button
              type="button"
              onClick={() => setRetryProfile(attempt => attempt + 1)}
              className="text-xs font-bold text-blue-600 hover:underline"
            >
              Retry profile
            </button>
          </div>
        ) : account && (
          <>

            {relationError && <p role="alert" className="mx-auto mt-3 max-w-[1392px] wrap-anywhere rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200">{relationError}</p>}
            {!isDefaultTheme && (tabError === activeTab || pageError === activeTab) && (
              <p role="alert" className="mx-auto max-w-[1392px] rounded-xl bg-rose-50 px-3 text-sm text-rose-800">
                Could not load {activeTab}. <button type="button" className="min-h-10 px-2 underline" onClick={retryActivity}>Retry</button>
              </p>
            )}
            {(() => {
              const theme = getThemeById(style.themeId);
              const ThemeLayout = theme.Layout;
              
              // Pre-calculate stats for the theme
              const reputation = account ? calculateReputation(account.reputation) : 25;
              const votingPower = account ? calculateVotingPower(account.voting_power, account.last_vote_time) : 100;
              const followerCount = profile?.stats?.followers || 0;
              const followingCount = profile?.stats?.following || 0;
              const postCount = profile?.stats?.post_count || account?.post_count || 0;

              return (
                <ThemeLayout
                  account={account}
                  profile={{ ...profile, metadata: { ...profile?.metadata, profile: metaProfile } }}
                  blog={visibleBlogPosts}
                  blogPosts={visibleBlogPosts}
                  posts={visiblePosts}
                  comments={visibleComments}
                  replies={visibleReplies}
                  mentions={visibleMentions}
                  history={history}
                  reputation={reputation}
                  votingPower={votingPower}
                  followerCount={followerCount}
                  followingCount={followingCount}
                  postCount={postCount}
                  isOwner={isOwner}
                  isFollowing={isUserFollowing}
                  pendingRelation={pendingRelation}
                  onFollowToggle={() => changeRelation('follow')}
                  isMuted={isUserMuted}
                  onMuteToggle={() => changeRelation('mute')}
                  onCommentReply={handleCommentReply}
                  onVote={handleVote}
                  onReblog={handleReblog}
                  onOpenCustomizer={() => { setSaveMessage(null); setIsCustomizerOpen(true); }}
                  onSelectPost={(post) => onSelectPost(post, {
                    themeId: effectiveStyle.themeId,
                    accentColor: effectiveStyle.accentColor,
                    backgroundColor: effectiveStyle.backgroundColor,
                    cardBackgroundColor: effectiveStyle.cardBackgroundColor,
                    textColor: effectiveStyle.textColor,
                    textSecondaryColor: effectiveStyle.textSecondaryColor
                  })}
                  onOpenUser={onOpenUser}
                  onOpenCommunity={onOpenCommunity}
                  activeTab={activeTab}
                  setActiveTab={handleTabChange}
                  loadingMore={loadingMore}
                  onLoadMore={loadMore}
                  hasMore={currentHasMore && pageError !== activeTab}
                  activityError={tabError === activeTab ? 'initial' : pageError === activeTab ? 'next' : undefined}
                  retryActivity={retryActivity}
                  tabLoading={isTabLoading}
                />
              );
            })()}
          </>
        )}
      </div>

      {/* In-Place Profile Customizer Drawer */}
      <ProfileCustomizerDrawer
        isOpen={isOwner && isCustomizerOpen}
        onClose={() => setIsCustomizerOpen(false)}
        style={style}
        onChange={setStyle}
        initialProfile={metaProfile}
        onSaveToBlockchain={handleSaveToBlockchain}
        onSaveLocalDraft={handleSaveLocalDraft}
        isSaving={isSavingStyle}
        saveMessage={saveMessage}
      />
    </div>
  );
};
