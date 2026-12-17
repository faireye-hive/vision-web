import { SavedListsProvider } from './context/SavedListsContext';
import { SavedListsPicker } from './components/SavedListsPicker';
import { BlacklistFlairProvider } from './context/BlacklistFlairContext';
import React, { Suspense, lazy, useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import { BrowserRouter, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { BookmarksProvider } from './context/BookmarksContext';
import { ContentFilterProvider, useContentFilter } from './context/ContentFilterContext';
import { usePostNsfw } from './components/NsfwGate';
import { NavigationProvider, useNavigation } from './context/NavigationContext';
import { NotificationsProvider, useNotifications } from './context/NotificationsContext';

// First-screen pages stay eager. The rest load when the route opens.
import { FeedSectionNav } from './components/FeedSectionNav';
import { FeedPage } from './pages/FeedPage';
import { DiscoverPage } from './pages/DiscoverPage';

import { Navbar } from './components/Navbar';
import { LeftSidebar } from './components/LeftSidebar';
import { PostSidebar } from './components/PostSidebar';
import { ContentFilterModal } from './components/ContentFilterModal';
import { NotificationToastHost } from './components/NotificationToastHost';
import { RightRail } from './components/RightRail';
import { MobileBottomNav } from './components/MobileBottomNav';
import { MobileSideDrawer } from './components/MobileSideDrawer';

import { HivePost } from './services/hiveApi';
import { requestLogin } from './utils/authEvents';
import { ThemeMode, getInitialTheme, applyTheme } from './utils/theme';
import { applyReadingStyle, readReadingStyle } from './utils/readingStyle';
import { useShortsWordFilter } from './hooks/useShortsWordFilter';
import { readProfileReaderRoute } from './utils/profileReaderRoute';
import { I18nProvider } from './i18n/I18nContext';
import type { PostTextHighlight } from './components/PostReader';

const SnapsPage = lazy(() => import('./pages/SnapsPage').then(m => ({ default: m.SnapsPage })));
const CommunityPage = lazy(() => import('./pages/CommunityPage').then(m => ({ default: m.CommunityPage })));
const ShortsPage = lazy(() => import('./pages/ShortsPage').then((m) => ({ default: m.ShortsPage })));
const WritePage = lazy(() => import('./pages/WritePage').then((m) => ({ default: m.WritePage })));
const FollowingManagerPage = lazy(() => import('./pages/FollowingManagerPage').then((m) => ({ default: m.FollowingManagerPage })));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage })));
const ChatPage = lazy(() => import('./pages/ChatPage').then(m => ({ default: m.ChatPage })));
const SavedListsPage = lazy(() => import('./pages/SavedListsPage').then(m => ({ default: m.SavedListsPage })));
const ProfilePage = lazy(() => import('./pages/ProfilePage').then((m) => ({ default: m.ProfilePage })));
const ExploreCommunitiesPage = lazy(() => import('./pages/ExploreCommunitiesPage').then((m) => ({ default: m.ExploreCommunitiesPage })));
const ManageCommunitiesPage = lazy(() => import('./pages/ManageCommunitiesPage').then((m) => ({ default: m.ManageCommunitiesPage })));
const PostReader = lazy(() => import('./components/PostReader').then((m) => ({ default: m.PostReader })));
const BlockchainStatsModal = lazy(() => import('./components/BlockchainStatsModal').then((m) => ({ default: m.BlockchainStatsModal })));

function RouteFallback() {
  return (
    <div className="py-16 text-center text-sm text-gray-500 dark:text-slate-400">
      Loading…
    </div>
  );
}

function NebulosaApp() {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const { currentUser, login, logout, joinedCommunities, toggleJoinCommunity, followingUsersList } = useAuth();
  const [communityPosts, setCommunityPosts] = useState<HivePost[]>([]);
  const [discoverPosts, setDiscoverPosts] = useState<HivePost[]>([]);
  const profileReaderRef = useRef<HTMLElement>(null);
  const profileReaderOpener = useRef<HTMLElement | null>(null);
  const profileReaderRoute = readProfileReaderRoute(location.state);
  const profileReaderAppearance = profileReaderRoute?.readerAppearance;
  const [activePostHighlights, setActivePostHighlights] = useState<{ postKey: string; items: PostTextHighlight[] }>({ postKey: '', items: [] });

  const handleDiscoverPostsLoaded = useCallback((loaded: HivePost[]) => {
    setDiscoverPosts(loaded);
  }, []);

  const handleCommunityPostsLoaded = useCallback((loaded: HivePost[]) => {
    setCommunityPosts(loaded);
  }, []);
  const {
    activeNav,
    handleNavChange,
    feedSection,
    sort,
    setSort,
    tag,
    setTag,
    setCommunitySubTopic,
    feedAuthor,
    setFeedAuthor,
    handleSelectAuthor,
    standalonePage,
    profileUser,
    openStandalonePage,
    closeStandalonePage,
    openAuthorProfile,
    openCommunity,
    openWritePage,
    openFollowingManager,
    openNotificationsPage,
    openCommunitiesModal,
    openManageCommunitiesModal,
    selectedPost,
    postHeadings,
    setPostHeadings,
    handleSelectPost,
    handleClosePost,
    handleSelectHeading,
    handleOpenNotificationPost,
    restoreScrollPosition,
    showStatsModal,
    setShowStatsModal,
    openStatsModal,
    showContentFilterModal,
    setShowContentFilterModal,
    selectedLanguage,
    setSelectedLanguage
  } = useNavigation();

  const currentPostKey = selectedPost ? `${selectedPost.author}/${selectedPost.permlink}` : '';
  const postNsfw = usePostNsfw(selectedPost);
  const { showNsfw } = useContentFilter();
  const hidePostPreviews = !showNsfw && (postNsfw.sensitive || postNsfw.pending);
  const visiblePostHighlights = !hidePostPreviews && activePostHighlights.postKey === currentPostKey ? activePostHighlights.items : [];
  const handleHighlightsChange = useCallback((postKey: string, items: PostTextHighlight[]) => {
    setActivePostHighlights({ postKey, items });
  }, []);
  const handleSelectHighlightedText = useCallback((id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, []);
  const handleRemoveHighlightedText = useCallback((id: string) => {
    window.dispatchEvent(new CustomEvent('nebulosa:remove-post-highlight', {
      detail: { postKey: currentPostKey, id }
    }));
  }, [currentPostKey]);
  const handleClearHighlightedTexts = useCallback(() => {
    window.dispatchEvent(new CustomEvent('nebulosa:clear-post-highlights', {
      detail: { postKey: currentPostKey }
    }));
  }, [currentPostKey]);

  const isEmbeddedCommunitiesPage = activeNav === 'communities' &&
    (standalonePage === 'explore' || standalonePage === 'manage');
  const isCommunityPage = location.pathname.startsWith('/c/');
  const isCommunityPostOpen = activeNav === 'communities' && Boolean(selectedPost) && !standalonePage;
  const isProfilePostOpen = Boolean(profileReaderRoute && selectedPost && standalonePage === 'profile');
  const isShortsRoute = location.pathname === '/shorts' || location.pathname.startsWith('/shorts/@');
  const isHivePostOpenInShorts = activeNav === 'shorts' && location.pathname.startsWith('/post/') && Boolean(selectedPost) && !standalonePage;
  const isPostReading = Boolean(selectedPost && !standalonePage &&
    (activeNav !== 'shorts' || isHivePostOpenInShorts) &&
    (activeNav !== 'communities' || isCommunityPostOpen));

  useLayoutEffect(() => {
    if (isProfilePostOpen) {
      profileReaderRef.current?.focus({ preventScroll: true });
    } else if (profileReaderOpener.current) {
      profileReaderOpener.current.focus({ preventScroll: true });
      profileReaderOpener.current = null;
    }
  }, [isProfilePostOpen]);
  const [visitedCommunityPages, setVisitedCommunityPages] = useState({ explore: false, manage: false });

  useEffect(() => {
    if (standalonePage === 'explore' || standalonePage === 'manage') {
      setVisitedCommunityPages((visited) => ({ ...visited, [standalonePage]: true }));
    }
  }, [standalonePage]);

  const shortsFilter = useShortsWordFilter();

  const {
    config: contentFilterConfig,
    addFilterWord,
    removeFilterWord,
    clearFilterWords,
    addFilterAuthor,
    removeFilterAuthor,
    clearFilterAuthors,
    toggleFilterEnabled
  } = useContentFilter();

  const { unreadCount: unreadNotificationsCount } = useNotifications();

  // Theme Management
  const [theme, setTheme] = useState<ThemeMode>(() => getInitialTheme());

  useEffect(() => {
    applyTheme(theme);
    applyReadingStyle(readReadingStyle(), theme);
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const hadOpenPost = useRef(false);
  useEffect(() => {
    const returnedFromPost = hadOpenPost.current && !selectedPost;
    hadOpenPost.current = Boolean(selectedPost);
    // The reader's close handler restores its own scroll. Handle browser Back here.
    if (returnedFromPost && navigationType === 'POP' && !standalonePage && activeNav !== 'shorts' && !isCommunityPage) {
      return restoreScrollPosition(150);
    }
  }, [selectedPost, standalonePage, restoreScrollPosition, activeNav, isCommunityPage, navigationType]);

  return (
    <div className="app-shell min-h-screen flex flex-col bg-transparent text-[var(--reading-text,#1e293b)] transition-colors duration-200">
      {/* Top Navbar */}
      <Navbar
        currentSort={sort}
        onSortChange={(s) => setSort(s)}
        currentTag={tag}
        onTagChange={(t) => {
          // Global search should open Discover even from the reader, Feed or a profile.
          setFeedAuthor(null);
          navigate(t ? `/tag/${encodeURIComponent(t)}` : '/discover');
        }}
        onOpenAccount={(user) => openAuthorProfile(user)}
        onOpenStats={openStatsModal}
        onOpenCommunities={openCommunitiesModal}
        onOpenManageCommunities={openManageCommunitiesModal}
        onOpenWrite={openWritePage}
        onOpenNotifications={openNotificationsPage}
        onOpenManageFollowing={openFollowingManager}
        activeNav={standalonePage === 'snaps' ? 'snaps' : activeNav}
        onNavChange={handleNavChange}
        currentUser={currentUser}
        onLogin={login}
        onLogout={logout}
        isDark={theme === 'dark'}
        onToggleTheme={handleToggleTheme}
        selectedLanguage={selectedLanguage}
        onSelectLanguage={activeNav === 'discover' ? setSelectedLanguage : undefined}
      />

      {/* Main Container with safe bottom padding for mobile bar */}
      <main className={`flex-1 max-w-[1440px] w-full mx-auto pb-[calc(var(--mobile-bottom-nav-clearance)+1.5rem)] sm:px-6 md:pb-6 ${
        isShortsRoute ? 'sm:pt-[5px]' : 'px-1 pt-[5px]'
      }`}>
        <Suspense fallback={<RouteFallback />}>
        {/* ================= STANDALONE PAGES ================= */}
        {isCommunityPage && <CommunityPage key={location.pathname} />}
        {standalonePage === 'snaps' && <SnapsPage />}
        {standalonePage === 'chat' && <ChatPage />}
        {standalonePage === 'lists' && <SavedListsPage />}
        {standalonePage === 'write' && (
          <WritePage
            onClose={closeStandalonePage}
            currentUser={currentUser}
            onRequireLogin={requestLogin}
            defaultCommunity={new URLSearchParams(location.search).get('community') || ''}
            joinedCommunities={joinedCommunities}
          />
        )}

        {standalonePage === 'following' && (
          <FollowingManagerPage
            currentUser={currentUser}
            onClose={closeStandalonePage}
            onOpenProfile={(user) => openStandalonePage('profile', user)}
            onRequireLogin={requestLogin}
          />
        )}

        {standalonePage === 'notifications' && (
          <NotificationsPage
            currentUser={currentUser}
            onClose={closeStandalonePage}
            onOpenPost={(author, permlink) => handleOpenNotificationPost(author, permlink)}
            onOpenUser={(user) => openStandalonePage('profile', user)}
            onRequireLogin={requestLogin}
          />
        )}

        {standalonePage === 'profile' && (
          <div inert={isProfilePostOpen}>
            <ProfilePage
              username={profileUser || currentUser?.username || ''}
              onClose={closeStandalonePage}
              onSelectPost={(post, appearance) => {
                profileReaderOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
                handleSelectPost(post, true, false, 'profile', appearance);
              }}
              onOpenUser={(user) => openStandalonePage('profile', user)}
              onOpenCommunity={(communityName) => {
                openCommunity(communityName);
              }}
            />
          </div>
        )}

        </Suspense>

        {isProfilePostOpen && selectedPost && (
          <section
            id="profile-post-reader"
            ref={profileReaderRef}
            tabIndex={0}
            aria-label="Post reader"
            onKeyDown={(event) => {
              // Content handles Escape once loaded, including its own dialogs.
              if (event.key === 'Escape' && !event.currentTarget.querySelector('#in-place-post-reader')) {
                event.stopPropagation();
                handleClosePost();
              }
            }}
            className="fixed inset-x-0 bottom-0 top-0 z-[90] overflow-y-auto overscroll-y-contain px-2 py-3 sm:px-5 sm:py-5 md:top-[calc(4rem+1px)]"
            style={{ backgroundColor: profileReaderAppearance?.backgroundColor || 'var(--reading-bg, #f8fafc)' }}
          >
            <div className="mx-auto w-full max-w-[980px]">
              <Suspense fallback={
                <>
                  <button type="button" onClick={handleClosePost} className="min-h-11 rounded-xl border border-slate-300 px-4 text-sm font-semibold dark:border-slate-700">
                    Back to profile
                  </button>
                  <RouteFallback />
                </>
              }>
                <PostReader
                  post={selectedPost}
                  profileAppearance={profileReaderAppearance}
                  scrollContainer={profileReaderRef}
                  onClose={handleClosePost}
                  onSelectAuthor={openAuthorProfile}
                  onSelectTag={(t) => {
                    navigate(`/tag/${encodeURIComponent(t)}`, { replace: true });
                    window.scrollTo({ top: 0, behavior: 'instant' });
                  }}
                  currentUser={currentUser}
                  onRequireLogin={requestLogin}
                  onHeadingsExtracted={setPostHeadings}
                  onHighlightsChange={handleHighlightsChange}
                  onSelectPost={(post) => handleSelectPost(post, true, false, 'profile')}
                />
              </Suspense>
            </div>
          </section>
        )}

        {/* ================= RESPONSIVE THREE-COLUMN LAYOUT ================= */}
        {!isCommunityPage && location.pathname !== '/following' && <div
          className={`grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)] xl:grid-cols-[240px_minmax(0,824px)_300px] items-start justify-center gap-5 ${standalonePage && !isEmbeddedCommunitiesPage ? 'hidden' : 'grid'}`}
        >
          {/* Left Navigation Sidebar */}
          <aside className="hidden lg:block sticky top-20 self-start">
            {selectedPost && !hidePostPreviews && !standalonePage && activeNav !== 'shorts' && activeNav !== 'communities' ? (
              <PostSidebar
                post={selectedPost}
                headings={postHeadings}
                onSelectHeading={handleSelectHeading}
              />
            ) : <LeftSidebar
              activeNav={activeNav}
              communitiesSection={standalonePage === 'manage' ? 'manage' : 'explore'}
              currentSort={sort}
              onSortChange={(s) => setSort(s)}
              currentTag={tag}
              onSelectTag={(t) => {
                setTag(t);
                setFeedAuthor(null);
              }}
              onSelectAuthor={handleSelectAuthor}
              activeAuthor={feedAuthor}
              currentUser={currentUser}
              onOpenManageCommunities={openManageCommunitiesModal}
              onOpenManageFollowing={openFollowingManager}
              joinedCommunities={joinedCommunities}
              shortsHashtags={shortsFilter.hashtags}
              selectedShortTag={shortsFilter.selectedTag}
              onSelectShortTag={shortsFilter.setSelectedTag}
              shortsSource={shortsFilter.source}
              onShortsSourceChange={(source) => {
                if (source !== 'all' && !currentUser) requestLogin();
                else {
                  shortsFilter.setSelectedTag('');
                  shortsFilter.setSource(source);
                }
              }}
              onOpenShortsFilters={() => window.dispatchEvent(new CustomEvent('nebulosa:open-shorts-filters'))}
              onOpenShortsComposer={() => window.dispatchEvent(new CustomEvent('nebulosa:open-shorts-composer'))}
            />}
          </aside>

          {/* Center Main Screen Feed Area */}
          <section className="min-w-0 flex-1">
            {activeNav === 'feed' && !selectedPost && !standalonePage && <FeedSectionNav horizontal />}
            {selectedPost && !standalonePage && (activeNav !== 'shorts' || isHivePostOpenInShorts) && (activeNav !== 'communities') ? (
              <div className="min-w-0 animate-in fade-in duration-150">
                <Suspense fallback={<RouteFallback />}>
                  <PostReader
                    post={selectedPost}
                    onClose={handleClosePost}
                    onSelectAuthor={openAuthorProfile}
                    onSelectTag={(t) => {
                      if (activeNav === 'feed') {
                        if (feedSection === 'communities') {
                          const params = new URLSearchParams({ tab: 'communities', topic: t });
                          if (tag) params.set('tag', tag);
                          navigate(`/feed?${params}`);
                        } else {
                          navigate(`/tag/${encodeURIComponent(t)}`);
                        }
                        window.scrollTo({ top: 0 });
                      } else {
                        setTag(t);
                        handleClosePost();
                      }
                    }}
                    currentUser={currentUser}
                    onRequireLogin={requestLogin}
                    onHeadingsExtracted={setPostHeadings}
                    onHighlightsChange={handleHighlightsChange}
                    onSelectPost={(p) => handleSelectPost(p, true, false)}
                  />
                </Suspense>
              </div>
            ) : (
              <>
                {activeNav === 'feed' && !standalonePage && feedSection === 'for-you' && <DiscoverPage isRecommended />}
                {activeNav === 'feed' && !standalonePage && feedSection === 'following' && <FeedPage />}
                {activeNav === 'feed' && !standalonePage && feedSection === 'communities' && (
                  <DiscoverPage isCommunitiesFeed onPostsLoaded={handleCommunityPostsLoaded} />
                )}
                {activeNav === 'discover' && <DiscoverPage onPostsLoaded={handleDiscoverPostsLoaded} />}
              </>
            )}
            {activeNav === 'communities' && (visitedCommunityPages.explore || standalonePage === 'explore') && (
              <div className={standalonePage === 'explore' ? '' : 'hidden'} aria-hidden={standalonePage !== 'explore'}>
                <Suspense fallback={<RouteFallback />}>
                  <ExploreCommunitiesPage
                    embedded
                    onSwitchToManage={() => openStandalonePage('manage')}
                    joinedCommunities={joinedCommunities}
                    onToggleJoinCommunity={toggleJoinCommunity}
                    account={currentUser?.username || null}
                    onSelectCommunity={openCommunity}
                  />
                </Suspense>
              </div>
            )}
            {activeNav === 'communities' && (visitedCommunityPages.manage || standalonePage === 'manage') && (
              <div className={standalonePage === 'manage' ? '' : 'hidden'} aria-hidden={standalonePage !== 'manage'}>
                <Suspense fallback={<RouteFallback />}>
                  <ManageCommunitiesPage
                    embedded
                    onSwitchToExplore={() => openStandalonePage('explore')}
                    joinedCommunities={joinedCommunities}
                    onToggleJoinCommunity={toggleJoinCommunity}
                    account={currentUser?.username || null}
                    onSelectCommunity={openCommunity}
                  />
                </Suspense>
              </div>
            )}
            {isCommunityPostOpen && (
              <div className="min-w-0 animate-in fade-in duration-150">
                <Suspense fallback={<RouteFallback />}>
                  <PostReader
                    post={selectedPost!}
                    onClose={handleClosePost}
                    onSelectAuthor={openAuthorProfile}
                    onSelectTag={setCommunitySubTopic}
                    currentUser={currentUser}
                    onRequireLogin={requestLogin}
                    onHeadingsExtracted={setPostHeadings}
                    onHighlightsChange={handleHighlightsChange}
                    onSelectPost={(post) => handleSelectPost(post, true, false)}
                  />
                </Suspense>
              </div>
            )}
            {activeNav === 'shorts' && !isHivePostOpenInShorts && !isProfilePostOpen && (
              <Suspense fallback={<RouteFallback />}>
                <ShortsPage
                  selectedTag={shortsFilter.selectedTag}
                  onSelectTag={shortsFilter.setSelectedTag}
                  blockedWords={shortsFilter.blockedWords}
                  blockedAuthors={shortsFilter.blockedAuthors}
                  onAddWord={shortsFilter.addWord}
                  onRemoveWord={shortsFilter.removeWord}
                  onClearWords={shortsFilter.clearWords}
                  onAddAuthor={shortsFilter.addAuthor}
                  onRemoveAuthor={shortsFilter.removeAuthor}
                  onClearAuthors={shortsFilter.clearAuthors}
                  filterEnabled={shortsFilter.filterEnabled}
                  onToggleFilter={shortsFilter.toggleEnabled}
                  onHashtagsExtracted={shortsFilter.setHashtags}
                  onHiddenCountChange={shortsFilter.setHiddenCount}
                  source={shortsFilter.source}
                  onSourceChange={shortsFilter.setSource}
                />
              </Suspense>
            )}
          </section>

          {/* Right Column Contextual Widgets */}
          <aside className="hidden xl:block space-y-6 sticky top-20 self-start">
            <RightRail
              discoverPosts={discoverPosts}
              communityPosts={communityPosts}
              highlightedTexts={visiblePostHighlights}
              onSelectHighlightedText={handleSelectHighlightedText}
              onRemoveHighlightedText={handleRemoveHighlightedText}
              onClearHighlightedTexts={handleClearHighlightedTexts}
              isPostReading={isPostReading}
              blockedWords={shortsFilter.blockedWords}
              shortsFilterEnabled={shortsFilter.filterEnabled}
              shortsHiddenCount={shortsFilter.hiddenCount}
              onAddBlockedWord={shortsFilter.addWord}
              onRemoveBlockedWord={shortsFilter.removeWord}
              onClearBlockedWords={shortsFilter.clearWords}
              onToggleShortsFilter={shortsFilter.toggleEnabled}
            />
          </aside>
        </div>}
      </main>

      {/* Blockchain Stats Modal */}
      <Suspense fallback={null}>
        {showStatsModal && (
          <BlockchainStatsModal
            onClose={() => {
              if (window.history.state?.type === 'modal') {
                window.history.back();
              } else {
                setShowStatsModal(false);
              }
            }}
          />
        )}
      </Suspense>

      {/* Content & Mute Filters Modal */}
      <ContentFilterModal
        isOpen={showContentFilterModal}
        onClose={() => {
          if (window.history.state?.type === 'modal') {
            window.history.back();
          } else {
            setShowContentFilterModal(false);
          }
        }}
        words={contentFilterConfig.words}
        authors={contentFilterConfig.authors}
        enabled={contentFilterConfig.enabled}
        onAddWord={addFilterWord}
        onRemoveWord={removeFilterWord}
        onClearWords={clearFilterWords}
        onAddAuthor={addFilterAuthor}
        onRemoveAuthor={removeFilterAuthor}
        onClearAuthors={clearFilterAuthors}
        onToggleEnabled={toggleFilterEnabled}
      />

      {/* Footer */}
      <footer className="py-6 text-center text-xs text-gray-400 dark:text-slate-500 bg-white dark:bg-slate-900 border-t border-gray-100 dark:border-slate-800 mt-12 shadow-[0_-1px_4px_rgba(0,0,0,0.02)] transition-colors">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <img src="/assets/logo-circle.svg" alt="Nebulosa" className="w-5 h-5" />
            <span className="font-semibold text-gray-700 dark:text-slate-200">Nebulosa Vision</span>
            <span>• Direct Hive Blockchain Client with Keychain Support</span>
          </div>
          <p className="text-[11px] text-gray-400 dark:text-slate-500">
            Zero Server Backend • No Secrets • 100% Client-Side JSON-RPC & DOMPurify XSS Protection
          </p>
        </div>
      </footer>

      {/* Ghost Notification Toast */}
      <NotificationToastHost />

      {/* Mobile Swipe-from-Edge Drawer for Trending Topics, Followed Creators & Subscribed Communities */}
      <MobileSideDrawer
        activeNav={activeNav === 'feed' && feedSection === 'communities' ? 'communities' : activeNav}
        tag={tag}
        setTag={setTag}
        sort={sort}
        feedAuthor={feedAuthor}
        setFeedAuthor={setFeedAuthor}
        currentUser={currentUser}
        followingUsersList={followingUsersList}
        openFollowingManager={openFollowingManager}
        discoverPosts={discoverPosts}
        disabled={Boolean(selectedPost || (standalonePage && !isEmbeddedCommunitiesPage) || activeNav === 'shorts' || (activeNav === 'feed' && feedSection === 'for-you'))}
        joinedCommunities={joinedCommunities}
        onOpenCommunities={openCommunitiesModal}
        onOpenManageCommunities={openManageCommunitiesModal}
        onOpenCommunity={openCommunity}
      />

      {/* Mobile Bottom Navigation Bar (Hidden on desktop md:) */}
      {!isProfilePostOpen && <MobileBottomNav
        activeNav={activeNav}
        onNavChange={handleNavChange}
        currentUser={currentUser}
        onOpenWrite={openWritePage}
        onOpenNotifications={openNotificationsPage}
        onOpenStats={openStatsModal}
        onOpenCommunities={openCommunitiesModal}
        onOpenManageCommunities={openManageCommunitiesModal}
        onOpenManageFollowing={openFollowingManager}
        onOpenAccount={(user) => openAuthorProfile(user)}
        onToggleTheme={handleToggleTheme}
        isDark={theme === 'dark'}
        unreadNotificationsCount={unreadNotificationsCount}
        selectedPost={selectedPost}
        onClosePost={handleClosePost}
        onOpenLogin={requestLogin}
        onLogout={logout}
        currentSort={sort}
        onSortChange={(s) => setSort(s)}
        currentTag={tag}
        onSelectTag={(t) => setTag(t)}
        onOpenFilters={() => setShowContentFilterModal(true)}
        hasStandalonePage={Boolean(standalonePage && !isEmbeddedCommunitiesPage)}
      />}
    </div>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <I18nProvider>
      <AuthProvider>
      <BlacklistFlairProvider>
        <NavigationProvider>
          <NotificationsProvider>
            <ContentFilterProvider>
              <BookmarksProvider>
              <SavedListsProvider>
                <NebulosaApp />
                <SavedListsPicker />
              </SavedListsProvider>
              </BookmarksProvider>
            </ContentFilterProvider>
          </NotificationsProvider>
        </NavigationProvider>
      </BlacklistFlairProvider>
      </AuthProvider>
      </I18nProvider>
    </BrowserRouter>
  );
}

export default App;
