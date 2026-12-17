import React, { useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { HivePost } from '../services/hiveApi';
import { ShortsFeed } from '../components/ShortsFeed';
import { ShortDetailView } from '../components/ShortDetailView';
import { useAuth } from '../context/AuthContext';
import { useNavigation } from '../context/NavigationContext';
import { readPublishedShortReplies, rememberPublishedShortReply, storePublishedShortReply } from '../utils/shortsReplies';
import { ShortsSource } from '../hooks/useShortsWordFilter';

const SCROLL_KEY = 'nebulosa_shorts_scroll';

function currentScroll(): number {
  return window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;
}

function writeScroll(y: number) {
  try {
    sessionStorage.setItem(SCROLL_KEY, String(Math.max(0, Math.round(y))));
  } catch {
    // sessionStorage can be blocked.
  }
}

function applyScroll(y: number) {
  window.scrollTo({ top: y, behavior: 'instant' as ScrollBehavior });
  document.documentElement.scrollTop = y;
  document.body.scrollTop = y;
}

function readScroll(): number {
  try {
    const value = Number(sessionStorage.getItem(SCROLL_KEY) || '');
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

interface ShortsPageProps {
  selectedTag: string;
  onSelectTag: (tag: string) => void;
  blockedWords: string[];
  blockedAuthors?: string[];
  onAddWord?: (word: string) => void;
  onRemoveWord?: (word: string) => void;
  onClearWords?: () => void;
  onAddAuthor?: (author: string) => void;
  onRemoveAuthor?: (author: string) => void;
  onClearAuthors?: () => void;
  filterEnabled: boolean;
  onHashtagsExtracted: (tags: { tag: string; count: number }[]) => void;
  onHiddenCountChange: (count: number) => void;
  onToggleFilter?: () => void;
  source?: ShortsSource;
  onSourceChange?: (source: ShortsSource) => void;
}

export const ShortsPage: React.FC<ShortsPageProps> = ({
  selectedTag,
  onSelectTag,
  blockedWords,
  blockedAuthors = [],
  onAddWord,
  onRemoveWord,
  onClearWords,
  onAddAuthor,
  onRemoveAuthor,
  onClearAuthors,
  filterEnabled,
  onHashtagsExtracted,
  onHiddenCountChange,
  onToggleFilter,
  source = 'all',
  onSourceChange
}) => {
  const { currentUser } = useAuth();
  const { handleSelectAuthor, selectedPost: remoteSelection, handleClosePost } = useNavigation();
  const { pathname } = useLocation();
  const feedContainerRef = useRef<HTMLDivElement>(null);
  const holdScrollRef = useRef(false);
  const resetScrollOnReturn = useRef(false);
  const [discussionMap, setDiscussionMap] = React.useState<Record<string, HivePost>>({});
  const [memoryReplies, setRecentReplies] = React.useState<HivePost[]>([]);
  const viewer = currentUser?.username;
  const reloadedReplies = useMemo(() => readPublishedShortReplies(viewer), [viewer]);
  const recentReplies = useMemo(() =>
    memoryReplies.filter(reply => reply.author === viewer).reduce(rememberPublishedShortReply, reloadedReplies),
    [memoryReplies, reloadedReplies, viewer]
  );
  const isMatchingThread = (post: HivePost) => pathname === `/shorts/@${post.author}/${post.permlink}`;
  const selectedPost = remoteSelection && (!pathname.startsWith('/shorts/@') || isMatchingThread(remoteSelection))
    ? remoteSelection : recentReplies.find(isMatchingThread);
  const rememberReply = useCallback((reply: HivePost) => {
    storePublishedShortReply(reply);
    setRecentReplies(previous => rememberPublishedShortReply(previous, reply));
  }, []);
  const updateDiscussionMap = useCallback((newMap: Record<string, HivePost>) => {
    setDiscussionMap(previous => ({ ...previous, ...newMap }));
  }, []);
  const snapKey = selectedPost ? `${selectedPost.author}/${selectedPost.permlink}` : '';

  // Cache selectedPost into discussionMap so child comments can navigate back to it
  useEffect(() => {
    if (selectedPost && selectedPost.author && selectedPost.permlink) {
      const key = `${selectedPost.author}/${selectedPost.permlink}`;
      setDiscussionMap((prev) => {
        if (prev[key]) return prev;
        return { ...prev, [key]: selectedPost };
      });
    }
  }, [selectedPost]);

  const rememberScroll = useCallback(() => {
    holdScrollRef.current = true;
    writeScroll(currentScroll());
  }, []);

  const handleThreadTag = useCallback((tag: string) => {
    if (!tag) return;
    resetScrollOnReturn.current = true;
    onSelectTag(tag);
    handleClosePost();
  }, [onSelectTag, handleClosePost]);

  useEffect(() => {
    const previous = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    return () => {
      history.scrollRestoration = previous;
    };
  }, []);

  useEffect(() => {
    const onScroll = () => {
      if (holdScrollRef.current) {
        const saved = readScroll();
        if (!snapKey && saved > 80 && currentScroll() < 20) applyScroll(saved);
        return;
      }
      writeScroll(currentScroll());
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [snapKey]);

  useLayoutEffect(() => {
    if (snapKey) return;
    if (resetScrollOnReturn.current) {
      resetScrollOnReturn.current = false;
      holdScrollRef.current = false;
      writeScroll(0);
      applyScroll(0);
      return;
    }
    const y = readScroll();
    if (!holdScrollRef.current) return;

    let stopped = false;
    const apply = () => {
      if (stopped || y <= 0) return;
      if (Math.abs(currentScroll() - y) > 4) applyScroll(y);
    };
    apply();
    const frame = requestAnimationFrame(apply);
    const timers = [0, 40, 120, 280, 450].map((ms) => window.setTimeout(apply, ms));
    const release = window.setTimeout(() => {
      holdScrollRef.current = false;
    }, 520);
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      timers.forEach((timer) => window.clearTimeout(timer));
      window.clearTimeout(release);
    };
  }, [snapKey]);

  return (
    <div className="relative min-w-0">
      {/* Keep the feed mounted while its thread is open so its data and card state stay warm. */}
      {selectedPost && (
        <ShortDetailView
          key={snapKey}
          snap={selectedPost}
          initialDiscussionMap={discussionMap}
          onUpdateDiscussionMap={updateDiscussionMap}
          recentReplies={recentReplies}
          onReplyPublished={rememberReply}
          currentUser={currentUser}
          onBack={handleClosePost}
          onSelectAuthor={handleSelectAuthor}
          onSelectTag={handleThreadTag}
          onMuteAuthor={onAddAuthor}
          blockedAuthors={blockedAuthors}
          onRequireLogin={() => {
            window.dispatchEvent(new CustomEvent('nebulosa:open-login'));
          }}
        />
      )}

      <div
        ref={feedContainerRef}
        inert={selectedPost ? true : undefined}
        aria-hidden={selectedPost ? true : undefined}
        className={`space-y-4 ${selectedPost ? 'hidden' : ''}`}
      >
        <ShortsFeed
          currentUser={currentUser}
          onSelectAuthor={handleSelectAuthor}
          onRequireLogin={() => {
            window.dispatchEvent(new CustomEvent('nebulosa:open-login'));
          }}
          selectedTag={selectedTag}
          onSelectTag={onSelectTag}
          blockedWords={blockedWords}
          blockedAuthors={blockedAuthors}
          onAddWord={onAddWord}
          onRemoveWord={onRemoveWord}
          onClearWords={onClearWords}
          onAddAuthor={onAddAuthor}
          onRemoveAuthor={onRemoveAuthor}
          onClearAuthors={onClearAuthors}
          filterEnabled={filterEnabled}
          onHashtagsExtracted={onHashtagsExtracted}
          onHiddenCountChange={onHiddenCountChange}
          onToggleFilter={onToggleFilter}
          onDiscussionMapLoaded={setDiscussionMap}
          onBeforeOpenDetail={rememberScroll}
          source={source}
          onSourceChange={onSourceChange}
          isDetailOpen={Boolean(selectedPost)}
        />
      </div>
    </div>
  );
};
