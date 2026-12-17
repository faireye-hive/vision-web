import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, UserPlus } from 'lucide-react';
import { getHiveAvatarUrl, type HivePost } from '../services/hiveApi';
import { KeychainService, type CurrentUser } from '../services/keychain';
import { useContentFilter } from '../context/ContentFilterContext';
import { useI18n } from '../i18n/I18nContext';
import { requestLogin } from '../utils/authEvents';
import { handleImageFallback } from '../utils/imageFallback';
import {
  candidateUsername,
  candidatesFromPosts,
  eligibleFollowCandidates,
  EMPTY_FOLLOW_ROTATION,
  loadFollowCandidatePool,
  loadFollowExclusions,
  nextFollowRotation,
  type FollowCandidate,
  type FollowExclusions,
} from '../services/followSuggestions';

interface RecommendedUsersCardProps {
  currentUser: CurrentUser | null;
  feedPosts: readonly HivePost[];
  onSelectAuthor: (author: string) => void;
  followingUsers: readonly string[];
  onFollowChange: (targetUser: string) => void;
}

const CURATED_CREATORS = [
  'good-karma', 'ecency', 'arcange', 'blocktrades', 'leofinance', 'acidyo',
  'tarazkp', 'taskmaster4450', 'aliento', 'galenkp', 'khaleelkazi', 'theycallmedan',
].map(username => ({ username, curated: true }));

const LABELS = {
  en: { title: 'Who to follow', more: 'Show more creators', loading: 'Finding creators…', checking: 'Checking who you already follow…', retry: 'Retry suggestions',
    noMore: 'No other creators available right now.', unavailable: 'Could not check your following list.',
    popular: 'Active on Hive', curated: 'Hive suggestion', follow: 'Follow', failure: 'Follow was not completed in Hive Keychain.' },
  pt: { title: 'Quem seguir', more: 'Mostrar outros criadores', loading: 'Buscando criadores…', checking: 'Verificando quem você já segue…', retry: 'Tentar novamente',
    noMore: 'Não há outros criadores disponíveis agora.', unavailable: 'Não consegui verificar quem você já segue.',
    popular: 'Ativo na Hive', curated: 'Sugestão da Hive', follow: 'Seguir', failure: 'Não foi possível seguir pelo Hive Keychain.' },
  es: { title: 'A quién seguir', more: 'Mostrar otros creadores', loading: 'Buscando creadores…', checking: 'Comprobando a quién sigues…', retry: 'Volver a intentar',
    noMore: 'No hay otros creadores disponibles ahora.', unavailable: 'No se pudo comprobar a quién sigues.',
    popular: 'Activo en Hive', curated: 'Sugerencia de Hive', follow: 'Seguir', failure: 'No se pudo seguir con Hive Keychain.' },
} as const;

export function RecommendedUsersCard(props: RecommendedUsersCardProps) {
  // Changing accounts must not reuse the previous account's in-flight checks.
  return <Suggestions key={candidateUsername(props.currentUser?.username) || 'visitor'} {...props} />;
}

function Suggestions({ currentUser, feedPosts, onSelectAuthor, followingUsers, onFollowChange }: RecommendedUsersCardProps) {
  const { locale } = useI18n();
  const copy = locale === 'pt' || locale === 'es' ? LABELS[locale] : LABELS.en;
  const { isAuthorHidden, nsfwCommunities, showNsfw } = useContentFilter();
  const observer = candidateUsername(currentUser?.username);
  const containerRef = useRef<HTMLElement>(null);
  const alive = useRef(true);
  const busy = useRef(false);
  const followingInFlight = useRef(new Set<string>());
  const [nearViewport, setNearViewport] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failedExclusions, setFailedExclusions] = useState(false);
  const [remotePool, setRemotePool] = useState<FollowCandidate[] | null>(null);
  const [remoteFollowing, setRemoteFollowing] = useState<FollowExclusions | null>(null);
  const [confirmed, setConfirmed] = useState<string[]>([]);
  const [pending, setPending] = useState<string[]>([]);
  const [actionError, setActionError] = useState('');
  const [noneNew, setNoneNew] = useState(false);
  const [rotation, setRotation] = useState(EMPTY_FOLLOW_ROTATION);
  const [seed] = useState(() => `${observer || 'guest'}/${new Date().toISOString().slice(0, 10)}`);
  const feedCandidates = useMemo(() => candidatesFromPosts(feedPosts), [feedPosts]);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  // The rail is CSS-hidden on small screens. Don't load a hidden widget.
  useEffect(() => {
    if (nearViewport || !containerRef.current) return;
    if (typeof IntersectionObserver === 'undefined') {
      setNearViewport(true);
      return;
    }
    const intersection = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      intersection.disconnect();
      setNearViewport(true);
    }, { rootMargin: '144px' });
    intersection.observe(containerRef.current);
    return () => intersection.disconnect();
  }, [nearViewport]);

  useEffect(() => {
    if (!nearViewport) return;
    let active = true;
    void loadFollowCandidatePool().then(rows => { if (active) setRemotePool(rows); })
      .catch(() => { if (active) setRemotePool([]); });
    return () => { active = false; };
  }, [nearViewport]);

  const checkFollowing = useCallback(async (forceRefresh = false) => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    setFailedExclusions(false);
    try {
      const names = await loadFollowExclusions(observer, forceRefresh);
      if (alive.current) setRemoteFollowing(names);
    } catch {
      if (alive.current) {
        setRemoteFollowing(null);
        setFailedExclusions(true);
      }
    } finally {
      busy.current = false;
      if (alive.current) setLoading(false);
    }
  }, [observer]);

  useEffect(() => {
    if (nearViewport) void checkFollowing();
  }, [nearViewport, checkFollowing]);

  const makeEligible = useCallback((pool: readonly FollowCandidate[] | null) => {
    if (pool === null || remoteFollowing === null) return [];
    const publicCandidates = [...feedCandidates, ...pool]
      .filter(row => showNsfw || !row.community || !nsfwCommunities?.has(row.community));
    const verifiedThrough = remoteFollowing.verifiedThrough;
    return eligibleFollowCandidates(publicCandidates, CURATED_CREATORS, observer,
      [...remoteFollowing.names, ...followingUsers, ...confirmed], name =>
        (verifiedThrough !== undefined && name > verifiedThrough) || isAuthorHidden(name));
  }, [observer, remoteFollowing, followingUsers, confirmed, isAuthorHidden, nsfwCommunities, showNsfw, feedCandidates]);

  const eligible = useMemo(() => makeEligible(remotePool), [makeEligible, remotePool]);
  const visible = useMemo(() => nextFollowRotation(eligible, rotation, seed), [eligible, rotation, seed]);
  const eligibleByName = new Map(eligible.map(entry => [entry.username, entry]));

  useEffect(() => {
    if (eligible.length > 0) setRotation(visible);
  }, [visible, eligible.length]);

  const rotate = async () => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    setNoneNew(false);
    try {
      const pool = await loadFollowCandidatePool(eligible.length <= visible.current.length).catch(() => remotePool ?? []);
      if (!alive.current) return;
      const nextEligible = makeEligible(pool);
      const displayed = new Set(visible.current);
      if (!nextEligible.some(row => !displayed.has(row.username))) {
        setNoneNew(true);
        return;
      }
      setRemotePool(pool);
      setRotation(previous => nextFollowRotation(nextEligible, previous, seed, true));
    } finally {
      busy.current = false;
      if (alive.current) setLoading(false);
    }
  };

  const follow = async (username: string) => {
    if (!currentUser || currentUser.isDemo) {
      requestLogin();
      return;
    }
    if (followingInFlight.current.has(username)) return;
    followingInFlight.current.add(username);
    setPending(previous => [...previous, username]);
    setActionError('');
    try {
      const response = await KeychainService.followUser(currentUser.username, username);
      if (!alive.current) return;
      if (!response.success) {
        setActionError(copy.failure);
        return;
      }
      setConfirmed(previous => [...previous, username]);
      onFollowChange(username);
    } catch {
      if (alive.current) setActionError(copy.failure);
    } finally {
      followingInFlight.current.delete(username);
      if (alive.current) setPending(previous => previous.filter(name => name !== username));
    }
  };

  return (
    <section id="recommended-users-card" ref={containerRef} aria-label={copy.title}
      className="rounded-2xl border border-gray-100/70 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900 dark:shadow-none">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-bold text-gray-900 dark:text-white">
          <UserPlus className="h-4 w-4 text-blue-600 dark:text-blue-300" aria-hidden="true" />
          {copy.title}
        </h3>
        {failedExclusions ? (
          <button type="button" onClick={() => void checkFollowing(true)} className="text-xs font-semibold text-blue-700 dark:text-blue-300">
            {copy.retry}
          </button>
        ) : (
          <button type="button" onClick={() => void rotate()} disabled={loading || remoteFollowing === null || remotePool === null}
            title={copy.more} aria-label={copy.more}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        )}
      </div>
      {failedExclusions ? <p role="status" className="text-xs text-slate-500 dark:text-slate-300">{copy.unavailable}</p>
        : remoteFollowing === null || remotePool === null ? <p role="status" className="text-xs text-slate-500 dark:text-slate-300">
          {remoteFollowing === null && observer ? copy.checking : copy.loading}
        </p> : !visible.current.length ? <p role="status" className="text-xs text-slate-500 dark:text-slate-300">{copy.noMore}</p> : null}
      <ul className="space-y-1" aria-busy={loading}>
        {visible.current.map(username => {
          const user = eligibleByName.get(username)!;
          return (
            <li key={username} className="flex items-center justify-between gap-2 rounded-xl p-1 hover:bg-slate-50 dark:hover:bg-slate-800/70">
              <button type="button" onClick={() => onSelectAuthor(username)}
                className="flex min-w-0 items-center gap-2 rounded-lg text-start focus-visible:ring-2 focus-visible:ring-blue-500">
                <img src={getHiveAvatarUrl(username, 'small')} alt="" width={36} height={36} loading="lazy"
                  className="h-9 w-9 shrink-0 rounded-full bg-slate-100 object-cover dark:bg-slate-800" onError={handleImageFallback} />
                <span className="min-w-0">
                  <span className="block truncate text-xs font-semibold text-slate-900 dark:text-slate-100">@{username}</span>
                  <span className="block truncate text-[11px] text-slate-500 dark:text-slate-300">
                    {user.label || (user.curated ? copy.curated : copy.popular)}
                  </span>
                </span>
              </button>
              <button type="button" onClick={() => void follow(username)} disabled={pending.includes(username)} title={`${copy.follow} @${username}`}
                aria-label={`${copy.follow} @${username}`}
                className="shrink-0 rounded-full bg-blue-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-800 focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-60">
                {pending.includes(username) ? '…' : copy.follow}
              </button>
            </li>
          );
        })}
      </ul>
      {noneNew && !!visible.current.length && <p role="status" className="mt-2 text-xs text-slate-500 dark:text-slate-300">{copy.noMore}</p>}
      {actionError && <p role="alert" className="mt-2 text-xs text-rose-700 dark:text-rose-300">{actionError}</p>}
    </section>
  );
}
