import { useAuth } from '../../../context/AuthContext';
import { VotingPowerAvatar } from '../../../components/VotingPowerAvatar';
import { PostNsfwGate } from '../../../components/NsfwGate';
import { BlacklistFlair } from '../../../components/BlacklistFlair';
import { Link } from 'react-router-dom';
import React, { useState, useEffect, useRef } from 'react';
import { 
  Palette,
  List,
  Shield,
  ArrowRight,
  ChevronDown,
  MapPin, 
  Link as LinkIcon, 
  Calendar,
  Heart,
  MessageCircle,
  Repeat,
  Loader2,
  MessageSquare,
  Undo2,
  AtSign,
  UserPlus,
  UserMinus,
  PenLine,
  Volume2,
  VolumeX,
  Send,
  Rss,
  ExternalLink
} from 'lucide-react';
import { ProfileTheme, ThemeProps } from './themeTypes';
import { getHiveAvatarUrl, getPostThumbnail, getPostSnippet, HivePost } from '../../../services/hiveApi';
import { DEFAULT_PROFILE_STYLE } from '../profileStyleTypes';
import { useNavigation } from '../../../context/NavigationContext';
import { getSafeProfileWebsite } from '../../../utils/urlSafety';
import { getProxiedHiveAvatarUrl } from '../../../utils/hiveAvatar';
import { AVATAR_PLACEHOLDER } from '../../../utils/imageFallback';
import { profilePostKey } from '../profileData';
import { getSafeImageUrl, markdownToSafeHtml } from '../../../utils/sanitize';
import { hasScamCommentSignals, hasSuspiciousCommentLanguage } from '../../../utils/scamAlert';
import { ScamAlertNotice } from '../../../components/ScamAlertNotice';

/**
 * THEME: Clean Slate (Default)
 * Replicates the modern, clean interface with integrated banner info,
 * left sidebar stats, card-based feed layout, infinite scroll,
 * reblog indicators, and inline comment replies.
 */

const formatDate = (dateStr: string) => {
  if (!dateStr) return '';
  return new Date(dateStr).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
};

const ThemeHeader: React.FC<ThemeProps> = ({
  account, profile, followerCount, followingCount, postCount, setActiveTab,
  isOwner, isFollowing, onFollowToggle, isMuted, onMuteToggle, onOpenCustomizer, pendingRelation
}) => {
  const meta = profile?.metadata?.profile || {};
  const username = account?.name || '';
  const cover = getSafeImageUrl(meta.cover_image, { width: 1400, requireProxy: true });
  const avatar = getProxiedHiveAvatarUrl(meta.profile_image, username, 'large');
  const [failedCover, setFailedCover] = useState<string>();
  const [failedAvatar, setFailedAvatar] = useState<string>();
  const { votingPower: ownVotingPower } = useAuth();
  const imageSource = failedAvatar === avatar ? AVATAR_PLACEHOLDER : avatar;
  const onImageError = failedAvatar === avatar ? undefined : () => setFailedAvatar(avatar);
  const secondary = 'inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800';
  const listLink = 'inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-slate-950/65 px-3 text-xs font-medium text-white transition hover:bg-slate-950/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';
  const statClass = 'flex min-h-11 min-w-0 flex-col items-center justify-center rounded-lg px-1 text-xs font-medium text-slate-500 transition hover:bg-blue-50 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-slate-400 dark:hover:bg-blue-950 dark:hover:text-blue-300 sm:min-w-20';
  const openPosts = () => {
    setActiveTab('posts');
    const tab = document.getElementById('profile-posts-tab');
    tab?.focus({ preventScroll: true });
    tab?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <header className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-800 dark:bg-[#111827]">
      <div className="relative h-28 overflow-hidden bg-slate-950 sm:h-40 lg:h-44">
        {/* A lightweight orbital backdrop also covers missing or failed covers. */}
        <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(ellipse_at_20%_115%,#307de5,transparent_60%),radial-gradient(ellipse_at_85%_0%,#6542ae,transparent_65%),linear-gradient(115deg,#132e62,#161339)]">
          <svg viewBox="0 0 900 160" preserveAspectRatio="xMidYMid slice" className="h-full w-full text-white">
            <g fill="none" stroke="currentColor" strokeOpacity=".2" transform="rotate(-14 440 80)">
              <ellipse cx="440" cy="80" rx="330" ry="65" />
              <ellipse cx="440" cy="80" rx="385" ry="87" />
              <ellipse cx="440" cy="80" rx="455" ry="110" />
              <circle cx="440" cy="145" r="3" fill="currentColor" />
              <circle cx="245" cy="5" r="2" fill="currentColor" />
            </g>
          </svg>
        </div>
        {cover && failedCover !== cover && <img src={cover} alt="" onError={() => setFailedCover(cover)} className="absolute inset-0 h-full w-full object-cover" />}
        <nav aria-label="Connections and moderation" className="absolute inset-x-3 top-3 flex justify-end gap-2 sm:inset-x-5 sm:top-5">
          <Link to={`/lists?owner=${encodeURIComponent(username)}`} className={listLink}><List className="size-4" />Public lists</Link>
          <Link to="?list=muted" className={listLink}><Shield className="size-4" />Moderation lists</Link>
        </nav>
      </div>
      <div className="relative px-3 pb-3 sm:px-6 sm:pb-5">
        <div className="flex items-start justify-between gap-1.5">
          {isOwner ? (
            <VotingPowerAvatar announce className="-mt-8 size-16 min-[380px]:-mt-10 min-[380px]:size-20 sm:-mt-12 sm:size-24" value={ownVotingPower}>
              <img src={imageSource} alt="" onError={onImageError} className="size-full object-cover" />
            </VotingPowerAvatar>
          ) : (
            <img src={imageSource} alt={`${username} avatar`} onError={onImageError}
              className="-mt-8 size-16 shrink-0 rounded-2xl border-4 border-white bg-slate-100 object-cover shadow-sm dark:border-[#111827] min-[380px]:-mt-10 min-[380px]:size-20 sm:-mt-12 sm:size-24 sm:rounded-3xl"
            />
          )}
          <div className="flex min-w-0 flex-wrap justify-end gap-1.5 pt-2.5 sm:gap-2 sm:pt-3">
            {isOwner ? (
              <button type="button" onClick={onOpenCustomizer} aria-haspopup="dialog" className={`${secondary} px-3.5`}>
                <Palette className="size-4 text-blue-500" /> Edit profile
              </button>
            ) : (
              <>
                <Link to={`/chat?to=${encodeURIComponent(username)}`} title="Message" className={`${secondary} w-10 min-[393px]:w-auto min-[393px]:px-3`}>
                  <MessageSquare className="size-4" /><span className="sr-only min-[393px]:not-sr-only">Message</span>
                </Link>
                <button type="button" onClick={onFollowToggle} disabled={!!pendingRelation} aria-busy={pendingRelation === 'follow'} aria-pressed={isFollowing}
                  title={isFollowing ? `Unfollow @${username}` : `Follow @${username}`}
                  className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-3 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-60 sm:px-4 ${isFollowing ? 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200' : 'bg-blue-600 text-white hover:bg-blue-700'}`}>
                  {pendingRelation === 'follow' ? <Loader2 className="size-4 animate-spin" /> : isFollowing ? <UserMinus className="hidden size-4 min-[380px]:block" /> : <UserPlus className="hidden size-4 min-[380px]:block" />}
                  {isFollowing ? 'Following' : 'Follow'}
                </button>
                {onMuteToggle && <button type="button" onClick={onMuteToggle} disabled={!!pendingRelation} aria-busy={pendingRelation === 'mute'} aria-label={isMuted ? 'Unmute account' : 'Mute account'} aria-pressed={isMuted} title={isMuted ? 'Unmute account' : 'Mute account'} className={`${secondary} w-10 disabled:opacity-60`}>
                  {pendingRelation === 'mute' ? <Loader2 className="size-4 animate-spin" /> : isMuted ? <VolumeX className="size-4 text-rose-500" /> : <Volume2 className="size-4" />}
                </button>}
              </>
            )}
          </div>
        </div>
        <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <h1 className="wrap-anywhere text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">{meta.name || username}</h1>
            <p className="mt-0.5 wrap-anywhere text-sm text-slate-500 dark:text-slate-400">@{username}<BlacklistFlair username={username} /></p>
          </div>
          <nav aria-label="Profile statistics" className="grid shrink-0 grid-cols-3 gap-1 border-t border-slate-100 pt-2 dark:border-slate-800 sm:border-0 sm:pt-0">
            <button type="button" onClick={openPosts} className={statClass}>
              <strong className="text-base font-bold tabular-nums text-slate-900 dark:text-slate-100 sm:text-lg">{postCount.toLocaleString()}</strong>Posts
            </button>
            {[{ label: 'Followers', value: followerCount }, { label: 'Following', value: followingCount }].map(stat => (
              <Link key={stat.label} to={`?list=${stat.label.toLowerCase()}`} className={statClass}>
                <strong className="text-base font-bold tabular-nums text-slate-900 dark:text-slate-100 sm:text-lg">{stat.value.toLocaleString()}</strong>{stat.label}
              </Link>
            ))}
          </nav>
        </div>
      </div>
    </header>
  );
};

const ThemeSidebar: React.FC<ThemeProps> = ({ profile, account, votingPower, reputation, isOwner, onOpenCustomizer }) => {
  const meta = profile?.metadata?.profile || {};
  const [showDetails, setShowDetails] = useState(false);
  const { votingPower: ownVotingPower } = useAuth();
  const actualVotingPower = isOwner ? ownVotingPower : votingPower;
  const rawWebsite = typeof meta.website === 'string' ? meta.website.trim() : '';
  const website = getSafeProfileWebsite(meta.website);

  return (
    <aside className="min-w-0 space-y-3 lg:sticky lg:top-20">
      <section aria-label="About this profile" className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-[#111827]">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">About</h2>
          <button type="button" aria-expanded={showDetails} aria-controls="profile-about-details" onClick={() => setShowDetails(!showDetails)} className="inline-flex min-h-10 items-center gap-1 rounded-md px-2 text-xs font-medium text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-slate-400 lg:hidden">Details <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showDetails ? 'rotate-180' : ''}`} /></button>
        </div>
        <p className="wrap-anywhere text-sm leading-relaxed text-slate-600 dark:text-slate-300">{meta.about || 'No bio added yet.'}</p>
        <div id="profile-about-details" className={showDetails ? 'block' : 'hidden lg:block'}>
        <div className="mt-4 flex flex-wrap gap-x-4 gap-y-3 border-t border-slate-100 pt-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300 lg:flex-col lg:flex-nowrap">
          {meta.location && <span className="flex min-w-0 max-w-full items-center gap-2"><MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" /><span className="wrap-anywhere min-w-0">{meta.location}</span></span>}
          {rawWebsite && (website ? <a href={website.href} target="_blank" rel="noopener noreferrer" title={website.href} className="group flex min-w-0 max-w-full items-center gap-2 rounded-md transition hover:text-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:text-blue-400">
            <LinkIcon className="h-3.5 w-3.5 shrink-0 text-slate-400" /><span className="truncate">{website.hostname.replace(/^www\./, '')}{website.pathname === '/' ? '' : website.pathname}</span><ExternalLink className="h-3 w-3 shrink-0 text-slate-400" />
          </a> : <span className="break-all">{rawWebsite}</span>)}
          {account?.created && <span className="flex items-center gap-2"><Calendar className="h-3.5 w-3.5 shrink-0 text-slate-400" />Joined {formatDate(account.created)}</span>}
        </div>
        <details className="group mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
          <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 rounded text-xs font-medium text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-slate-400 [&::-webkit-details-marker]:hidden">
            Account details <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
          </summary>
          <dl className="mt-3 space-y-2 text-xs text-slate-500 dark:text-slate-400">
            <div className="flex justify-between gap-2"><dt>Voting power</dt><dd className="font-semibold text-slate-700 dark:text-slate-200">{actualVotingPower === null ? '—' : `${Math.round(actualVotingPower)}%`}</dd></div>
            <div className="flex justify-between gap-2"><dt>Reputation</dt><dd className="font-semibold text-slate-700 dark:text-slate-200">{reputation}</dd></div>
          </dl>
        </details>
        </div>
      </section>
      {isOwner && <button type="button" onClick={onOpenCustomizer} className="group hidden w-full items-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-white/50 p-4 text-left transition hover:border-blue-300 hover:bg-blue-50/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900/50 dark:hover:bg-slate-800 lg:flex">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950 dark:text-blue-300"><Palette className="h-4 w-4" /></span>
        <span className="min-w-0 flex-1"><span className="block text-xs font-semibold text-slate-800 dark:text-slate-100">Make it yours</span><span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">Explore profile templates</span></span>
        <ArrowRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5" />
      </button>}
    </aside>
  );
};

const ThemeFeed: React.FC<ThemeProps> = (props) => {
  const { 
    account, posts, comments, replies, mentions, activeTab, setActiveTab, onSelectPost, 
    onVote, onReblog, loadingMore, onLoadMore, onCommentReply, tabLoading, hasMore 
  } = props;

  const { openAuthorProfile } = useNavigation();
  const [hideMobileTabs, setHideMobileTabs] = useState(false);
  const feedRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const feed = feedRef.current;
    if (!feed) return;

    const mobile = window.matchMedia('(width < 48rem)');
    const scrollThreshold = 8;
    let lastY = 0;
    let directionStartY = 0;
    let direction = 0;
    let passedTabs = false;
    let hidden = false;

    const updateVisibility = (nextHidden: boolean) => {
      if (nextHidden === hidden) return;
      hidden = nextHidden;
      setHideMobileTabs(hidden);
    };

    const resetScrollTracking = () => {
      lastY = Math.max(0, window.scrollY);
      directionStartY = lastY;
      direction = 0;
      passedTabs = mobile.matches && feed.getBoundingClientRect().top <= 0;
      updateVisibility(passedTabs);
    };

    const handleScroll = () => {
      if (!mobile.matches) return;

      const y = Math.max(0, window.scrollY);
      const nextDirection = Math.sign(y - lastY);
      if (nextDirection && nextDirection !== direction) {
        directionStartY = lastY;
        direction = nextDirection;
      }

      // The feed starts at the tabs' original position, even when they are sticky.
      const atTop = feed.getBoundingClientRect().top <= 0;
      if (!atTop) {
        updateVisibility(false);
      } else if (!passedTabs && nextDirection > 0) {
        updateVisibility(true);
      } else if (nextDirection && Math.abs(y - directionStartY) >= scrollThreshold) {
        updateVisibility(nextDirection > 0);
      }

      passedTabs = atTop;
      lastY = y;
    };

    resetScrollTracking();
    mobile.addEventListener('change', resetScrollTracking);
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      mobile.removeEventListener('change', resetScrollTracking);
      window.removeEventListener('scroll', handleScroll);
    };
  }, []);

  const blogList = props.blog || props.blogPosts || posts;
  const displayPosts = 
    activeTab === 'comments' 
      ? comments 
      : activeTab === 'replies' 
      ? replies 
      : activeTab === 'posts' 
      ? posts 
      : activeTab === 'mentions'
      ? []
      : blogList;

  const mentionsList = mentions || [];

  // Inline Quick Reply state for Replies tab only
  const [replyTexts, setReplyTexts] = useState<Record<string, string>>({});
  const [submittingReply, setSubmittingReply] = useState<Record<string, boolean>>({});
  const [replyFeedback, setReplyFeedback] = useState<Record<string, string>>({});

  const handleSendReply = async (post: HivePost) => {
    const key = profilePostKey(post);
    const text = replyTexts[key]?.trim();
    if (!text || !onCommentReply || submittingReply[key]) return;

    setSubmittingReply(prev => ({ ...prev, [key]: true }));
    try {
      const success = await onCommentReply(post, text);
      if (success) {
        setReplyTexts(prev => ({ ...prev, [key]: '' }));
        setReplyFeedback(prev => ({ ...prev, [key]: 'Reply broadcasted to Hive!' }));
        setTimeout(() => {
          setReplyFeedback(prev => {
            const next = { ...prev };
            delete next[key];
            return next;
          });
        }, 4000);
      }
    } finally {
      setSubmittingReply(prev => ({ ...prev, [key]: false }));
    }
  };

  // Infinite Scroll Observer Sentinel with hasMore protection
  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!sentinelRef.current) return;
    if (hasMore === false) return; // Do not observe or re-trigger if end of feed reached!

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && !loadingMore) {
          onLoadMore();
        }
      },
      { rootMargin: '300px' }
    );
    observer.observe(sentinelRef.current);
    return () => observer.disconnect();
  }, [loadingMore, onLoadMore, hasMore]);

  const showQuickReply = activeTab === 'replies';
  const retryMessage = (
    <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200">
      Could not load {props.activityError === 'next' ? 'more ' : ''}{activeTab}.{' '}
      <button type="button" onClick={props.retryActivity} className="min-h-10 px-2 font-semibold underline">Retry</button>
    </div>
  );

  return (
    <div ref={feedRef} className="space-y-3 w-full min-w-0">
      {/* Tab Navigation with Icons */}
      <nav aria-label="Profile sections" key="feed-tabs" className={`sticky top-14 z-20 flex w-full min-w-0 items-center justify-between gap-0.5 overflow-x-auto no-scrollbar sm:justify-start sm:gap-1 rounded-2xl border border-slate-200/80 bg-white/95 p-1.5 shadow-sm backdrop-blur-md md:top-[72px] dark:border-slate-800 dark:bg-[#111827]/95 ${hideMobileTabs ? 'max-md:invisible' : ''}`}>
        {[
          { id: 'blog', label: 'Blog', icon: Rss },
          { id: 'posts', label: 'Posts', icon: PenLine },
          { id: 'comments', label: 'Comments', icon: MessageSquare },
          { id: 'replies', label: 'Replies', icon: Undo2 },
          { id: 'mentions', label: 'Mentions', icon: AtSign }
        ].map(tab => {
          const isActive = activeTab === tab.id;
          return (
            <button 
              key={tab.id}
              id={`profile-${tab.id}-tab`}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => setActiveTab(tab.id as any)}
              className={`scroll-mt-24 text-[11px] min-[380px]:text-xs font-semibold transition-colors relative min-h-10 flex-shrink-0 flex items-center gap-1.5 sm:gap-2 px-1 min-[380px]:px-2 sm:px-3.5 py-2 rounded-xl cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                isActive 
                ? 'bg-blue-50 text-blue-700 font-bold dark:bg-blue-950/60 dark:text-blue-300'
                : 'text-gray-500 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/80'
              }`}
            >
              <tab.icon className={`hidden sm:block sm:w-4 sm:h-4 ${isActive ? 'text-blue-600 dark:text-blue-300' : 'text-gray-400 dark:text-slate-400'}`} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Feed Content */}
      <div key="feed-content" className="space-y-3 w-full min-w-0">
        {props.activityError === 'initial' ? retryMessage : tabLoading ? (
          <div className="space-y-4 w-full min-w-0">
            {[1, 2, 3].map((n) => (
              <div 
                key={n}
                className="bg-white dark:bg-[#161b2e] border border-gray-100 dark:border-slate-800/80 rounded-2xl sm:rounded-3xl p-4 sm:p-5 flex flex-col sm:flex-row gap-4 sm:gap-5 w-full min-w-0 animate-pulse"
              >
                <div className="w-full sm:w-48 md:w-56 h-40 sm:h-36 rounded-xl sm:rounded-2xl bg-slate-200 dark:bg-slate-800/70 shrink-0" />
                <div className="flex-1 min-w-0 flex flex-col justify-between py-1 space-y-3">
                  <div className="space-y-2.5">
                    <div className="flex justify-between items-center">
                      <div className="h-4 w-20 bg-slate-200 dark:bg-slate-800 rounded-lg" />
                      <div className="h-4 w-24 bg-slate-200 dark:bg-slate-800 rounded-lg" />
                    </div>
                    <div className="h-5 w-4/5 bg-slate-200 dark:bg-slate-800 rounded-lg" />
                    <div className="h-3.5 w-full bg-slate-200 dark:bg-slate-800 rounded-md" />
                    <div className="h-3.5 w-3/4 bg-slate-200 dark:bg-slate-800 rounded-md" />
                  </div>
                  <div className="flex justify-between items-center pt-3 border-t border-gray-100 dark:border-slate-800/60">
                    <div className="flex gap-2">
                      <div className="h-8 w-14 bg-slate-200 dark:bg-slate-800 rounded-xl" />
                      <div className="h-8 w-14 bg-slate-200 dark:bg-slate-800 rounded-xl" />
                      <div className="h-8 w-10 bg-slate-200 dark:bg-slate-800 rounded-xl" />
                    </div>
                    <div className="h-8 w-16 bg-slate-200 dark:bg-slate-800 rounded-xl" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : activeTab === 'mentions' ? (
          mentionsList.length === 0 ? (
            <div className="py-20 text-center bg-gray-50/50 dark:bg-[#161b2e] rounded-2xl sm:rounded-3xl border-2 border-dashed border-gray-100 dark:border-slate-800">
              <AtSign className="w-8 h-8 mx-auto mb-2 text-blue-500 opacity-60" />
              <p className="text-gray-500 dark:text-slate-400 font-black uppercase tracking-widest text-xs">
                No mentions found for @{account?.name} yet.
              </p>
            </div>
          ) : (
            mentionsList.map((note: any, index: number) => {
              const actorMatch = (note.msg || '').match(/@([a-z0-9.-]+)/i);
              const actor = actorMatch ? actorMatch[1] : '';
              const cleanMsg = (note.msg || '').replace(/<[^>]*>/g, '').trim();
              
              const urlMatch = (note.url || '').match(/@([a-z0-9.-]+)\/([a-z0-9-]+)/i);
              const postAuthor = urlMatch ? urlMatch[1] : actor;
              const postPermlink = urlMatch ? urlMatch[2] : '';

              return (
                <div 
                  key={note.id || `${note.date}-${index}`}
                  className="bg-white dark:bg-[#161b2e] border border-gray-100 dark:border-slate-800/80 rounded-2xl sm:rounded-3xl p-4 sm:p-5 hover:shadow-xl hover:shadow-blue-500/5 hover:border-blue-400/30 transition-all duration-300 w-full min-w-0 flex flex-col gap-3 relative overflow-hidden"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      {actor ? (
                        <button
                          type="button"
                          onClick={() => openAuthorProfile(actor)}
                          className="flex items-center gap-2 group/actor cursor-pointer"
                        >
                          <img 
                            src={getHiveAvatarUrl(actor, 'small')} 
                            alt={actor}
                            className="w-6 h-6 rounded-full object-cover border border-gray-200 dark:border-slate-700 group-hover/actor:border-blue-500 transition-colors"
                          />
                          <span className="text-xs font-bold text-gray-800 dark:text-slate-200 group-hover/actor:text-blue-500 transition-colors">
                            @{actor}
                          </span>
                        </button>
                      ) : (
                        <div className="flex items-center gap-1.5 text-xs font-bold text-blue-600 dark:text-blue-400">
                          <AtSign className="w-4 h-4" />
                          <span>Mention</span>
                        </div>
                      )}
                      <span className="text-[10px] font-bold bg-blue-500/10 text-blue-600 dark:text-blue-400 px-2 py-0.5 rounded-md flex items-center gap-1">
                        <AtSign className="w-3 h-3" />
                        <span>Mention</span>
                      </span>
                    </div>
                    <span className="text-[11px] font-medium text-gray-400 dark:text-slate-400">
                      {note.date ? new Date(note.date).toLocaleDateString() : ''}
                    </span>
                  </div>

                  <p className="text-sm text-gray-700 dark:text-slate-200 font-medium leading-relaxed">
                    {cleanMsg}
                  </p>

                  {postAuthor && postPermlink && (
                    <div className="pt-2 border-t border-gray-100 dark:border-slate-800/60 flex items-center justify-between">
                      <span className="text-xs text-gray-400 dark:text-slate-400 truncate max-w-[280px]">
                        {postPermlink}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectPost({
                            author: postAuthor,
                            permlink: postPermlink,
                            title: postPermlink,
                            body: '',
                            category: '',
                            created: note.date || new Date().toISOString(),
                            depth: 0,
                            children: 0,
                            net_rshares: 0,
                            is_paidout: false,
                            payout: 0,
                            pending_payout_value: '0.000 HBD',
                            author_reputation: 25,
                            post_id: 0,
                            json_metadata: ''
                          });
                        }}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 cursor-pointer px-3 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-colors"
                      >
                        <span>View Post</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )
        ) : displayPosts.length === 0 ? (
          <div className="py-24 text-center bg-gray-50/50 dark:bg-[#161b2e] rounded-2xl sm:rounded-3xl border-2 border-dashed border-gray-100 dark:border-slate-800">
            <p className="text-gray-500 dark:text-slate-400 font-black uppercase tracking-widest text-xs">
              Nothing found here yet.
            </p>
          </div>
        ) : (
          displayPosts.map((post, index) => (
            <PostNsfwGate key={`${post.author}/${post.permlink}`} post={post}>{() => {
            const key = profilePostKey(post);
            const thumbnail = getPostThumbnail(post, 600);
            const snippet = getPostSnippet(post.body || '', 240);
            const isCommentOrReply = activeTab === 'comments' || activeTab === 'replies';
            const isScamAlertComment = isCommentOrReply && hasSuspiciousCommentLanguage(post.body || '')
              && hasScamCommentSignals(post.body || '', markdownToSafeHtml(post.body || ''));
            
            // Check if this post is a reblog
            const isReblog = Boolean(
              (post.reblogged_by && post.reblogged_by.length > 0) ||
              (account?.name && post.author.toLowerCase() !== account.name.toLowerCase() && (activeTab === 'blog' || activeTab === 'posts'))
            );
            
            return (
              <div 
                key={post.post_id || `${post.author}/${post.permlink}-${index}`} 
                className="group/card relative w-full min-w-0 bg-white dark:bg-[#161b2e] border border-gray-100/90 dark:border-slate-800/80 hover:border-blue-300/50 dark:hover:border-blue-500/40 rounded-2xl p-4 sm:p-5 transition-colors duration-200 hover:shadow-sm overflow-hidden"
              >
                {/* Subtle top hairline highlight on hover */}
                <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-blue-500/50 to-transparent opacity-0 group-hover/card:opacity-100 transition-opacity duration-500 pointer-events-none" />

                <div className="flex flex-col sm:flex-row gap-3.5 sm:gap-5 w-full min-w-0 items-start">
                  {!isCommentOrReply && thumbnail && (
                    <button type="button" onClick={() => onSelectPost(post)} aria-label={`Read ${post.title || 'post'}`} className="order-1 relative aspect-video w-full shrink-0 overflow-hidden rounded-xl bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:bg-slate-900 sm:order-2 sm:aspect-[4/3] sm:w-36 lg:w-44">
                      <img src={thumbnail} alt={post.title || 'Post thumbnail'} loading="lazy" className="h-full w-full object-cover transition-transform duration-300 motion-safe:group-hover/card:scale-105" />
                    </button>
                  )}

                  <div className="order-2 flex-1 min-w-0 w-full flex flex-col justify-between self-stretch sm:order-1">
                    <div className="min-w-0 w-full flex flex-col justify-start">
                      {/* Parent Post Context for Comments/Replies */}
                      {isCommentOrReply && post.parent_author && (
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60 px-2.5 py-1 rounded-lg w-fit mb-2 font-bold shrink-0 border border-blue-100 dark:border-blue-900/40">
                          <span>In response to</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openAuthorProfile(post.parent_author || '');
                            }}
                            className="font-black hover:underline cursor-pointer flex items-center gap-1"
                          >
                            <img 
                              src={getHiveAvatarUrl(post.parent_author, 'small')} 
                              alt={post.parent_author} 
                              className="w-3.5 h-3.5 rounded-full inline-block object-cover border border-blue-200 dark:border-blue-800" 
                            />
                            <span>@{post.parent_author}</span>
                          </button>
                        </div>
                      )}

                      {/* Reblog Distinction Indicator */}
                      {isReblog && (
                        <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold text-purple-600 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/60 px-2.5 py-1 rounded-lg w-fit mb-2 shrink-0 border border-purple-200 dark:border-purple-800/60">
                          <Repeat className="w-3.5 h-3.5 stroke-[2.5]" />
                          <span>Reblogged</span>
                          <span className="text-gray-300 dark:text-slate-600">•</span>
                          <span>Original by</span>
                          <button 
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openAuthorProfile(post.author);
                            }}
                            className="font-black text-purple-700 dark:text-purple-300 hover:underline cursor-pointer flex items-center gap-1 ml-0.5"
                          >
                            <img 
                              src={getHiveAvatarUrl(post.author, 'small')} 
                              alt={post.author} 
                              className="w-3.5 h-3.5 rounded-full inline-block object-cover border border-purple-300 dark:border-purple-700" 
                            />
                            <span>@{post.author}</span><BlacklistFlair username={post.author} />
                          </button>
                        </div>
                      )}

                      {/* Metadata Header Row */}
                      <div className="flex items-center justify-between mb-1.5 shrink-0 min-w-0 gap-2 flex-wrap">
                        <div className="flex items-center gap-2 min-w-0">
                           <span className="min-w-0 truncate text-[10px] font-black bg-blue-500/10 text-blue-600 dark:text-blue-400 px-2.5 py-0.5 rounded-md uppercase border border-blue-500/15">
                              {post.category || 'hive'}
                           </span>
                           <span className="text-[11px] font-medium text-gray-400 dark:text-slate-400 shrink-0">
                             {new Date(post.created).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                           </span>
                        </div>
                        
                        {/* Author Button */}
                        <button 
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openAuthorProfile(post.author);
                          }}
                          className="flex items-center gap-1.5 text-xs font-bold text-gray-700 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 transition-colors shrink-0 cursor-pointer py-0.5 px-2 rounded-lg hover:bg-gray-100 dark:hover:bg-slate-800"
                          title={`View @${post.author}'s profile`}
                        >
                          <img 
                            src={getHiveAvatarUrl(post.author, 'small')} 
                            alt={post.author} 
                            className="w-4 h-4 rounded-full object-cover border border-gray-200 dark:border-slate-700" 
                          />
                          <span className="truncate">@{post.author}</span><BlacklistFlair username={post.author} />
                        </button>
                      </div>

                      <button type="button" onClick={() => onSelectPost(post)} className="block w-full min-w-0 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500" aria-label={post.title && !post.title.startsWith('RE:') ? `Read ${post.title}` : `Read comment by @${post.author}`}>
                        {post.title && !post.title.startsWith('RE:') && (
                          <h3 className="my-1 line-clamp-2 wrap-anywhere text-base font-bold leading-snug text-slate-900 transition-colors group-hover/card:text-blue-700 dark:text-white dark:group-hover/card:text-blue-300 sm:text-lg">{post.title}</h3>
                        )}
                        <p className={`mb-3 mt-1.5 min-w-0 wrap-anywhere text-sm font-normal leading-relaxed ${isScamAlertComment ? 'text-rose-700 dark:text-rose-300' : 'text-slate-600 dark:text-slate-300'} ${isCommentOrReply ? 'line-clamp-4' : 'line-clamp-2'}`}>{snippet || post.body}</p>
                      </button>
                      {isScamAlertComment && <ScamAlertNotice />}
                    </div>

                    {/* Interactions Row - Anchored to bottom */}
                    <div className="mt-auto pt-2.5 sm:pt-3 border-t border-gray-100/90 dark:border-slate-800/70 flex items-center justify-between gap-2 flex-wrap shrink-0 w-full">
                       <div className="flex items-center gap-2 sm:gap-2.5">
                          <button 
                            onClick={(e) => { e.stopPropagation(); onVote?.(post, 10000); }}
                            className="flex min-h-10 min-w-10 items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-gray-50 dark:bg-slate-900/80 text-gray-600 dark:text-slate-300 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors font-bold text-xs shrink-0 cursor-pointer"
                            title="Upvote post"
                          >
                             <Heart className="w-3.5 h-3.5 sm:w-4 sm:h-4" />

                          </button>
                          <button 
                            onClick={() => onSelectPost(post)}
                            className="flex min-h-10 min-w-10 items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-gray-50 dark:bg-slate-900/80 text-gray-600 dark:text-slate-300 hover:text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors font-bold text-xs shrink-0 cursor-pointer"
                            aria-label={`View ${post.children} comments`}
                            title="Comments"
                          >
                             <MessageCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                             <span>{post.children}</span>
                          </button>
                          <button 
                            onClick={(e) => { e.stopPropagation(); onReblog?.(post); }}
                            className={`flex min-h-10 min-w-10 items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-gray-50 dark:bg-slate-900/80 text-gray-600 dark:text-slate-300 hover:text-purple-500 hover:bg-purple-50 dark:hover:bg-purple-950/40 transition-colors font-bold text-xs shrink-0 cursor-pointer ${isReblog ? 'text-purple-500 bg-purple-50/50 dark:bg-purple-950/30' : ''}`}
                            title={isReblog ? 'Reblogged' : 'Reblog to your followers'}
                          >
                             <Repeat className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                          </button>
                       </div>

                    </div>

                    {/* Direct Quick Reply ONLY for Replies Tab */}
                    {showQuickReply && (
                      <div className="mt-3 pt-2.5 border-t border-gray-100 dark:border-slate-800/80 w-full" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            aria-label={`Reply to @${post.author}`}
                            disabled={submittingReply[key]}
                            placeholder={`Reply to @${post.author}...`}
                            value={replyTexts[key] || ''}
                            onChange={(e) => setReplyTexts(prev => ({ ...prev, [key]: e.target.value }))}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                                e.preventDefault();
                                handleSendReply(post);
                              }
                            }}
                            className="min-h-10 min-w-0 flex-1 bg-gray-50 dark:bg-slate-900/80 border border-gray-200 dark:border-slate-800 rounded-xl px-3 py-1.5 text-xs text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:border-blue-500 transition-colors"
                          />
                          <button
                            type="button"
                            onClick={() => handleSendReply(post)}
                            disabled={submittingReply[key] || !replyTexts[key]?.trim()}
                            className="min-h-10 px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white font-bold text-xs flex items-center gap-1.5 transition-all shadow-sm active:scale-95 shrink-0 cursor-pointer"
                          >
                            {submittingReply[key] ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Send className="w-3.5 h-3.5" />
                            )}
                            <span>Reply</span>
                          </button>
                        </div>
                        {replyFeedback[key] && (
                          <p role="status" className="text-[10px] font-bold text-emerald-500 mt-1 animate-in fade-in">
                            {replyFeedback[key]}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
            }}</PostNsfwGate>
          ))
        )}

        {/* Automatic Infinite Scroll Sentinel with hasMore protection */}
        {hasMore !== false && displayPosts.length > 0 && (
          <div ref={sentinelRef} className="py-8 flex justify-center items-center">
            {loadingMore ? (
              <div className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-gray-500 dark:text-slate-300">
                <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
                <span>Loading more posts...</span>
              </div>
            ) : (
              <div className="h-4" />
            )}
          </div>
        )}

        {props.activityError === 'next' ? retryMessage : hasMore === false && displayPosts.length > 0 && (
          <div className="py-8 text-center text-xs font-bold text-gray-400 dark:text-slate-500 uppercase tracking-widest">
            • All {activeTab} loaded •
          </div>
        )}
      </div>
    </div>
  );
};

const DefaultLayout: React.FC<ThemeProps> = (props) => (
  <div className="mx-auto w-full max-w-[1392px] space-y-4 py-4 sm:space-y-5 sm:py-5">
    <ThemeHeader {...props} />
    <div className="grid min-w-0 grid-cols-1 items-start gap-4 lg:grid-cols-[260px_minmax(0,1fr)] lg:gap-5">
      <ThemeSidebar {...props} />
      <main className="min-w-0" aria-label="Profile activity">
        <ThemeFeed {...props} />
      </main>
    </div>
  </div>
);

export const defaultTheme: ProfileTheme = {
  id: 'clean-slate',
  name: 'Clean Slate (Default)',
  badge: '✨ Original',
  description: 'A modern, professional dashboard with clean lines and high density',
  previewColor: '#2563eb',
  light: {
    ...DEFAULT_PROFILE_STYLE,
    backgroundColor: '#f8fafc',
    cardBackgroundColor: '#ffffff',
    textColor: '#0f172a',
    textSecondaryColor: '#64748b',
    accentColor: '#3b82f6'
  },
  dark: {
    ...DEFAULT_PROFILE_STYLE,
    backgroundColor: '#101214',
    cardBackgroundColor: '#070809',
    headerBackgroundColor: '#070809',
    textColor: '#f8fafc',
    textSecondaryColor: '#94a3b8',
    accentColor: '#3b82f6'
  },
  Layout: DefaultLayout
};
