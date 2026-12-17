import type { SortOption } from '../context/NavigationContext';
import { handleImageFallback } from '../utils/imageFallback';
import { getHiveAvatarUrl, getProxiedHiveAvatarUrl } from '../utils/hiveAvatar';
import { useLocation } from 'react-router-dom';
import { navbarSearchTarget } from '../utils/navbarSearch';
import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import {
  Menu,
  Search,
  HelpCircle,
  Edit3,
  MessageSquare,
  Bell,
  Wifi,
  Check,
  ChevronDown,
  ChevronRight,
  Activity,
  X,
  Compass,
  Key,
  ShieldCheck,
  Zap,
  Sun,
  Moon,
  Settings,
  Plus,
  Trash2,
  Loader2,
  AlertCircle,
  Users,
  Rss,
  Sparkles
} from 'lucide-react';
import {
  getAllHiveNodes,
  getCustomHiveNodes,
  getActiveNode,
  setActiveNode,
  pingNode,
  getHiveNodeUrlError,
  addCustomHiveNode,
  removeCustomHiveNode
} from '../services/hiveApi';
import { CurrentUser, KeychainService } from '../services/keychain';
import { useNotifications } from '../context/NotificationsContext';
import { useNavigation } from '../context/NavigationContext';
import { LanguageDropdown } from './LanguageDropdown';
import { SearchPreviewPopover } from './SearchPreviewPopover';
import { UiLanguageButton } from './UiLanguagePicker';
import { NsfwPreference } from './NsfwGate';
import { DesktopAccountMenu } from './DesktopAccountMenu';
import { pollWhileVisible } from '../utils/visiblePolling';
import { useI18n } from '../i18n/I18nContext';

interface NavbarProps {
  currentSort: SortOption;
  onSortChange: (sort: SortOption) => void;
  currentTag: string;
  onTagChange: (tag: string) => void;
  onOpenAccount: (username: string) => void;
  onOpenStats: () => void;
  onOpenCommunities: () => void;
  onOpenManageCommunities?: () => void;
  onOpenWrite?: () => void;
  onOpenNotifications?: () => void;
  onOpenManageFollowing?: () => void;
  activeNav?: 'feed' | 'discover' | 'shorts' | 'communities' | 'waves' | 'snaps';
  onNavChange?: (nav: 'feed' | 'discover' | 'shorts' | 'communities') => void;
  currentUser: CurrentUser | null;
  onLogin: (user: CurrentUser) => void;
  onLogout: () => void;
  isDark?: boolean;
  onToggleTheme?: () => void;
  selectedLanguage?: string;
  onSelectLanguage?: (langCode: string) => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentSort,
  onSortChange,
  currentTag,
  onTagChange,
  onOpenAccount,
  onOpenStats,
  onOpenCommunities,
  onOpenManageCommunities,
  onOpenWrite,
  onOpenNotifications,
  onOpenManageFollowing,
  activeNav = 'discover',
  onNavChange,
  currentUser,
  onLogin,
  onLogout,
  isDark = false,
  onToggleTheme,
  selectedLanguage = 'global',
  onSelectLanguage
}) => {
  const { unreadCount: unreadNotificationsCount } = useNotifications();
  const { openCommunity } = useNavigation();
  const { t } = useI18n();
  const [searchInput, setSearchInput] = useState('');
  const [showSearchPopover, setShowSearchPopover] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchToggleRef = useRef<HTMLButtonElement>(null);
  const nodeMenuRef = useRef<HTMLDivElement>(null);
  const loginDialogRef = useRef<HTMLDialogElement>(null);
  const location = useLocation();

  const [activeNodeUrl, setActiveNodeUrl] = useState(getActiveNode());
  const [nodePing, setNodePing] = useState<number | null>(null);
  const [showNodeMenu, setShowNodeMenu] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [pings, setPings] = useState<Record<string, number>>({});

  // Custom RPC addition inside Navbar
  const [customNodeInput, setCustomNodeInput] = useState('');
  const [customNodeAdding, setCustomNodeAdding] = useState(false);
  const [customNodeError, setCustomNodeError] = useState<string | null>(null);
  const [customNodeSuccess, setCustomNodeSuccess] = useState<string | null>(null);
  const [showAddNodeForm, setShowAddNodeForm] = useState(false);
  const [, setNodesListVersion] = useState(0);

  // Keychain Login Modal state
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [loginUsername, setLoginUsername] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [keychainInstalled, setKeychainInstalled] = useState(false);

  useEffect(() => {
    const handleNodeChange = () => {
      setActiveNodeUrl(getActiveNode());
      setNodesListVersion(v => v + 1);
    };
    window.addEventListener('nebulosa:node_changed', handleNodeChange);
    return () => window.removeEventListener('nebulosa:node_changed', handleNodeChange);
  }, []);

  useEffect(() => {
    const openLogin = () => setShowLoginModal(true);
    window.addEventListener('nebulosa:open-login', openLogin);
    return () => window.removeEventListener('nebulosa:open-login', openLogin);
  }, []);

  useLayoutEffect(() => {
    const dialog = loginDialogRef.current;
    if (!showLoginModal || !dialog) return;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    dialog.querySelector('input')?.focus();
    document.body.style.overflow = 'hidden';
    setKeychainInstalled(KeychainService.isInstalled());
    const interval = window.setInterval(() => setKeychainInstalled(KeychainService.isInstalled()), 2000);
    return () => {
      window.clearInterval(interval);
      dialog.close();
      document.body.style.overflow = previousOverflow;
    };
  }, [showLoginModal]);

  useEffect(() => {
    const dismissPanels = () => {
      setShowSearchPopover(false);
      setShowNodeMenu(false);
      setShowUserMenu(false);
    };
    dismissPanels();
    const desktop = window.matchMedia('(min-width: 40rem)');
    desktop.addEventListener('change', dismissPanels);
    return () => desktop.removeEventListener('change', dismissPanels);
  }, [location.key]);

  useLayoutEffect(() => {
    if (showSearchPopover) searchInputRef.current?.focus();
  }, [showSearchPopover]);

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k' || event.defaultPrevented) return;
      if (document.querySelector('dialog[open], [aria-modal="true"]')) return;
      event.preventDefault();
      setShowSearchPopover(true);
      searchInputRef.current?.focus();
    };
    document.addEventListener('keydown', onShortcut);
    return () => document.removeEventListener('keydown', onShortcut);
  }, []);

  useEffect(() => {
    let isMounted = true;
    const stop = pollWhileVisible(async () => {
      const ms = await pingNode(activeNodeUrl);
      if (isMounted) setNodePing(ms);
    }, 25000);

    return () => {
      isMounted = false;
      stop();
    };
  }, [activeNodeUrl]);

  useLayoutEffect(() => {
    if (showNodeMenu) nodeMenuRef.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')?.focus();
  }, [showNodeMenu]);

  const focusNodeTrigger = () => {
    const badge = document.getElementById('rpc-nodes-status-badge');
    const trigger = badge?.offsetWidth ? badge : document.getElementById('user-avatar-btn');
    trigger?.focus({ preventScroll: true });
  };

  useEffect(() => {
    if (!showNodeMenu && !showUserMenu && !showSearchPopover) return;
    const onOutside = (event: Event) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (showSearchPopover && !searchRef.current?.contains(target) && !searchToggleRef.current?.contains(target)) {
        setShowSearchPopover(false);
      }
      if (showNodeMenu && !nodeMenuRef.current?.contains(target)
        && !document.getElementById('rpc-nodes-status-badge')?.contains(target)) {
        setShowNodeMenu(false);
      }
      if (showUserMenu && !document.getElementById('user-menu-dropdown')?.contains(target)
        && !document.getElementById('user-avatar-btn')?.contains(target)) {
        setShowUserMenu(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.stopPropagation();
      if (showUserMenu) document.getElementById('user-avatar-btn')?.focus();
      if (showNodeMenu) focusNodeTrigger();
      if (showSearchPopover) {
        if (searchToggleRef.current?.offsetWidth) searchToggleRef.current.focus();
        else searchInputRef.current?.focus();
      }
      setShowSearchPopover(false);
      setShowNodeMenu(false);
      setShowUserMenu(false);
    };
    document.addEventListener('pointerdown', onOutside);
    document.addEventListener('focusin', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onOutside);
      document.removeEventListener('focusin', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [showNodeMenu, showUserMenu, showSearchPopover]);

  // Ping all nodes when node menu is opened
  useEffect(() => {
    let cancelled = false;
    if (showNodeMenu) {
      const nodes = getAllHiveNodes();
      nodes.forEach(n => {
        pingNode(n).then(ms => {
          if (!cancelled) setPings(prev => ({ ...prev, [n]: ms }));
        });
      });
    }
    return () => { cancelled = true; };
  }, [showNodeMenu]);

  const handleSelectNode = (node: string) => {
    setActiveNode(node);
    setActiveNodeUrl(node);
    setShowNodeMenu(false);
    focusNodeTrigger();
  };

  const handleAddCustomNode = async (e: React.FormEvent) => {
    e.preventDefault();
    setCustomNodeError(null);
    setCustomNodeSuccess(null);
    const trimmed = customNodeInput.trim().replace(/\/+$/, '');
    const urlError = getHiveNodeUrlError(trimmed);
    if (urlError) {
      setCustomNodeError(urlError);
      return;
    }
    setCustomNodeAdding(true);
    try {
      const pingMs = await pingNode(trimmed);
      if (pingMs < 0) {
        setCustomNodeError('Node unreachable or invalid Hive endpoint.');
        setCustomNodeAdding(false);
        return;
      }
      const res = addCustomHiveNode(trimmed);
      if (res.success) {
        setCustomNodeInput('');
        setCustomNodeSuccess(`Saved! Connected (${pingMs}ms)`);
        setShowAddNodeForm(false);
        setPings(prev => ({ ...prev, [trimmed]: pingMs }));
        setTimeout(() => setCustomNodeSuccess(null), 3000);
      } else {
        setCustomNodeError(res.error || 'Failed to add node.');
      }
    } catch (err: any) {
      setCustomNodeError(err.message || 'Validation error.');
    } finally {
      setCustomNodeAdding(false);
    }
  };

  const submitSearch = (input: string) => {
    const target = navbarSearchTarget(input);
    if (!target) return;
    setShowSearchPopover(false);
    if (target.kind === 'account') onOpenAccount(target.value);
    else if (target.kind === 'community') openCommunity(target.value);
    else onTagChange(target.value);
  };

  const closeLogin = () => {
    // Let the browser return focus to the opener before React unmounts the dialog.
    loginDialogRef.current?.close();
    setShowLoginModal(false);
  };

  const handleKeychainLogin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!loginUsername.trim()) {
      setLoginError('Please enter your Hive username.');
      return;
    }

    setLoginLoading(true);
    setLoginError(null);

    try {
      const result = await KeychainService.login(loginUsername.trim());
      if (result.success && result.user) {
        onLogin(result.user);
        closeLogin();
      } else {
        setLoginError(result.error || 'Keychain login rejected.');
      }
    } catch (err: any) {
      setLoginError(err.message || 'Login error occurred.');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleDemoLogin = async () => {
    if (!loginUsername.trim()) {
      setLoginError('Enter a Hive username to browse in Demo mode.');
      return;
    }
    setLoginLoading(true);
    setLoginError(null);
    try {
      const result = await KeychainService.loginDemo(loginUsername);
      if (result.success && result.user) {
        onLogin(result.user);
        closeLogin();
      } else {
        setLoginError(result.error || 'Could not start Demo mode.');
      }
    } catch (err: any) {
      setLoginError(err?.message || 'Could not start Demo mode.');
    } finally {
      setLoginLoading(false);
    }
  };

  return (
    <>
    <header 
      id="app-navbar" 
      className="relative md:sticky md:top-0 z-[100] bg-white/95 dark:bg-slate-950/95 backdrop-blur-xl border-b border-slate-200/80 dark:border-slate-800 shadow-sm transition-colors duration-200"
    >
      {/* Ambient top hairline gradient glow */}
      <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-blue-500/60 to-transparent pointer-events-none opacity-80" />

      <div className="@container/shell max-w-[1440px] mx-auto px-4 sm:px-6">
        <div className="flex items-center justify-between h-14 sm:h-16 gap-3 sm:gap-4">

          {/* Left section: Nebulosa Logo, Nav links */}
            <div className="flex shrink-0 items-center gap-2 md:gap-3 lg:gap-5">

            {/* Nebulosa Circular Brand Logo */}
            <button
              id="brand-home-btn"
              onClick={() => {
                onSortChange('hot');
                if (onNavChange) onNavChange('discover');
                else onTagChange('');
              }}
              className="flex shrink-0 items-center gap-2.5 rounded-full focus-visible:outline-2 focus-visible:outline-blue-500 group cursor-pointer"
              title={t('nav.home')}
            >
              <div className="relative">
                <img
                  src="/assets/logo-circle.svg"
                  alt="Nebulosa Logo"
                  className="w-9 h-9 rounded-full shadow-md group-hover:scale-105 group-hover:shadow-blue-500/25 transition-all duration-300 ring-1 ring-black/5 dark:ring-white/10"
                />
                <div className="absolute -inset-1 rounded-full bg-blue-500/20 blur-sm opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none" />
              </div>
              <div className="flex items-center gap-1.5 sm:@max-[44rem]/shell:hidden">
                <span className="font-black text-lg tracking-tight bg-gradient-to-r from-gray-900 via-blue-950 to-gray-800 dark:from-white dark:via-blue-200 dark:to-slate-200 bg-clip-text text-transparent group-hover:from-blue-600 group-hover:to-indigo-600 transition-all duration-300">
                  Nebulosa
                </span>
                <span className="hidden 2xl:inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-widest text-blue-600 dark:text-blue-400 bg-blue-500/10 px-1.5 py-0.5 rounded-md border border-blue-500/20">
                  <Sparkles className="w-2.5 h-2.5" />
                  Web3
                </span>
              </div>
            </button>

            {/* Primary Nav Links: Segmented Pill bar */}
            <nav className="hidden md:flex items-center gap-0.5 p-1 bg-slate-100/90 dark:bg-slate-800/70 rounded-2xl border border-slate-200/70 dark:border-slate-700/70 shrink-0">
              {[
                { id: 'feed', label: t('nav.feed'), icon: Rss, desc: t('nav.feedDesc') },
                { id: 'discover', label: t('nav.discover'), icon: Compass, desc: t('nav.discoverDesc') },
                { id: 'shorts', label: t('nav.shorts'), icon: Zap, desc: t('nav.shortsDesc') },
                { id: 'communities', label: t('nav.communities'), icon: Users, desc: t('nav.communitiesDesc') }
              ].map(tab => {
                const isActive = (tab.id === 'shorts' && (activeNav === 'shorts' || activeNav === 'waves')) || activeNav === tab.id;
                const useNeutralActive = isActive && tab.id === 'shorts';
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    id={`nav-${tab.id}-btn`}
                    onClick={() => { if (onNavChange) onNavChange(tab.id as any); }}
                    aria-label={tab.label}
                    aria-current={isActive ? 'page' : undefined}
                    title={`${tab.label}: ${tab.desc}`}
                    className={`flex items-center gap-1.5 whitespace-nowrap px-2.5 lg:px-3 py-1.5 rounded-xl border border-transparent text-xs font-semibold transition-colors duration-150 cursor-pointer ${
                      isActive
                        ? useNeutralActive
                          ? 'bg-white dark:bg-[#121829] text-slate-800 dark:text-slate-100 shadow-sm border-gray-200/70 dark:border-slate-700/70'
                          : 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm border-blue-200/80 dark:border-blue-900/70'
                        : 'text-gray-600 dark:text-slate-300 hover:text-gray-900 dark:hover:text-white hover:bg-white/60 dark:hover:bg-slate-700/50'
                    }`}
                  >
                    <Icon className={`w-3.5 h-3.5 ${isActive ? (useNeutralActive ? 'text-slate-600 dark:text-slate-300' : 'text-blue-600 dark:text-blue-400') : 'text-gray-400 dark:text-slate-400'}`} />
                    <span className="hidden @min-[78rem]/shell:inline">{tab.label}</span>
                    <span
                      aria-hidden="true"
                      className={`w-1.5 h-1.5 flex-shrink-0 rounded-full ${
                        isActive
                          ? useNeutralActive
                            ? 'bg-slate-500 dark:bg-slate-400'
                            : 'bg-blue-600 dark:bg-blue-400 shadow-xs shadow-blue-500'
                          : 'opacity-0'
                      }`}
                    />
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Right section: Network Status, Theme Toggle, Stats, Search, Write, Notifications, User */}
          <div className="flex min-w-0 flex-1 items-center justify-end gap-1 sm:gap-1.5">

            {/* Live RPC Node Latency Pill on Desktop */}
            <button
              id="rpc-nodes-status-badge"
              type="button"
              aria-expanded={showNodeMenu}
              aria-controls={showNodeMenu ? 'node-dropdown-menu' : undefined}
              aria-label={t('menu.rpcNodes')}
              onClick={() => setShowNodeMenu(open => !open)}
              className="hidden xl:flex shrink-0 items-center gap-1.5 px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700 hover:border-blue-300 dark:hover:border-blue-800 text-[11px] font-mono text-gray-600 dark:text-slate-300 transition cursor-pointer group/node"
              title="Hive RPC network status — Click to switch nodes"
            >
              <span className="relative flex h-2 w-2">
                <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${nodePing !== null && nodePing >= 0 && nodePing < 300 ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                <span className={`relative inline-flex rounded-full h-2 w-2 ${nodePing !== null && nodePing >= 0 && nodePing < 300 ? 'bg-emerald-500' : 'bg-amber-500'}`} />
              </span>
              <span className="font-semibold">{nodePing !== null && nodePing >= 0 ? `${nodePing}ms` : 'RPC'}</span>
            </button>

            {/* Dark Mode / Night Mode Toggle */}
            {onToggleTheme && (
              <button
                id="theme-toggle-btn"
                type="button"
                onClick={onToggleTheme}
                className="shrink-0 p-2 text-gray-500 hover:text-gray-900 hover:bg-slate-100 dark:text-slate-300 dark:hover:text-amber-300 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer hidden lg:flex active:scale-95"
                title={isDark ? t('theme.light') : t('theme.dark')}
                aria-label={t('theme.toggle')}
              >
                {isDark ? (
                  <Sun className="w-4 h-4 text-amber-400 animate-in zoom-in-75 duration-200 hover:rotate-45 transition-transform" />
                ) : (
                  <Moon className="w-4 h-4 text-slate-600 hover:text-slate-900 transition hover:-rotate-12" />
                )}
              </button>
            )}

            {/* RPC Node & Stats Helper icon */}
            <button
              id="help-btn"
              onClick={onOpenStats}
              className="shrink-0 p-2 text-gray-500 hover:text-gray-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800 rounded-xl transition hidden lg:flex active:scale-95"
              title="Hive Blockchain Nodes & RPC Settings (Add Custom Nodes)"
            >
              <HelpCircle className="w-4 h-4" />
            </button>

            {/* Mobile Language Selector */}
            {onSelectLanguage && (
              <div className="sm:hidden">
                <LanguageDropdown
                  id="mobile-navbar-language-dropdown"
                  selectedLanguage={selectedLanguage}
                  onSelectLanguage={onSelectLanguage}
                  iconOnly={true}
                />
              </div>
            )}

            {/* Keep one search tree and one debounced request on both breakpoints. */}
            <button
              ref={searchToggleRef}
              id="mobile-search-toggle-btn"
              type="button"
              onClick={() => setShowSearchPopover(open => !open)}
              className="grid size-11 shrink-0 place-items-center text-gray-600 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-slate-800 rounded-full sm:hidden active:scale-95"
              aria-expanded={showSearchPopover}
              aria-controls="navbar-search"
              aria-label={t('nav.search')}
            >
              <Search className="size-5" />
            </button>

            <div
              id="navbar-search"
              ref={searchRef}
              className={`absolute inset-x-0 top-full z-[70] bg-white p-2 shadow-md dark:bg-slate-900 sm:relative sm:inset-auto sm:block sm:min-w-24 sm:w-40 sm:bg-transparent sm:p-0 sm:shadow-none dark:sm:bg-transparent md:w-44 lg:w-56 xl:w-72 ${showSearchPopover ? 'block' : 'hidden'}`}
            >
              <form
                role="search"
                onSubmit={event => { event.preventDefault(); submitSearch(searchInput); }}
                className="flex items-center gap-1"
              >
                <div className="relative flex min-w-0 flex-1 items-center">
                  <Search className="pointer-events-none absolute start-3 size-4 text-slate-400" />
                  <input
                    ref={searchInputRef}
                    id="search-input"
                    type="text"
                    autoComplete="off"
                    enterKeyHint="search"
                    aria-label={t('nav.search')}
                    aria-keyshortcuts="Control+k Meta+k"
                    value={searchInput}
                    onFocus={() => setShowSearchPopover(true)}
                    onClick={() => setShowSearchPopover(true)}
                    onChange={event => {
                      setSearchInput(event.target.value);
                      setShowSearchPopover(true);
                    }}
                    placeholder={t('nav.searchPlaceholder')}
                    className={`h-11 min-w-0 w-full ps-9 sm:h-9 text-base sm:text-xs bg-gray-50/90 dark:bg-slate-800/80 border border-gray-200/80 dark:border-slate-700/80 rounded-full text-gray-800 dark:text-slate-100 placeholder-gray-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 dark:focus:border-blue-400 focus:bg-white dark:focus:bg-[#0c1222] shadow-2xs ${searchInput ? 'pe-11 sm:pe-9' : 'pe-3 @min-[68rem]/shell:pe-11'}`}
                  />
                  {!searchInput && (
                    <kbd className="hidden @min-[68rem]/shell:inline-flex absolute end-2.5 text-[10px] font-mono font-semibold text-slate-500 dark:text-slate-300 bg-slate-200/60 dark:bg-slate-700/60 px-1.5 py-0.5 rounded-md pointer-events-none">
                      ⌘K
                    </kbd>
                  )}
                  {searchInput && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchInput('');
                        searchInputRef.current?.focus();
                      }}
                      aria-label={t('mobile.clearFilter')}
                      className="absolute end-0 grid size-11 place-items-center rounded-full sm:size-9 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                    >
                      <X className="size-4" />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowSearchPopover(false);
                    searchToggleRef.current?.focus();
                  }}
                  className="grid size-11 shrink-0 place-items-center rounded-full text-slate-500 dark:text-slate-300 sm:hidden"
                  aria-label={t('mobile.close')}
                >
                  <ChevronDown className="size-5 rotate-180" />
                </button>
              </form>

              <SearchPreviewPopover
                query={searchInput}
                isOpen={showSearchPopover}
                onClose={() => setShowSearchPopover(false)}
                onSelectCreator={onOpenAccount}
                onSelectCommunity={openCommunity}
                onSelectTag={onTagChange}
                onSubmitFullSearch={submitSearch}
              />
            </div>

            {/* Write Button with Gradient & Shimmer */}
            <button
              id="write-btn"
              onClick={() => onOpenWrite?.()}
              title={t('nav.writeTitle')}
              className="hidden sm:flex shrink-0 items-center gap-1.5 whitespace-nowrap bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs px-3 sm:px-3.5 py-2 rounded-xl shadow-sm hover:shadow-md active:scale-[0.98] transition cursor-pointer relative overflow-hidden group/write"
            >
              <div className="absolute inset-0 -translate-x-full group-hover/write:translate-x-full transition-transform duration-700 bg-gradient-to-r from-transparent via-white/20 to-transparent pointer-events-none" />
              <Edit3 className="w-3.5 h-3.5 group-hover/write:rotate-12 transition-transform duration-200" />
                  <span className="hidden @min-[63rem]/shell:inline">{t('nav.write')}</span>
            </button>

            {/* Quick Notifications Bell Button */}
            {currentUser && onOpenNotifications && (
              <button
                id="notifications-btn"
                onClick={onOpenNotifications}
                title={unreadNotificationsCount > 0 ? t('nav.unread', { count: unreadNotificationsCount }) : t('nav.notifications')}
                className={`hidden sm:flex shrink-0 relative p-2 rounded-full border transition-all duration-200 cursor-pointer items-center justify-center active:scale-95 group/bell ${
                  unreadNotificationsCount > 0
                    ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 border-rose-300 dark:border-rose-700 ring-2 ring-rose-400/20 shadow-xs'
                    : 'bg-white/80 dark:bg-slate-900/80 text-gray-600 dark:text-slate-300 border-gray-200/80 dark:border-slate-800 hover:border-blue-300 hover:text-blue-600'
                }`}
              >
                <Bell className={`w-4 h-4 transition-transform duration-200 ${unreadNotificationsCount > 0 ? 'animate-bounce' : 'group-hover/bell:rotate-12'}`} />
                {unreadNotificationsCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] px-1 items-center justify-center rounded-full bg-rose-500 text-[9px] font-black text-white border-2 border-white dark:border-slate-900 shadow-xs">
                    {unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}
                  </span>
                )}
              </button>
            )}

            {/* Keychain Login Button (Logged out) OR User Profile Avatar (Logged in) */}
            {!currentUser ? (
              <>
              <button
                id="keychain-login-btn"
                onClick={() => setShowLoginModal(true)}
                title={t('nav.loginTitle')}
                className="hidden sm:flex shrink-0 items-center gap-2 whitespace-nowrap px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm hover:shadow-md active:scale-[0.98] transition cursor-pointer group/login"
              >
                <Key className="w-3.5 h-3.5 group-hover/login:rotate-12 transition-transform duration-200" />
                <span className="hidden @min-[63rem]/shell:inline">{t('nav.login')}</span>
              </button>
              <UiLanguageButton />
              <div className="relative hidden shrink-0 sm:block">
                <button
                  id="user-avatar-btn"
                  type="button"
                  aria-label="NSFW"
                  aria-expanded={showUserMenu}
                  aria-controls={showUserMenu ? 'user-menu-dropdown' : undefined}
                  onClick={() => setShowUserMenu((open) => !open)}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  NSFW <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
                {showUserMenu && (
                  <div id="user-menu-dropdown" className="absolute end-0 z-50 mt-2 w-56 rounded-xl border border-slate-200 bg-white p-2 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                    <NsfwPreference />
                  </div>
                )}
              </div>
              </>
            ) : (
              <div className="relative hidden shrink-0 sm:block">
                <button
                  id="user-avatar-btn"
                  type="button"
                  aria-expanded={showUserMenu}
                  aria-controls={showUserMenu ? 'user-menu-dropdown' : undefined}
                  onClick={() => setShowUserMenu(!showUserMenu)}
                  title={`Signed in as @${currentUser.username}${unreadNotificationsCount > 0 ? ` (${unreadNotificationsCount} unread notifications)` : ''}`}
                  className={`flex items-center gap-2 p-1 pe-2.5 rounded-xl border transition focus:outline-none cursor-pointer active:scale-[0.98] shadow-sm group/userbtn ${
                    unreadNotificationsCount > 0
                      ? 'border-rose-300 dark:border-rose-700 bg-rose-50/70 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 ring-2 ring-rose-400/30'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-blue-300 dark:hover:border-blue-800 hover:shadow-sm'
                  }`}
                >
                  <div className="relative">
                    <img
                      src={getProxiedHiveAvatarUrl(currentUser.avatar, currentUser.username, 'small')}
                      alt={currentUser.username}
                      referrerPolicy="no-referrer"
                      className={`w-7 h-7 object-cover rounded-full border shadow-2xs ${
                        unreadNotificationsCount > 0 ? 'border-rose-300 ring-1 ring-rose-400' : 'border-gray-100 dark:border-slate-700 ring-1 ring-black/5'
                      }`}
                      onError={(event) => handleImageFallback(event, getHiveAvatarUrl(currentUser.username, 'small'))}
                    />
                    {unreadNotificationsCount > 0 ? (
                      <span className="absolute -top-1 -right-1 flex h-3 w-3">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-3 w-3 bg-rose-500 border border-white dark:border-slate-900"></span>
                      </span>
                    ) : (
                      <span className="absolute bottom-0 right-0 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900" />
                    )}
                  </div>
                  <span className={`text-xs font-bold hidden @min-[53rem]/shell:inline max-w-[100px] truncate ${
                    unreadNotificationsCount > 0 ? 'text-rose-700 dark:text-rose-300 font-extrabold' : 'text-gray-800 dark:text-slate-200'
                  }`}>
                    @{currentUser.username}
                  </span>
                  {unreadNotificationsCount > 0 && (
                    <span className="text-[10px] font-black bg-rose-500 text-white px-1.5 py-0.2 rounded-full hidden sm:inline shadow-xs">
                      {unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}
                    </span>
                  )}
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${showUserMenu ? 'rotate-180 text-blue-500' : unreadNotificationsCount > 0 ? 'text-rose-500' : 'text-gray-400'}`} />
                </button>

                {showUserMenu && (
                  <DesktopAccountMenu
                    user={currentUser}
                    unreadCount={unreadNotificationsCount}
                    nodePing={nodePing !== null && nodePing >= 0 ? nodePing : null}
                    isDark={isDark}
                    onClose={() => setShowUserMenu(false)}
                    onOpenProfile={() => onOpenAccount(currentUser.username)}
                    onOpenCommunities={onOpenCommunities}
                    onOpenManageCommunities={onOpenManageCommunities || onOpenCommunities}
                    onOpenManageFollowing={onOpenManageFollowing}
                    onOpenNotifications={onOpenNotifications}
                    onOpenNodes={() => setShowNodeMenu(true)}
                    onOpenStats={onOpenStats}
                    onToggleTheme={onToggleTheme}
                    onLogout={onLogout}
                  />
                )}
              </div>
            )}

            {/* Node Switcher Menu */}
            {showNodeMenu && (
              <div
                id="node-dropdown-menu"
                ref={nodeMenuRef}
                role="group"
                aria-label={t('menu.rpcNodes')}
                className="absolute end-4 top-full mt-2.5 w-84 max-w-[calc(100vw-2rem)] max-h-[calc(100dvh-6rem)] overflow-y-auto overscroll-contain bg-white/95 dark:bg-[#0c1222]/95 backdrop-blur-2xl border border-gray-100 dark:border-slate-800/90 rounded-3xl shadow-[0_20px_60px_-15px_rgba(0,0,0,0.2)] dark:shadow-[0_25px_60px_-15px_rgba(0,0,0,0.6)] p-3 z-50 text-gray-800 dark:text-slate-200 animate-in fade-in zoom-in-95 duration-150 ring-1 ring-black/5 dark:ring-white/5"
              >
                {/* Top hairline gradient */}
                <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-teal-500 via-blue-500 to-indigo-500 pointer-events-none" />

                <div className="px-2.5 py-2 border-b border-gray-100 dark:border-slate-800/80 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-bold text-gray-900 dark:text-white">Hive RPC Nodes</p>
                    <p className="text-[10px] text-gray-500 dark:text-slate-400">Direct Client-Side Connection & Cache</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {nodePing !== null && nodePing >= 0 && (
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 font-semibold">
                        {nodePing}ms
                      </span>
                    )}
                    <Wifi className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  </div>
                </div>

                {customNodeSuccess && (
                  <div className="my-2 p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">
                    {customNodeSuccess}
                  </div>
                )}

                <div className="py-2 space-y-1 max-h-56 overflow-y-auto pr-0.5">
                  {getAllHiveNodes().map((node) => {
                    const isActive = node === activeNodeUrl;
                    const isCustom = getCustomHiveNodes().includes(node);
                    const ping = pings[node];

                    return (
                      <div
                        key={node}
                        className={`flex items-center rounded-xl text-xs transition group ${
                          isActive
                            ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-medium'
                            : 'text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        <button
                          type="button"
                          aria-pressed={isActive}
                          onClick={() => handleSelectNode(node)}
                          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-xl px-2.5 py-2 text-start focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500"
                        >
                          <span className="flex-1 truncate font-mono text-[11px]">{node.replace(/^https?:\/\//, '')}</span>
                          {isCustom && <span className="text-[9px] uppercase px-1 rounded font-mono font-bold bg-purple-500/20 text-purple-400">Custom</span>}
                          {ping !== undefined && (
                            <span className={`text-[10px] font-mono ${
                              ping < 0 || ping >= 800 ? 'text-rose-500' : ping < 300 ? 'text-emerald-500' : 'text-amber-500'
                            }`}>
                              {ping < 0 ? 'Offline' : `${ping}ms`}
                            </span>
                          )}
                          {isActive && <Check className="size-3.5 text-blue-600 dark:text-blue-400" />}
                        </button>
                        {isCustom && (
                          <button
                            type="button"
                            onClick={() => removeCustomHiveNode(node)}
                            className="grid size-9 place-items-center rounded-lg text-gray-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                            aria-label={`Remove ${node} from cache`}
                            title="Remove custom node from cache"
                          >
                            <Trash2 className="size-3.5 text-rose-500" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Inline Add Custom RPC Node Form */}
                <div className="pt-2 border-t border-gray-100 dark:border-slate-800 space-y-2">
                  {!showAddNodeForm ? (
                    <button
                      type="button"
                      onClick={() => setShowAddNodeForm(true)}
                      className="w-full text-left py-1.5 px-2.5 rounded-xl text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition cursor-pointer flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Custom RPC Node</span>
                    </button>
                  ) : (
                    <form onSubmit={handleAddCustomNode} className="space-y-2 p-2 rounded-xl bg-gray-50 dark:bg-slate-800/80 border border-gray-200 dark:border-slate-700">
                      <div className="flex items-center justify-between text-[11px] font-bold text-gray-700 dark:text-slate-300">
                        <label htmlFor="new-rpc-node">New Hive RPC Node URL</label>
                        <button
                          type="button"
                          onClick={() => { setShowAddNodeForm(false); setCustomNodeError(null); }}
                          aria-label={t('mobile.close')}
                          className="text-gray-400 hover:text-gray-600 dark:hover:text-slate-200"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <input
                        id="new-rpc-node"
                        type="url"
                        value={customNodeInput}
                        onChange={(e) => setCustomNodeInput(e.target.value)}
                        placeholder="https://rpc.ausbit.dev"
                        className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-lg text-gray-800 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-blue-500"
                        autoFocus
                      />
                      {customNodeError && (
                        <p className="text-[11px] text-rose-600 dark:text-rose-400 leading-tight">
                          {customNodeError}
                        </p>
                      )}
                      <div className="flex items-center gap-2 justify-end pt-1">
                        <button
                          type="button"
                          onClick={() => { setShowAddNodeForm(false); setCustomNodeError(null); }}
                          className="px-2.5 py-1 text-xs text-gray-600 dark:text-slate-400 hover:bg-gray-200/60 dark:hover:bg-slate-700 rounded-lg transition"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={customNodeAdding || !customNodeInput.trim()}
                          className="px-3 py-1 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition disabled:opacity-50 flex items-center gap-1 shadow-xs cursor-pointer"
                        >
                          {customNodeAdding ? (
                            <>
                              <Loader2 className="w-3 h-3 animate-spin" />
                              Testing...
                            </>
                          ) : (
                            'Save Node'
                          )}
                        </button>
                      </div>
                    </form>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setShowNodeMenu(false);
                      onOpenStats();
                    }}
                    className="w-full text-center py-1.5 px-2 rounded-xl text-xs font-semibold text-gray-600 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-gray-50 dark:hover:bg-slate-800 transition cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    <span>Blockchain Stats & RPC Details</span>
                  </button>
                </div>
              </div>
            )}

          </div>

        </div>

      </div>
    </header>
    {showLoginModal && (
      <dialog
        ref={loginDialogRef}
        aria-labelledby="login-modal-title"
        className="fixed inset-0 m-0 w-full max-w-none h-dvh max-h-none bg-transparent backdrop:bg-slate-950/55 backdrop:backdrop-blur-sm open:flex items-start sm:items-center justify-center p-3 sm:p-4 overflow-y-auto overscroll-contain"
        onKeyDown={event => {
          if (event.key === 'Escape') event.stopPropagation();
        }}
        onCancel={event => {
          event.preventDefault();
          closeLogin();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) closeLogin();
        }}
      >
        <div
          className="mt-4 sm:mt-0 my-auto bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 w-full max-w-md border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 text-gray-900 dark:text-slate-100"
        >

          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-100 dark:border-blue-900/60 text-blue-600 dark:text-blue-300">
                <Key className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h3 id="login-modal-title" className="font-bold text-base text-gray-900 dark:text-white">{t('login.title')}</h3>
                <p className="text-xs text-gray-500 dark:text-slate-400">{t('login.subtitle')}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={closeLogin}
              className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-slate-100 dark:hover:text-slate-200 dark:hover:bg-slate-800 rounded-xl transition"
              aria-label={t('login.close')}
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Keychain Extension Detection Indicator */}
          <div className={`p-3 rounded-xl text-xs flex items-start gap-2.5 border ${keychainInstalled
            ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200/80 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300'
            : 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200/80 dark:border-amber-800/60 text-amber-800 dark:text-amber-300'
            }`}>
            <ShieldCheck className="w-4 h-4 flex-shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              {keychainInstalled
                ? t('login.keychainReady')
                : t('login.keychainMissing')}
            </span>
          </div>

          {loginError && (
            <div role="alert" className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-700 dark:text-rose-300 font-medium">
              {loginError}
            </div>
          )}

          <form onSubmit={handleKeychainLogin} className="space-y-3.5">
            <div>
              <label htmlFor="login-hive-username" className="text-xs font-semibold text-gray-700 dark:text-slate-300 block mb-1.5">
                {t('login.account')}
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 dark:text-slate-500 text-sm font-bold">@</span>
                <input
                  id="login-hive-username"
                  type="text"
                  autoComplete="username"
                  value={loginUsername}
                  onChange={(e) => setLoginUsername(e.target.value.toLowerCase().replace(/[^a-z0-9.-]/g, ''))}
                  placeholder="your-account"
                  className="w-full pl-8 pr-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-medium text-gray-900 dark:text-slate-100 placeholder-gray-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:bg-white dark:focus:bg-slate-800"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] text-gray-500 dark:text-slate-400">{t('login.tryDemo')}</span>
              {['ecency', 'good-karma'].map(acc => (
                <button
                  key={acc}
                  type="button"
                  onClick={() => setLoginUsername(acc)}
                  className="text-[11px] font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40 px-2.5 py-1 rounded-lg transition border border-blue-200/70 dark:border-blue-900/60"
                >
                  @{acc}
                </button>
              ))}
            </div>

            <div className="space-y-2">
              <button
                type="submit"
                disabled={loginLoading || !loginUsername.trim()}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-xs shadow-sm transition"
              >
                <Key className="w-3.5 h-3.5" aria-hidden="true" />
                {loginLoading ? t('login.signing') : t('login.withKeychain')}
              </button>
              {!keychainInstalled && (
                <a
                  href="https://hive-keychain.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block text-center text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-blue-700 dark:hover:text-blue-300 transition"
                >
                  {t('login.getKeychain')}
                </a>
              )}
            </div>
          </form>

          <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-2.5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-gray-800 dark:text-slate-100">{t('login.browseWithout')}</p>
                <p className="text-[11px] text-gray-500 dark:text-slate-400 mt-0.5">{t('login.demoHint')}</p>
              </div>
              <span className="shrink-0 rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300">{t('login.readOnly')}</span>
            </div>
            <button
              type="button"
              onClick={handleDemoLogin}
              disabled={loginLoading || !loginUsername.trim()}
              className="w-full px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition"
            >
              {loginLoading ? t('login.checking') : t('login.demo')}
            </button>
          </div>

        </div>
      </dialog>
    )}
    </>
  );
};
