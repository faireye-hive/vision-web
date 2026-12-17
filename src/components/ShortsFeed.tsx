import './ShortsFeed.css';
import { useAuth } from '../context/AuthContext';
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Sparkles,
  RefreshCw,
  Search,
  MessageCircle,
  Clock,
  ArrowDown,
  Layers,
  CheckCircle2,
  ExternalLink,
  ChevronRight,
  Send,
  Image,
  Hash,
  AlertCircle,
  X,
  EyeOff,
  Check,
  Compass,
  Users,
  Reply,
  SlidersHorizontal,
  Plus,
  Flame,
  Zap
} from 'lucide-react';
import { HivePost, getHiveAvatarUrl } from '../services/hiveApi';
import { AVATAR_PLACEHOLDER, handleImageFallback } from '../utils/imageFallback';
import { CurrentUser, KeychainService } from '../services/keychain';
import { ShortCard } from './ShortCard';
import { useNavigation } from '../context/NavigationContext';
import { useI18n } from '../i18n/I18nContext';
import {
  getPeakSnapsContainers,
  getContainerSnaps,
  loadFollowingSnaps,
  loadRepliesToAccount,
  getCleanSnapTextLength
} from '../services/shortsApi';
import {
  getCachedShortsFeed,
  setCachedShortsFeed
} from '../services/shortsCache';
import { ShortsSource } from '../hooks/useShortsWordFilter';
import { initialShortsPagination, mergeSnaps, scanShortsContainers, type ShortsPageStatus } from '../services/shortsPagination';
import { ShortsFilterDrawer } from './ShortsFilterDrawer';
import { MobileShortsTagsModal } from './MobileShortsTagsModal';
import { getFavoriteTags, saveFavoriteTags } from '../utils/shortsNoiseFilter';
import { ShieldAlert, Loader2, Camera } from 'lucide-react';

const FEED_SOURCES = [
  { value: 'all', id: 'shorts-nav-all-btn', label: 'shorts.discover', Icon: Compass },
  { value: 'following', id: 'shorts-nav-feed-btn', label: 'shorts.following', Icon: Users },
  { value: 'hot', id: 'shorts-nav-hot-btn', label: 'shorts.hot', Icon: Flame },
  { value: 'replies', id: 'shorts-nav-replies-btn', label: 'shorts.replies', Icon: Reply },
] as const;

const feedControl = 'shorts-feed-control inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl font-semibold transition-colors disabled:opacity-50';

interface ShortsFeedProps {
  currentUser: CurrentUser | null;
  onSelectAuthor: (author: string) => void;
  onRequireLogin?: () => void;
  id?: string;
  selectedTag?: string;
  onSelectTag?: (tag: string) => void;
  blockedWords?: string[];
  blockedAuthors?: string[];
  onAddWord?: (word: string) => void;
  onRemoveWord?: (word: string) => void;
  onClearWords?: () => void;
  onAddAuthor?: (author: string) => void;
  onRemoveAuthor?: (author: string) => void;
  onClearAuthors?: () => void;
  filterEnabled?: boolean;
  onHashtagsExtracted?: (hashtags: { tag: string; count: number }[]) => void;
  onHiddenCountChange?: (count: number) => void;
  onToggleFilter?: () => void;
  onDiscussionMapLoaded?: (map: Record<string, HivePost>) => void;
  onBeforeOpenDetail?: () => void;
  source?: ShortsSource;
  onSourceChange?: (source: ShortsSource) => void;
  isDetailOpen?: boolean;
}

function postCreatedTimestamp(created?: string): number {
  if (!created) return 0;
  const normalized = created.endsWith('Z') ? created : `${created}Z`;
  const timestamp = new Date(normalized).getTime();
  return Number.isNaN(timestamp) ? 0 : timestamp;
}

export const ShortsFeed: React.FC<ShortsFeedProps> = ({
  currentUser,
  onSelectAuthor,
  onRequireLogin,
  id = 'shorts-feed-container',
  selectedTag = '',
  onSelectTag,
  blockedWords = [],
  blockedAuthors = [],
  onAddWord,
  onRemoveWord,
  onClearWords,
  onAddAuthor,
  onRemoveAuthor,
  onClearAuthors,
  filterEnabled = true,
  onHashtagsExtracted,
  onHiddenCountChange,
  onToggleFilter,
  onDiscussionMapLoaded,
  onBeforeOpenDetail,
  source = 'all',
  onSourceChange,
  isDetailOpen = false
}) => {
  const { t } = useI18n();
  const [pagination, setPagination] = useState(initialShortsPagination);
  const containers = pagination.containers;

  // Accumulated snaps & discussion tree across loaded containers
  const [snaps, setSnaps] = useState<HivePost[]>([]);
  const [discussionMap, setDiscussionMap] = useState<Record<string, HivePost>>({});

  // Loading states
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Filter query (search by text or author)
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showSearch, setShowSearch] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  const filterButtonRef = useRef<HTMLButtonElement>(null);
  const tagsButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (showSearch) searchInputRef.current?.focus({ preventScroll: true });
  }, [showSearch]);


  // Detail Modal state for opened short
  const navigate = useNavigate();
  const location = useLocation();
  const { selectedPost } = useNavigation();

  // Hide floating compose button and modal whenever a short is opened
  const isViewingDetail = Boolean(
    isDetailOpen ||
    selectedPost ||
    location.pathname.startsWith('/shorts/@')
  );

  // Reveal snaps in pages and keep earlier cards mounted. A sliding window
  // with guessed row heights left a blank gap and stopped the next page.
  const SNAP_PAGE_SIZE = 12;
  const [visibleCount, setVisibleCount] = useState(SNAP_PAGE_SIZE);
  const [containerPage, setContainerPage] = useState<ShortsPageStatus>('ready');
  const feedGeneration = useRef(0);
  const loadingMoreRef = useRef(false);
  const autoPageUsed = useRef(false);
  const [sourceSnaps, setSourceSnaps] = useState<HivePost[] | null>(null);
  const sourceSnapsRef = useRef<HivePost[] | null>(null);
  const sourceRequest = useRef<symbol | null>(null);
  const [sourceLoading, setSourceLoading] = useState(false);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [sourceHasMore, setSourceHasMore] = useState(false);
  const [sourceNeedsManualPage, setSourceNeedsManualPage] = useState(false);
  const sourceCursorRef = useRef<{ author: string; permlink: string } | null>(null);
  const followingLimitRef = useRef(45);

  // Reset the visible page when the active filter changes.
  useEffect(() => {
    setVisibleCount(SNAP_PAGE_SIZE);
  }, [selectedTag, searchQuery, source]);

  const loadSourceFeed = useCallback(async (forceRefresh = false, append = false) => {
    // Both the sentinel and a button can fire before React commits loading.
    if (sourceRequest.current !== null) return;
    if (!append) {
      sourceCursorRef.current = null;
      followingLimitRef.current = 45;
      setSourceHasMore(false);
      setSourceNeedsManualPage(false);
      if (!forceRefresh) {
        sourceSnapsRef.current = null;
        setSourceSnaps(null);
      }
    }
    setSourceError(null);
    if (source === 'all' || source === 'hot' || !currentUser?.username) {
      setSourceLoading(false);
      return;
    }

    const request = Symbol();
    sourceRequest.current = request;
    setSourceLoading(true);
    try {
      const page = source === 'following'
        ? await loadFollowingSnaps(currentUser.username, forceRefresh, followingLimitRef.current)
        : await loadRepliesToAccount(currentUser.username, 20, forceRefresh, sourceCursorRef.current);

      // Ignore stale results, errors and finally blocks after tab/account changes.
      if (sourceRequest.current !== request) return;
      if ('nextLimit' in page) followingLimitRef.current = page.nextLimit;
      else sourceCursorRef.current = page.nextCursor;

      const existing = append ? sourceSnapsRef.current || [] : [];
      const merged = mergeSnaps(existing, page.posts);
      merged.sort((a, b) => postCreatedTimestamp(b.created) - postCreatedTimestamp(a.created));
      sourceSnapsRef.current = merged;
      setSourceSnaps(merged);
      setSourceHasMore(page.hasMore);
      setSourceNeedsManualPage(page.hasMore && merged.length === existing.length);
    } catch (err) {
      if (sourceRequest.current !== request) return;
      console.error('Failed to load source feed:', err);
      // A still-visible sentinel would immediately retry the same failing page.
      setSourceNeedsManualPage(append);
      setSourceError('Could not load this list from Hive. Check your connection.');
    } finally {
      if (sourceRequest.current === request) {
        sourceRequest.current = null;
        setSourceLoading(false);
      }
    }
  }, [source, currentUser?.username]);

  useEffect(() => {
    void loadSourceFeed();
    return () => { sourceRequest.current = null; };
  }, [loadSourceFeed]);

  useEffect(() => {
    const openFilters = () => setIsFilterDrawerOpen(true);
    const openComposer = () => setShowComposerModal(true);
    window.addEventListener('nebulosa:open-shorts-filters', openFilters);
    window.addEventListener('nebulosa:open-shorts-composer', openComposer);
    return () => {
      window.removeEventListener('nebulosa:open-shorts-filters', openFilters);
      window.removeEventListener('nebulosa:open-shorts-composer', openComposer);
    };
  }, []);

  // Composer states
  const [composerText, setComposerText] = useState<string>('');
  const cleanCharCount = useMemo(() => getCleanSnapTextLength(composerText), [composerText]);
  const [isPosting, setIsPosting] = useState<boolean>(false);
  const [postSuccessMessage, setPostSuccessMessage] = useState<string | null>(null);
  const [postErrorMessage, setPostErrorMessage] = useState<string | null>(null);
  const [showImageInput, setShowImageInput] = useState<boolean>(false);
  const [imageUrlInput, setImageUrlInput] = useState<string>('');
  const [showTagHelper, setShowTagHelper] = useState<boolean>(false);
  // Mobile scroll-aware navbar visibility
  const [isNavbarVisible, setIsNavbarVisible] = useState<boolean>(true);
  const lastScrollYRef = useRef<number>(0);
  const [showComposerModal, setShowComposerModal] = useState<boolean>(false);
  const composerDialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = composerDialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    if (window.matchMedia('(pointer: fine)').matches) {
      dialog.querySelector('textarea')?.focus({ preventScroll: true });
    }
    return () => { if (dialog.open) dialog.close(); };
  }, [showComposerModal, isViewingDetail]);

  const closeComposer = () => {
    composerDialogRef.current?.close();
    setShowComposerModal(false);
  };

  const [isFilterDrawerOpen, setIsFilterDrawerOpen] = useState<boolean>(false);
  const [isTagsModalOpen, setIsTagsModalOpen] = useState<boolean>(false);
  const [localHashtags, setLocalHashtags] = useState<{ tag: string; count: number }[]>([]);
  const [favoriteTags, setFavoriteTags] = useState<string[]>(() => getFavoriteTags());

  const handleToggleFavoriteTag = useCallback((tagToToggle: string) => {
    const clean = tagToToggle.toLowerCase().replace(/^#/, '');
    setFavoriteTags((prev) => {
      const exists = prev.includes(clean);
      const next = exists ? prev.filter((t) => t !== clean) : [...prev, clean];
      saveFavoriteTags(next);
      return next;
    });
  }, []);

  // Mobile swipe gesture to open filter drawer from the right edge
  const touchStartPosRef = useRef<{ x: number; y: number } | null>(null);

  const handleFeedTouchStart = (e: React.TouchEvent) => {
    touchStartPosRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY
    };
  };

  const handleFeedTouchEnd = (e: React.TouchEvent) => {
    if (!touchStartPosRef.current) return;
    const deltaX = e.changedTouches[0].clientX - touchStartPosRef.current.x;
    const deltaY = e.changedTouches[0].clientY - touchStartPosRef.current.y;
    // If swiped to the left by more than 50px starting near right edge
    if (
      (touchStartPosRef.current.x > window.innerWidth - 80 || deltaX < -70) &&
      deltaX < -45 &&
      Math.abs(deltaX) > Math.abs(deltaY) * 1.2
    ) {
      setIsFilterDrawerOpen(true);
    }
    touchStartPosRef.current = null;
  };

  useEffect(() => {
    const handleScroll = () => {
      const currentY = window.scrollY || document.documentElement.scrollTop || 0;
      const diff = currentY - lastScrollYRef.current;

      // Always show near the top
      if (currentY <= 30) {
        setIsNavbarVisible(true);
        lastScrollYRef.current = currentY;
        return;
      }

      // Hide when scrolling down
      if (diff > 6) {
        setIsNavbarVisible(false);
        lastScrollYRef.current = currentY;
      }
      // Show when scrolling up
      else if (diff < -6) {
        setIsNavbarVisible(true);
        lastScrollYRef.current = currentY;
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Intersection observer target for infinite scroll to next container
  const bottomObserverRef = useRef<HTMLDivElement>(null);

  // All tags share the same containers/cursor. A refresh restarts the
  // bounded bootstrap and can discover the first Snap in an older container.
  const scanContainers = useCallback((
    progress: typeof pagination, existing: HivePost[], generation: number, forceRefresh: boolean
  ) => scanShortsContainers(progress, existing, {
    page: (cursor) => getPeakSnapsContainers(10, cursor, forceRefresh),
    replies: (container) => getContainerSnaps(
      container.permlink, forceRefresh, '', container.children
    ),
    isCurrent: () => generation === feedGeneration.current
  }), []);

  const loadInitialFeed = useCallback(async (forceRefresh = false) => {
    const generation = ++feedGeneration.current;
    loadingMoreRef.current = false;
    autoPageUsed.current = false;
    setLoadingMore(false);
    setError(null);
    if (!forceRefresh) {
      const cached = getCachedShortsFeed();
      if (cached) {
        setPagination(cached.progress);
        setContainerPage(cached.status);
        setSnaps(cached.snaps);
        setDiscussionMap(cached.discussionMap);
        onDiscussionMapLoaded?.(cached.discussionMap);
        setLoading(false);
        return;
      }
    }

    setLoading(true);
    try {
      const result = await scanContainers(initialShortsPagination(), [], generation, forceRefresh);
      if (generation !== feedGeneration.current) return;
      const map = Object.fromEntries(result.posts.map((post) => [`${post.author}/${post.permlink}`, post]));
      setPagination(result.progress);
      setContainerPage(result.status);
      setSnaps(result.posts);
      setDiscussionMap(map);
      onDiscussionMapLoaded?.(map);
      if (result.status === 'retry') {
        console.error('Failed to load shorts feed:', result.error);
        if (!result.progress.readCursors.length) {
          setError('Unable to fetch snaps from @peak.snaps. Please check your connection and retry.');
        }
      }
      setCachedShortsFeed(result.posts, result.progress, result.status, map, true);
    } finally {
      if (generation === feedGeneration.current) setLoading(false);
    }
  }, [scanContainers, onDiscussionMapLoaded]);

  useEffect(() => {
    void loadInitialFeed();
    return () => { feedGeneration.current++; };
  }, [loadInitialFeed]);

  useEffect(() => {
    const handleResnapEvent = (e: any) => {
      const { text } = e.detail;
      setComposerText((prev) => (prev ? `${prev}\n${text}` : text));
      setShowComposerModal(true);
      const el = document.getElementById('shorts-composer-textarea');
      if (el) {
        el.focus();
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    };
    window.addEventListener('nebulosa:resnap' as any, handleResnapEvent);
    return () => window.removeEventListener('nebulosa:resnap' as any, handleResnapEvent);
  }, []);

  const loadNextContainer = useCallback(async () => {
    if (loadingMoreRef.current || loading || containerPage === 'end') return;
    const generation = feedGeneration.current;
    autoPageUsed.current = true;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const result = await scanContainers(pagination, snaps, generation, containerPage === 'retry');
      if (generation !== feedGeneration.current) return;
      setPagination(result.progress);
      setContainerPage(result.status);
      if (result.status === 'retry') console.error('Failed to load older snaps:', result.error);
      const updatedSnaps = [...snaps, ...result.posts];
      const newMap = { ...discussionMap, ...Object.fromEntries(result.posts.map((post) => [`${post.author}/${post.permlink}`, post])) };
      if (result.posts.length) {
        // Do not overwrite optimistic posts created while this page was loading.
        setSnaps((prev) => prev === snaps ? updatedSnaps : mergeSnaps(prev, result.posts));
        setDiscussionMap(newMap);
        onDiscussionMapLoaded?.(newMap);
      }
      setCachedShortsFeed(updatedSnaps, result.progress, result.status, newMap);
    } finally {
      if (generation === feedGeneration.current) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  }, [pagination, loading, snaps, discussionMap, containerPage, scanContainers, onDiscussionMapLoaded]);

  // Extract hashtags from all snaps and report to parent (for LeftSidebar and Filter Drawer)
  const lastTagsRef = useRef<string>('');
  useEffect(() => {
    const map: Record<string, number> = {};
    const hashRegex = /(?:^|\s)#([a-zA-Z0-9_\u0080-\uFFFF]+)/g;

    for (const snap of snaps) {
      if (!snap.body) continue;
      const seen = new Set<string>();
      let m;
      while ((m = hashRegex.exec(snap.body)) !== null) {
        const tag = m[1].toLowerCase();
        if (tag.length >= 2 && !/^\d+$/.test(tag)) {
          seen.add(tag);
        }
      }

      if (snap.json_metadata) {
        try {
          const meta =
            typeof snap.json_metadata === 'string'
              ? JSON.parse(snap.json_metadata)
              : snap.json_metadata;
          if (Array.isArray(meta?.tags)) {
            meta.tags.forEach((t: any) => {
              if (typeof t === 'string') {
                const clean = t.toLowerCase().replace(/^#/, '');
                if (clean.length >= 2 && !/^\d+$/.test(clean)) {
                  seen.add(clean);
                }
              }
            });
          }
        } catch {}
      }

      seen.forEach((t) => {
        map[t] = (map[t] || 0) + 1;
      });
    }

    const tagList = Object.entries(map)
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count);

    setLocalHashtags(tagList);

    const serialized = JSON.stringify(tagList.slice(0, 30));
    if (serialized !== lastTagsRef.current) {
      lastTagsRef.current = serialized;
      if (onHashtagsExtracted) {
        setTimeout(() => onHashtagsExtracted(tagList), 0);
      }
    }
  }, [snaps, onHashtagsExtracted]);

  const { isMuted: isChainMuted, mutedUsersLoading } = useAuth();

  // Check if snap contains any blocked word or is written by a muted author
  const isSnapBlocked = useCallback(
    (snap: HivePost): boolean => {
      if (mutedUsersLoading || isChainMuted(snap.author)) return true;
      if (!filterEnabled) return false;
      const authorLower = (snap.author || '').toLowerCase();

      // 1. Check blocked / muted authors
      if (blockedAuthors && blockedAuthors.length > 0) {
        if (blockedAuthors.some((a) => a.toLowerCase() === authorLower)) {
          return true;
        }
      }

      // 2. Check blocked / noise words
      if (!blockedWords || blockedWords.length === 0) return false;
      const bodyLower = (snap.body || '').toLowerCase();
      const categoryLower = (snap.category || '').toLowerCase();

      return blockedWords.some((word) => {
        const w = word.trim().toLowerCase();
        if (!w) return false;
        if (w.startsWith('#')) {
          return bodyLower.includes(w) || categoryLower === w.slice(1);
        }
        return bodyLower.includes(w) || authorLower === w;
      });
    },
    [filterEnabled, blockedWords, blockedAuthors, isChainMuted, mutedUsersLoading]
  );

  const directReplyCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    Object.values(discussionMap).forEach((post) => {
      if (!post?.parent_author || !post.parent_permlink) return;
      const key = `${post.parent_author.toLowerCase()}/${post.parent_permlink.toLowerCase()}`;
      counts[key] = (counts[key] || 0) + 1;
    });
    return counts;
  }, [discussionMap]);

  const getSnapReplyCount = useCallback((snap: HivePost) => {
    const key = `${snap.author.toLowerCase()}/${snap.permlink.toLowerCase()}`;
    return Math.max(
      Number(snap.children) || 0,
      Array.isArray(snap.replies) ? snap.replies.length : 0,
      directReplyCounts[key] || 0
    );
  }, [directReplyCounts]);

  // Filter snaps based on spam words, selected tag, and search query
  const { visibleSnaps, hiddenCount } = useMemo(() => {
    let hidden = 0;
    const list: HivePost[] = [];
    const sourceList = source === 'all' || source === 'hot' ? snaps : (sourceSnaps || []);

    for (const snap of sourceList) {
      // 1. Spam filter check
      if (isSnapBlocked(snap)) {
        hidden++;
        continue;
      }

      // 2. Selected hashtag check (from LeftSidebar or pill click)
      if (selectedTag) {
        const target = selectedTag.toLowerCase().replace(/^#/, '');
        const bodyLower = (snap.body || '').toLowerCase();
        const hasTagInBody = bodyLower.includes(`#${target}`);
        const hasTagInCat = (snap.category || '').toLowerCase() === target;

        let hasTagInMeta = false;
        if (snap.json_metadata) {
          try {
            const meta =
              typeof snap.json_metadata === 'string'
                ? JSON.parse(snap.json_metadata)
                : snap.json_metadata;
            if (Array.isArray(meta?.tags)) {
              hasTagInMeta = meta.tags.some(
                (t: any) =>
                  typeof t === 'string' && t.toLowerCase().replace(/^#/, '') === target
              );
            }
          } catch {}
        }

        if (!hasTagInBody && !hasTagInCat && !hasTagInMeta) {
          continue;
        }
      }

      // 3. Search query check
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const authorQuery = q.replace(/^@/, '');
        const matchesAuthor = Boolean(authorQuery && snap.author.toLowerCase().includes(authorQuery));
        const matchesBody = (snap.body || '').toLowerCase().includes(q);
        const matchesCat = (snap.category || '').toLowerCase().includes(q);
        if (!matchesAuthor && !matchesBody && !matchesCat) {
          continue;
        }
      }

      list.push(snap);
    }

    if (source === 'hot') {
      list.sort((a, b) => getSnapReplyCount(b) - getSnapReplyCount(a) || postCreatedTimestamp(b.created) - postCreatedTimestamp(a.created));
    }

    return { visibleSnaps: list, hiddenCount: hidden };
  }, [snaps, sourceSnaps, source, isSnapBlocked, selectedTag, searchQuery, getSnapReplyCount]);

  // Notify parent of hiddenCount for the Right Sidebar card badge
  const lastHiddenCountRef = useRef<number>(-1);
  useEffect(() => {
    if (lastHiddenCountRef.current !== hiddenCount) {
      lastHiddenCountRef.current = hiddenCount;
      if (onHiddenCountChange) {
        setTimeout(() => onHiddenCountChange(hiddenCount), 0);
      }
    }
  }, [hiddenCount, onHiddenCountChange]);

  const displayedSnaps = useMemo(
    () => visibleSnaps.slice(0, visibleCount),
    [visibleSnaps, visibleCount]
  );
  const hasMoreToDisplay = visibleCount < visibleSnaps.length;

  const isContainerFeed = source === 'all' || source === 'hot';
  // Filters may match nothing on every subsequent page. Don't scan days of
  // older containers automatically while a user is typing a local search.
  const manualSearch = Boolean(selectedTag || searchQuery.trim());
  const canAutoAppend = !manualSearch && (isContainerFeed
    ? containerPage === 'ready' && !error
    : sourceHasMore && !sourceNeedsManualPage && !sourceError);

  // Keep revealing cached cards on tall viewports, but never retry errors
  // or issue a stale request from a queued callback after disconnection.
  useEffect(() => {
    const target = bottomObserverRef.current;
    if (!target || isViewingDetail || !visibleSnaps.length || sourceLoading ||
        (isContainerFeed && (loading || loadingMore)) || (!hasMoreToDisplay && !canAutoAppend)) return;

    let active = true;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (!active || !entry) return;
        if (!entry.isIntersecting) {
          if (isContainerFeed) autoPageUsed.current = false;
          return;
        }
        // Re-observing a still-visible sentinel must not start another
        // network batch. Only leaving and re-entering rearms it.
        if (!hasMoreToDisplay && isContainerFeed && autoPageUsed.current) return;
        if (hasMoreToDisplay || !isContainerFeed) active = false;
        if (hasMoreToDisplay) setVisibleCount((prev) => prev + SNAP_PAGE_SIZE);
        else if (isContainerFeed) void loadNextContainer();
        else void loadSourceFeed(false, true);
      },
      { threshold: 0, rootMargin: '700px' }
    );
    observer.observe(target);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [loadNextContainer, loadSourceFeed, isViewingDetail, loading, loadingMore, sourceLoading, visibleSnaps.length, hasMoreToDisplay, visibleCount, isContainerFeed, canAutoAppend]);

  // Publish snap to Hive
  const handlePostSnap = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!composerText.trim() || isPosting) return;

    if (!currentUser) {
      if (onRequireLogin) onRequireLogin();
      return;
    }

    const cleanChars = getCleanSnapTextLength(composerText);
    if (cleanChars > 300) {
      setPostErrorMessage(`Snap text exceeds 300 characters (${cleanChars}/300, links and images excluded). Please shorten your message.`);
      return false;
    }

    if (containers.length === 0) {
      setPostErrorMessage('No active snaps container found on Hive. Please refresh and try again.');
      return;
    }

    const targetContainer = containers[0];
    setIsPosting(true);
    setPostErrorMessage(null);
    setPostSuccessMessage(null);

    try {
      const response = await KeychainService.postComment(
        currentUser.username,
        'peak.snaps',
        targetContainer.permlink,
        composerText.trim()
      );

      if (response.success && response.permlink) {
        const newSnapPermlink = response.permlink;
        const newOptimisticSnap: HivePost = {
          post_id: Date.now(),
          author: currentUser.username,
          permlink: newSnapPermlink,
          category: 'snaps',
          title: `RE: ${targetContainer.permlink}`,
          body: composerText.trim(),
          json_metadata: {
            app: 'nebulosa-web/0.0.4',
            format: 'markdown',
            tags: ['snaps']
          },
          created: new Date().toISOString(),
          depth: 1,
          children: 0,
          net_rshares: 0,
          is_paidout: false,
          payout: 0,
          pending_payout_value: '0.000 HBD',
          author_reputation: 25,
          active_votes: [],
          parent_author: 'peak.snaps',
          parent_permlink: targetContainer.permlink
        };

        // Prepend optimistic snap to top of list
        setSnaps((prev) => [newOptimisticSnap, ...prev]);
        setComposerText('');
        setShowImageInput(false);
        setImageUrlInput('');
        setShowTagHelper(false);
        setPostSuccessMessage('Snap published successfully to Hive!');
        setTimeout(() => setPostSuccessMessage(null), 5000);
        return true;
      } else {
        setPostErrorMessage(response.message || response.error || 'Could not verify the published snap. Refresh before trying again.');
        return false;
      }
    } catch (err: any) {
      console.error('Error posting snap:', err);
      setPostErrorMessage(err?.message || 'An error occurred while broadcasting snap.');
      return false;
    } finally {
      setIsPosting(false);
    }
  };

  // Image helper insertion
  const handleInsertImage = () => {
    if (!imageUrlInput.trim()) return;
    const markdownImg = `\n![image](${imageUrlInput.trim()})\n`;
    setComposerText((prev) => prev + markdownImg);
    setImageUrlInput('');
    setShowImageInput(false);
  };

  // Tag helper insertion
  const handleInsertTag = (tag: string) => {
    const formatted = tag.startsWith('#') ? tag : `#${tag}`;
    setComposerText((prev) => {
      const space = prev.endsWith(' ') || prev.length === 0 ? '' : ' ';
      return `${prev}${space}${formatted} `;
    });
  };

  const filterActive = filterEnabled && (blockedWords.length > 0 || blockedAuthors.length > 0 || hiddenCount > 0);
  const refreshLoading = isContainerFeed ? loading : sourceLoading;
  const refresh = () => {
    if (isContainerFeed) void loadInitialFeed(true);
    else void loadSourceFeed(true);
  };
  const selectSource = (next: ShortsSource) => {
    if ((next === 'following' || next === 'replies') && !currentUser) {
      onRequireLogin?.();
      return;
    }
    onSelectTag?.('');
    onSourceChange?.(next);
  };
  const closeSearch = () => {
    setShowSearch(false);
    setSearchQuery('');
    searchButtonRef.current?.focus();
  };

  return (
    <div
      id={id}
      onTouchStart={handleFeedTouchStart}
      onTouchEnd={handleFeedTouchEnd}
      className="shorts-page shorts-readable mx-auto w-full max-w-none min-w-0 space-y-3 px-2 sm:px-0"
    >
      {postSuccessMessage && (
        <div role="status" className="fixed right-5 top-20 z-[60] flex items-center gap-2 rounded-2xl border border-emerald-200 bg-white px-4 py-3 text-sm font-medium text-emerald-800 shadow-xl dark:border-emerald-900/70 dark:bg-slate-900 dark:text-emerald-300">
          <Check className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          {postSuccessMessage}
        </div>
      )}

      <div
        id="shorts-mobile-subnav"
        className={`shorts-feed-toolbar sticky top-0 z-30 min-w-0 rounded-2xl p-1.5 transition-[transform,opacity] duration-200 motion-reduce:transition-none md:top-[4.25rem] lg:static ${
          isNavbarVisible || showSearch ? '' : 'pointer-events-none -translate-y-full opacity-0 focus-within:pointer-events-auto focus-within:translate-y-0 focus-within:opacity-100 lg:pointer-events-auto lg:translate-y-0 lg:opacity-100'
        }`}
      >
        <header className="shorts-feed-heading flex min-w-0 items-center justify-between gap-1 rounded-xl px-0.5 sm:px-1.5">
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2.5">
            <span aria-hidden="true" className="shorts-feed-emblem hidden size-7 shrink-0 place-items-center rounded-lg min-[350px]:grid sm:size-9">
              <Zap className="size-3.5 sm:size-[18px]" />
            </span>
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold leading-tight tracking-tight text-slate-950 dark:text-slate-50 sm:text-lg">{t('nav.shorts')}</h1>
              <p className="shorts-feed-hint hidden text-[12px] leading-snug sm:block">{t('nav.shortsDesc')}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center justify-end gap-0.5">
            <button
              ref={searchButtonRef}
              id="shorts-search-toggle"
              type="button"
              onClick={() => showSearch ? closeSearch() : setShowSearch(true)}
              aria-label={t('nav.search')}
              aria-controls={showSearch ? 'shorts-search-box' : undefined}
              aria-expanded={showSearch}
              title={t('nav.search')}
              className={`${feedControl} px-1`}
            >
              <Search aria-hidden="true" className="size-4 shrink-0" />
              <span className="shorts-tool-label max-sm:sr-only">{t('nav.search')}</span>
            </button>
            <button
              ref={tagsButtonRef}
              id="shorts-mobile-floating-tags"
              type="button"
              onClick={() => setIsTagsModalOpen(true)}
              aria-label={t('shorts.browseTags')}
              aria-expanded={isTagsModalOpen}
              title={t('shorts.browseTags')}
              className={`${feedControl} px-1`}
            >
              <Hash aria-hidden="true" className="size-4 shrink-0" />
              <span className="shorts-tool-label max-sm:sr-only">{t('shorts.tags')}</span>
            </button>
            <button
              ref={filterButtonRef}
              id="shorts-nav-filter-btn"
              type="button"
              onClick={() => setIsFilterDrawerOpen(true)}
              aria-label={t('shorts.filters')}
              aria-haspopup="dialog"
              aria-expanded={isFilterDrawerOpen}
              title={t('shorts.filtersTitle')}
              className={`${feedControl} relative px-1`}
            >
              <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0" />
              <span className="shorts-tool-label max-sm:sr-only">{t('shorts.filters')}</span>
              {filterActive && <span aria-hidden="true" className="absolute end-1 top-1 size-1.5 rounded-full bg-violet-500 dark:bg-violet-300" />}
            </button>
            <button
              type="button"
              onClick={refresh}
              disabled={refreshLoading}
              aria-label={t('shorts.refresh')}
              title={t('shorts.refresh')}
              className={`${feedControl} px-1`}
            >
              <RefreshCw aria-hidden="true" className={`size-4 shrink-0 ${refreshLoading ? 'motion-safe:animate-spin' : ''}`} />
              <span className="shorts-tool-label hidden lg:inline">{t('shorts.refresh')}</span>
            </button>
          </div>
        </header>
        <nav aria-label="Shorts Feed Categories" className="shorts-feed-sources grid w-full min-w-0 grid-cols-4 gap-1 rounded-xl p-0.5 lg:hidden">
          {FEED_SOURCES.map(({ value, id, label, Icon }) => (
            <button
              key={value}
              type="button"
              id={id}
              onClick={() => selectSource(value)}
              aria-pressed={source === value}
              className="shorts-feed-source flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-[10px] px-1 text-center font-semibold lg:flex-1"
            >
              <Icon aria-hidden="true" className="shorts-source-nav-icon size-3.5 shrink-0" />
              <span className="min-w-0 leading-tight [overflow-wrap:anywhere]">{t(label)}</span>
            </button>
          ))}
        </nav>
        {showSearch && (
          <div
            id="shorts-search-box"
            role="search"
            className="shorts-feed-search mx-0.5 mb-0.5 mt-1 flex min-w-0 items-center gap-2 rounded-xl ps-3"
            aria-label={t('nav.shorts')}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.stopPropagation();
                closeSearch();
              }
            }}
          >
            <Search aria-hidden="true" className="size-4 shrink-0 text-violet-600 dark:text-violet-300" />
            <input
              ref={searchInputRef}
              id="shorts-search-input"
              type="search"
              aria-label={`${t('nav.search')} · ${t('nav.shorts')}`}
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={t('nav.search')}
              autoComplete="off"
              className="h-11 w-full min-w-0 bg-transparent text-base text-slate-950 outline-none dark:text-slate-100"
            />
            <button
              type="button"
              onClick={closeSearch}
              aria-label={t('mobile.close')}
              className={feedControl}
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>
        )}
      </div>

      {(source === 'following' || source === 'replies' || selectedTag || (filterEnabled && hiddenCount > 0)) && (
        <div className="shorts-feed-context flex min-w-0 flex-wrap items-center gap-2 rounded-xl px-3 py-1.5 text-[12px]">
          {source === 'following' && <span>{t('shorts.fromFollowing')}</span>}
          {source === 'replies' && (
            <span className="flex flex-wrap items-center gap-1.5">
              {t('shorts.repliesToMine')}
              <span className="shorts-feed-pill rounded px-1.5 py-0.5">{t('shorts.pageSize')}</span>
            </span>
          )}
          {(source === 'following' || source === 'replies') && (
            <button type="button" onClick={() => selectSource('all')} className="shorts-feed-link min-h-10 rounded-lg px-1 font-semibold">
              {t('shorts.showAll')}
            </button>
          )}
          {selectedTag && (
            <div className="shorts-feed-pill inline-flex min-w-0 items-center rounded-xl ps-2">
              <button type="button" onClick={() => setIsTagsModalOpen(true)} title={t('shorts.change')}
                className="inline-flex min-h-10 min-w-0 items-center gap-1 rounded-lg font-semibold">
                <Hash aria-hidden="true" className="size-3.5 shrink-0" />
                <span className="truncate">{selectedTag}</span>
              </button>
              <button type="button" onClick={() => onSelectTag?.('')} aria-label={t('shorts.clearHashtag')}
                className="shorts-feed-control grid size-11 shrink-0 place-items-center rounded-lg">
                <X aria-hidden="true" className="size-3.5" />
              </button>
            </div>
          )}
          {hiddenCount > 0 && filterEnabled && (
            <div className="flex items-center gap-1.5">
              <ShieldAlert aria-hidden="true" className="size-3.5" />
              <span>{t('shorts.hiddenCount', { count: hiddenCount })}</span>
              <button type="button" onClick={() => setIsFilterDrawerOpen(true)} className="shorts-feed-link min-h-10 rounded-lg px-1 font-semibold">
                {t('sidebar.manage')}
              </button>
            </div>
          )}
        </div>
      )}
      {sourceLoading && <p role="status" className="shorts-feed-hint px-1.5 text-xs">{t('shorts.loading')}</p>}
      {sourceError && <p role="alert" className="px-1.5 text-xs text-rose-700 dark:text-rose-300">{sourceError}</p>}

      {/* ================= ERROR STATE ================= */}
      {isContainerFeed && error && (
        <div className="bg-rose-50/80 dark:bg-rose-950/40 border border-rose-200/80 dark:border-rose-800 rounded-2xl p-4 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-3 shadow-sm">
          <RefreshCw className="w-4 h-4 text-rose-600 dark:text-rose-400 flex-shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="font-semibold">{error}</p>
            <button
              onClick={() => loadInitialFeed(true)}
              className="mt-2 text-rose-700 dark:text-rose-300 font-bold underline hover:text-rose-900 dark:hover:text-rose-100"
            >
              {t('shorts.retry')}
            </button>
          </div>
        </div>
      )}

      {/* ================= LOADING SKELETON ================= */}
      {isContainerFeed && loading && snaps.length === 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-[24px] border border-slate-200/70 dark:border-slate-800 shadow-sm overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div
              key={i}
              className="p-5 sm:p-6 animate-pulse space-y-4"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-gray-200 dark:bg-slate-800" />
                <div className="space-y-1.5 flex-1">
                  <div className="h-3.5 bg-gray-200 dark:bg-slate-800 rounded-md w-28" />
                  <div className="h-2.5 bg-gray-100 dark:bg-slate-800 rounded-md w-16" />
                </div>
              </div>
              <div className="space-y-2">
                <div className="h-3 bg-gray-200 dark:bg-slate-800 rounded-md w-full" />
                <div className="h-3 bg-gray-200 dark:bg-slate-800 rounded-md w-4/5" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ================= EMPTY STATE ================= */}
      {!(isContainerFeed ? loading || loadingMore || error || containerPage === 'retry' : sourceLoading || sourceError) && visibleSnaps.length === 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-[24px] p-10 border border-slate-200/70 dark:border-slate-800 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center mx-auto">
            <MessageCircle className="w-6 h-6" />
          </div>
          <h3 className="font-bold text-gray-900 dark:text-white text-base">{t('shorts.noSnaps')}</h3>
          <p className="text-xs text-gray-500 dark:text-slate-400 max-w-sm mx-auto">
            {source === 'following' && !currentUser
              ? t('shorts.connectFollowing')
              : source === 'following'
                ? t('shorts.noFollowing')
                : source === 'replies' && !currentUser
                  ? t('shorts.signInReplies')
                  : source === 'replies'
                    ? t('shorts.noReplies')
                    : selectedTag
              ? t('shorts.noSnapsTag', { tag: selectedTag })
              : searchQuery
                ? t('shorts.noSnapsSearch', { query: searchQuery })
                : hiddenCount > 0
                  ? t('shorts.allHidden')
              : t('shorts.noRecent')}
          </p>
          {(selectedTag || searchQuery) && (
            <button
              onClick={() => {
                if (onSelectTag) onSelectTag('');
                setSearchQuery('');
              }}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold transition cursor-pointer"
            >
              {t('shorts.resetFilters')}
            </button>
          )}
        </div>
      )}

      {/* ================= SNAPS STREAM ================= */}
      <div id="shorts-feed-list" className="shorts-stream grid min-w-0 gap-2.5 sm:gap-3" aria-busy={refreshLoading}>
        {displayedSnaps.map((snap) => (
          <div className="min-w-0" key={`${snap.author}/${snap.permlink}`}>
            <ShortCard
              snap={snap}
              discussionMap={discussionMap}
              currentUser={currentUser}
              onSelectAuthor={onSelectAuthor}
              onSelectTag={onSelectTag}
              onMuteAuthor={onAddAuthor}
              isMuted={blockedAuthors.some((a) => a.toLowerCase() === snap.author.toLowerCase())}
              onOpenDetail={(s) => {
                onBeforeOpenDetail?.();
                navigate(`/shorts/@${s.author}/${s.permlink}`, { state: { snap: s } });
              }}
              onRequireLogin={onRequireLogin}
            />
          </div>
        ))}
      </div>

      {/* ================= BOTTOM INFINITE SCROLL OBSERVER & LOADER ================= */}
      <div
        ref={bottomObserverRef}
        id="shorts-feed-pagination"
        className="py-3 text-center"
      >
        {!isContainerFeed && sourceHasMore && !hasMoreToDisplay && (sourceNeedsManualPage || manualSearch || !visibleSnaps.length) && (
          <button
            type="button"
            onClick={() => loadSourceFeed(false, true)}
            disabled={sourceLoading}
            className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 shadow-sm transition hover:border-blue-200 hover:text-blue-600 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:text-blue-400"
          >
            {sourceLoading
              ? t('shorts.loadingMore')
              : sourceError ? t('shorts.retry')
              : source === 'following' ? t('shorts.loadMoreFollowed') : t('shorts.checkOlderReplies')}
          </button>
        )}

        {(source === 'all' || source === 'hot') && loadingMore && (
          <div className="flex items-center justify-center gap-2 text-xs text-gray-500 py-3">
            <RefreshCw className="w-4 h-4 animate-spin text-blue-600" />
            <span>{source === 'hot' ? t('shorts.loadingHot') : t('shorts.loadingOlder')}</span>
          </div>
        )}

        {isContainerFeed && !loading && !loadingMore && !error && containerPage !== 'end' && !hasMoreToDisplay && (
          <button
            type="button"
            onClick={loadNextContainer}
            className={`${feedControl} shorts-feed-older border px-4 text-xs`}
          >
            {containerPage === 'retry' ? t('shorts.retry') : source === 'hot' ? t('shorts.loadMoreHot') : t('shorts.loadOlder')}
          </button>
        )}

        {isContainerFeed && !loading && !loadingMore && containerPage === 'end' && !hasMoreToDisplay && (
          <div className="flex items-center justify-center gap-1.5 text-xs text-gray-400 py-4">
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
            <span>{t('shorts.upToDate')}</span>
          </div>
        )}
      </div>

        {!isViewingDetail && (
          <button
            id="shorts-fab-compose-btn"
            type="button"
            onClick={() => setShowComposerModal(true)}
            title={t('shorts.writeSnapTitle')}
            aria-label={t('shorts.writeSnapTitle')}
            aria-haspopup="dialog"
            className="shorts-feed-compose shorts-mobile-floating-control fixed z-40 inline-flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-2xl min-[768px]:px-3 lg:hidden"
          >
            <Plus aria-hidden="true" className="size-5 shrink-0" />
            <span className="hidden text-[13px] font-semibold md:inline">{t('shorts.writeShort')}</span>
          </button>
        )}

      {/* ================= MOBILE QUICK SNAP MODAL ================= */}
      {!isViewingDetail && showComposerModal && (
        <dialog
          ref={composerDialogRef}
          aria-labelledby="shorts-compose-title"
          onCancel={(event) => { event.preventDefault(); closeComposer(); }}
          onClick={(event) => {
            if (event.target !== event.currentTarget) return;
            const rect = event.currentTarget.getBoundingClientRect();
            if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) closeComposer();
          }}
          className="shorts-feed-dialog fixed inset-x-0 top-auto bottom-0 mx-auto my-0 w-full max-h-[92dvh] max-w-xl overflow-y-auto overscroll-contain rounded-t-3xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 sm:inset-0 sm:m-auto sm:w-[calc(100%-2rem)] sm:rounded-3xl"
        >
          <div className="space-y-3 p-4 sm:p-5">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <img
                  src={currentUser ? getHiveAvatarUrl(currentUser.username, 'small') : AVATAR_PLACEHOLDER}
                  onError={handleImageFallback}
                  alt={currentUser?.username || 'User'}
                  className="w-8 h-8 rounded-full object-cover"
                />
                <div>
                  <h4 id="shorts-compose-title" className="text-sm font-bold text-gray-900 dark:text-white">{t('shorts.writeShort')}</h4>
                  <p className="text-[11px] text-gray-400 dark:text-slate-500">{t('shorts.shareThought')}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeComposer}
                aria-label={t('shorts.closeComposer')}
                className={feedControl}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <textarea
              id="shorts-composer-textarea"
              value={composerText}
              onChange={(e) => setComposerText(e.target.value)}
              placeholder="What would you like to share?"
              aria-label={t('shorts.shareThought')}
              rows={5}
              className="min-h-28 w-full resize-y rounded-2xl border border-slate-200 bg-slate-50 p-3 text-[15px] leading-relaxed text-slate-800 placeholder-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-blue-500/10 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-100 dark:focus:bg-slate-800"
            />

            {postErrorMessage && (
              <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                {postErrorMessage}
              </div>
            )}
            {postSuccessMessage && (
              <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                {postSuccessMessage}
              </div>
            )}

            {showImageInput && (
              <div className="flex gap-2">
                <input
                  type="url"
                  value={imageUrlInput}
                  onChange={(e) => setImageUrlInput(e.target.value)}
                  placeholder="Cole a URL direta da imagem"
                  className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                />
                <button type="button" onClick={handleInsertImage} disabled={!imageUrlInput.trim()} className="rounded-xl bg-blue-600 px-3 text-xs font-semibold text-white disabled:opacity-40">Inserir</button>
              </div>
            )}

            {/* Quick Hashtag Chips */}
            <div className="flex flex-wrap gap-1">
              {['hive', 'shorts', 'crypto', 'photography', 'art'].map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => handleInsertTag(t)}
                  className="px-2 py-0.5 rounded-lg bg-gray-100 dark:bg-slate-800 text-[11px] font-medium text-gray-600 dark:text-slate-300 hover:text-blue-600 transition cursor-pointer"
                >
                  #{t}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowImageInput((show) => !show)}
                className={`flex h-9 items-center gap-2 rounded-xl px-3 text-xs font-medium transition ${showImageInput ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300' : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'}`}
              >
                <Image className="h-4 w-4" />
                Imagem
              </button>
              <div className="flex items-center gap-3">
              <span
                className={`text-[11px] font-mono ${cleanCharCount > 300 ? 'text-rose-500 font-bold' : 'text-gray-400'}`}
                title="300 visible characters limit (links and images excluded)"
              >
                {cleanCharCount}/300
              </span>
              <button
                type="button"
                onClick={async () => {
                  const success = await handlePostSnap();
                  if (success) closeComposer();
                }}
                disabled={!composerText.trim() || cleanCharCount > 300 || isPosting}
                className="shorts-feed-compose inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-[13px] font-bold disabled:opacity-50"
              >
                {isPosting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span>{isPosting ? 'Posting...' : 'Post Snap'}</span>
              </button>
              </div>
            </div>
          </div>
        </dialog>
      )}

      {/* ================= SHORTS FILTER & NOISE CONTROL DRAWER ================= */}
      <ShortsFilterDrawer
        isOpen={isFilterDrawerOpen}
        onClose={() => {
          setIsFilterDrawerOpen(false);
          filterButtonRef.current?.focus({ preventScroll: true });
        }}
        blockedWords={blockedWords}
        onAddWord={onAddWord || (() => {})}
        onRemoveWord={onRemoveWord || (() => {})}
        onClearWords={onClearWords || (() => {})}
        blockedAuthors={blockedAuthors}
        onAddAuthor={onAddAuthor || (() => {})}
        onRemoveAuthor={onRemoveAuthor || (() => {})}
        onClearAuthors={onClearAuthors || (() => {})}
        filterEnabled={filterEnabled}
        onToggleFilter={onToggleFilter || (() => {})}
        hashtags={localHashtags}
        selectedTag={selectedTag}
        onSelectTag={onSelectTag}
        hiddenCount={hiddenCount}
      />

      {/* ================= MOBILE SHORTS TAGS SELECTION MODAL ================= */}
      <MobileShortsTagsModal
        isOpen={isTagsModalOpen}
        onClose={() => {
          setIsTagsModalOpen(false);
          tagsButtonRef.current?.focus({ preventScroll: true });
        }}
        hashtags={localHashtags}
        selectedTag={selectedTag}
        onSelectTag={onSelectTag || (() => {})}
        blockedWords={blockedWords}
        onAddWord={onAddWord || (() => {})}
        onRemoveWord={onRemoveWord || (() => {})}
        onOpenFilterDrawer={() => setIsFilterDrawerOpen(true)}
        favoriteTags={favoriteTags}
        onToggleFavorite={handleToggleFavoriteTag}
      />

    </div>
  );
};
