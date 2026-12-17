import { NsfwGate, usePostNsfw } from './NsfwGate';
import { useI18n } from '../i18n/I18nContext';
import { BlacklistFlair } from './BlacklistFlair';
import { filterCommentTree } from '../utils/contentVisibility';
import { makePublishedShortReply, mergePublishedShortReplies } from '../utils/shortsReplies';
import { useAuth } from '../context/AuthContext';
import React, { useState, useEffect, useMemo, useCallback, useId, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Heart,
  MessageCircle,
  Share2,
  ExternalLink,
  Send,
  Check,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  CornerDownRight,
  RefreshCw,
  AlertCircle,
  MoreHorizontal,
  UserX,
  Copy,
  Languages,
  Loader2
} from 'lucide-react';
import { HivePost, getHiveAvatarUrl, getDiscussion, IncompleteDiscussionError } from '../services/hiveApi';
import { CurrentUser, KeychainService } from '../services/keychain';
import { markdownToSafeHtml } from '../utils/sanitize';
import {
  cleanSnapBody,
  buildCommentTree,
  ThreadCommentNode,
  truncateSnapText
} from '../services/shortsApi';
import { SnapContent } from './SnapContent';
import { VoteWeightDialog } from './VoteWeightDialog';
import { translateMarkdown } from '../services/translationService';
import { ShortTranslatorDropdown } from './ShortTranslatorDropdown';
import { SnapCommentCount } from './SnapCommentCount';
import { formatSnapComments } from '../i18n/snapComments';
import './ShortDetailView.css';

type ReplyIdentity = Pick<HivePost, 'author' | 'permlink'>;
const INLINE_REPLY_DEPTH = 2;

interface ShortDetailViewProps {
  snap: HivePost;
  initialDiscussionMap?: Record<string, HivePost>;
  onUpdateDiscussionMap?: (map: Record<string, HivePost>) => void;
  recentReplies: HivePost[];
  onReplyPublished: (reply: HivePost) => void;
  currentUser: CurrentUser | null;
  onBack: () => void;
  onSelectAuthor: (author: string) => void;
  onSelectTag?: (tag: string) => void;
  onRequireLogin?: () => void;
  onMuteAuthor?: (author: string) => void;
  blockedAuthors?: string[];
}

export const ShortDetailView: React.FC<ShortDetailViewProps> = ({
  snap,
  initialDiscussionMap = {},
  onUpdateDiscussionMap,
  recentReplies,
  onReplyPublished,
  currentUser,
  onBack,
  onSelectAuthor,
  onSelectTag,
  onRequireLogin,
  onMuteAuthor,
  blockedAuthors = []
}) => {
  const { isMuted, mutedUsersLoading } = useAuth();
  const { locale, t } = useI18n();
  const [freshDiscussion, setFreshDiscussion] = useState<Record<string, HivePost>>({});
  const discussionMap = useMemo(() => mergePublishedShortReplies(
    { ...initialDiscussionMap, ...freshDiscussion }, recentReplies, currentUser?.username
  ), [initialDiscussionMap, freshDiscussion, recentReplies, currentUser?.username]);
  const snapKey = `${snap.author}/${snap.permlink}`;
  const primary = usePostNsfw(snap);
  const refreshed = usePostNsfw(discussionMap[snapKey]);
  const parent = usePostNsfw(discussionMap[`${snap.parent_author}/${snap.parent_permlink}`]);
  const root = usePostNsfw(discussionMap[`${snap.root_author}/${snap.root_permlink}`]);
  const sensitive = primary.sensitive || refreshed.sensitive || parent.sensitive || root.sensitive;
  const pending = primary.pending || refreshed.pending || parent.pending || root.pending;
  const [isRefreshing, setIsRefreshing] = useState(true);
  const [discussionError, setDiscussionError] = useState('');
  const request = useRef(0);
  const active = useRef(false);
  const publishLock = useRef(false);

  // Upvote state for main snap
  const [upvoted, setUpvoted] = useState(false);
  const [voteOpen, setVoteOpen] = useState(false);
  const [copyNotice, setCopyNotice] = useState('');
  const copyNoticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Main reply composer state (docked bottom bar)
  const [isComposerExpanded, setIsComposerExpanded] = useState(false);
  const [mainReplyText, setMainReplyText] = useState('');
  const [mainReplying, setMainReplying] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [replyNotice, setReplyNotice] = useState('');

  const titleId = useId();
  const discussionId = useId();
  const composerId = useId();
  const discussionHeading = useRef<HTMLHeadingElement>(null);
  const composerTrigger = useRef<HTMLButtonElement>(null);
  const restoreComposerFocus = useRef(false);

  const closeComposer = () => {
    restoreComposerFocus.current = true;
    setReplyError(null);
    setIsComposerExpanded(false);
  };

  useEffect(() => {
    if (!isComposerExpanded && restoreComposerFocus.current && composerTrigger.current) {
      restoreComposerFocus.current = false;
      composerTrigger.current.focus({ preventScroll: true });
    }
  }, [isComposerExpanded]);

  useEffect(() => () => clearTimeout(copyNoticeTimer.current), []);

  const handleJumpToDiscussion = (event: React.MouseEvent<HTMLAnchorElement>) => {
    const heading = discussionHeading.current;
    if (!heading) return;
    event.preventDefault();
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'start' });
  };

  // Short detail translation state (free, markdown-preserved)
  const [activeTranslationLang, setActiveTranslationLang] = useState<string | null>(null);
  const [translatedBody, setTranslatedBody] = useState<string | null>(null);
  const [isTranslating, setIsTranslating] = useState<boolean>(false);

  useEffect(() => {
    setActiveTranslationLang(null);
    setTranslatedBody(null);
    setIsTranslating(false);
  }, [snap.author, snap.permlink]);

  const handleTranslateShort = async (langCode: string) => {
    if (!snap.body || isTranslating) return;
    setIsTranslating(true);
    try {
      const translated = await translateMarkdown(snap.body, langCode);
      setTranslatedBody(translated);
      setActiveTranslationLang(langCode);
    } catch (err) {
      console.error('Failed to translate short in detail:', err);
    } finally {
      setIsTranslating(false);
    }
  };

  const handleResetOriginalShort = () => {
    setActiveTranslationLang(null);
    setTranslatedBody(null);
  };

  // Opening the detail loads the active thread without relying on the feed's
  // shallow snapshot. Do not poll; refresh once after submission and on retry.
  const expectedChildren = Number(snap.children) || 0;
  const fetchFreshDiscussion = useCallback(async (expectedReply?: ReplyIdentity) => {
    if (!active.current) return;
    const id = ++request.current;
    setIsRefreshing(true);
    setDiscussionError('');
    try {
      const rows = await getDiscussion(snap.author, snap.permlink, true, {
        expectedChildren, expectedReply,
      });
      if (!active.current || id !== request.current) return;
      setFreshDiscussion(previous => ({ ...previous, ...rows }));
      onUpdateDiscussionMap?.(rows);
    } catch (error) {
      if (!active.current || id !== request.current) return;
      if (error instanceof IncompleteDiscussionError) {
        setFreshDiscussion(previous => ({ ...previous, ...error.partial }));
        setDiscussionError('Some replies are not available yet.');
      } else {
        setDiscussionError('Could not load replies.');
      }
    } finally {
      if (active.current && id === request.current) setIsRefreshing(false);
    }
  }, [snap.author, snap.permlink, expectedChildren, onUpdateDiscussionMap]);

  useEffect(() => {
    active.current = true;
    void fetchFreshDiscussion();
    return () => { active.current = false; request.current++; };
  }, [fetchFreshDiscussion]);

  const navigate = useNavigate();

  // Reset local interactive state and scroll to top when changing snaps
  useEffect(() => {
    setUpvoted(false);
    setIsComposerExpanded(false);
    setMainReplyText('');
    setReplyError(null);

    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [snap.author, snap.permlink]);

  // Is this snap a reply to another parent Snap?
  const isReplySnap = Boolean(
    snap.parent_author &&
    snap.parent_author !== 'peak.snaps' &&
    snap.parent_permlink
  );

  const handleOpenCommentAsSnap = useCallback((targetComment: HivePost) => {
    navigate(`/shorts/@${targetComment.author}/${targetComment.permlink}`, {
      state: { snap: targetComment }
    });
  }, [navigate]);

  const handleBackNavigation = useCallback(() => {
    // If this snap is a reply to another parent Snap, return directly to the parent Snap!
    if (isReplySnap && snap.parent_author && snap.parent_permlink) {
      const parentKey = `${snap.parent_author}/${snap.parent_permlink}`;
      const parentPost = discussionMap[parentKey];
      navigate(`/shorts/@${snap.parent_author}/${snap.parent_permlink}`, {
        state: parentPost ? { snap: parentPost } : undefined
      });
      return;
    }

    // Otherwise, this is a top-level Snap -> return directly to the Shorts feed
    onBack();
  }, [isReplySnap, snap.parent_author, snap.parent_permlink, discussionMap, navigate, onBack]);

  // Format relative time in English
  const formatTime = (timeStr: string) => {
    if (!timeStr) return '';
    try {
      const date = new Date(timeStr.endsWith('Z') ? timeStr : timeStr + 'Z');
      const now = new Date();
      const diffSec = Math.floor((now.getTime() - date.getTime()) / 1000);

      if (diffSec < 60) return 'just now';
      if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
      if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
      if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
      return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    } catch {
      return '';
    }
  };

  const allComments = useMemo(() => buildCommentTree(snap.author, snap.permlink, discussionMap),
    [snap.author, snap.permlink, discussionMap]);
  const commentTree = useMemo(() => filterCommentTree(allComments,
    author => isMuted(author) || blockedAuthors.some(blocked => blocked.toLowerCase() === author.toLowerCase())),
    [allComments, isMuted, blockedAuthors]);
  const countComments = (nodes: ThreadCommentNode[]): number =>
    nodes.reduce((total, node) => total + 1 + countComments(node.replies), 0);
  const commentCount = countComments(commentTree);
  const commentLabels = formatSnapComments(locale, commentCount);
  const pendingReadMessage = !isRefreshing && (discussionError ||
    (countComments(allComments) < expectedChildren ? 'Some replies are not available yet.' : ''));
  const commentStatus = commentCount === 0
    ? isRefreshing ? 'loading' : pendingReadMessage ? 'unavailable' : undefined
    : undefined;
  const commentControlLabel = commentStatus === 'loading' ? t('shorts.commentsLoading')
    : commentStatus === 'unavailable' ? t('shorts.commentsUnavailable') : commentLabels.viewLabel;

  const handleVote = () => {
    if (!currentUser) {
      if (onRequireLogin) onRequireLogin();
      return;
    }
    if (upvoted) return;
    setVoteOpen(true);
  };

  const handleCopyLink = async () => {
    clearTimeout(copyNoticeTimer.current);
    setCopyNotice('');
    try {
      await navigator.clipboard.writeText(snapLink(snap));
      setCopyNotice('Link copied!');
    } catch {
      setCopyNotice('Could not copy the link.');
    }
    copyNoticeTimer.current = setTimeout(() => setCopyNotice(''), 2200);
  };

  const publishReply = async (parent: HivePost, body: string): Promise<string | null> => {
    if (!currentUser) {
      onRequireLogin?.();
      return 'Sign in with Hive Keychain to reply.';
    }
    if (publishLock.current) return 'Finish the current Keychain request before posting another reply.';
    publishLock.current = true;
    try {
      const result = await KeychainService.postComment(currentUser.username, parent.author, parent.permlink, body);
      if (!result.success) return result.message || result.error || 'Keychain did not publish the reply.';
      if (!result.permlink) return 'Could not verify the published reply. Refresh before trying again.';
      const reply = makePublishedShortReply(currentUser.username, parent, body, result.permlink);
      onReplyPublished(reply);
      if (active.current) {
        setReplyNotice('Reply published to Hive.');
        void fetchFreshDiscussion({ author: reply.author, permlink: reply.permlink });
      }
      return null;
    } catch {
      return 'Could not publish the reply. Please check Keychain.';
    } finally {
      publishLock.current = false;
    }
  };

  const handleSubmitMainReply = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = mainReplyText.trim();
    if (!text || mainReplying) return;
    setMainReplying(true);
    setReplyError(null);
    setReplyNotice('');
    try {
      const error = await publishReply(snap, text);
      if (error) { setReplyError(error); return; }
      setMainReplyText('');
      closeComposer();
    } finally {
      setMainReplying(false);
    }
  };

  const avatarUrl = getHiveAvatarUrl(snap.author, 'small');
  const timeAgo = formatTime(snap.created);

  if (mutedUsersLoading) return <div role="status" className="p-6 text-center text-sm text-slate-500">Loading moderation preferences…</div>;
  if (isMuted(snap.author)) return <div className="p-6 text-center text-sm text-slate-500"><p>This account is muted.</p><button onClick={onBack} className="mt-3 text-blue-500">Back to Shorts</button></div>;

  return (
    <section className="short-thread" aria-labelledby={titleId}>
      <header className="short-thread__bar">
        <div className="short-thread__bar-leading">
          <button
            type="button"
            onClick={handleBackNavigation}
            className="short-thread__icon short-thread__back"
            aria-label={isReplySnap ? `Back to parent snap (@${snap.parent_author})` : 'Back to Shorts feed'}
            title={isReplySnap ? `Back to parent snap (@${snap.parent_author})` : 'Back to Shorts feed'}
          >
            <ArrowLeft aria-hidden="true" size={19} />
          </button>
          <div>
            <p className="short-thread__kicker">Shorts</p>
            <h1 id={titleId} className="short-thread__title">{isReplySnap ? 'Snap reply' : 'Snap thread'}</h1>
          </div>
        </div>

        <div className="short-thread__bar-actions">
          <button
            type="button"
            onClick={() => void fetchFreshDiscussion()}
            disabled={isRefreshing}
            className="short-thread__icon"
            aria-label="Refresh discussion"
            title="Refresh discussion"
          >
            <RefreshCw aria-hidden="true" size={17} className={isRefreshing ? 'motion-safe:animate-spin' : undefined} />
          </button>
        </div>
      </header>

      <div className="short-thread__main">
        {isReplySnap && (
          <button type="button" className="short-thread__parent" onClick={handleBackNavigation}>
            <CornerDownRight aria-hidden="true" size={16} />
            <span>Replying to <strong>@{snap.parent_author}</strong></span>
            <span className="short-thread__parent-action">View parent <ChevronRight aria-hidden="true" size={15} /></span>
          </button>
        )}

        <article className="short-thread__feature">
          <div className="short-thread__feature-inner">
            <header className="short-thread__feature-header">
              <div className="short-thread__author">
                <button
                  type="button"
                  onClick={() => onSelectAuthor(snap.author)}
                  className="short-thread__avatar-button"
                  aria-label={`View @${snap.author}'s profile`}
                >
                  <img src={avatarUrl} alt="" width="36" height="36" className="short-thread__avatar" />
                </button>
                <div className="short-thread__byline">
                  <button type="button" onClick={() => onSelectAuthor(snap.author)} className="short-thread__author-name">
                    @{snap.author}
                  </button>
                  <BlacklistFlair username={snap.author} />
                  {timeAgo && (
                    <>
                      <span className="short-thread__byline-dot" aria-hidden="true">·</span>
                      <time className="short-thread__time" dateTime={snap.created.endsWith('Z') ? snap.created : `${snap.created}Z`}>{timeAgo}</time>
                    </>
                  )}
                </div>
              </div>
              <ThreadOptions
                post={snap}
                allowShareText={!sensitive && !pending}
                onMute={onMuteAuthor ? () => { onMuteAuthor(snap.author); onBack(); } : undefined}
              />
            </header>

            <NsfwGate key={snapKey} sensitive={sensitive} pending={pending}>
              <SnapContent
                body={translatedBody || snap.body}
                jsonMetadata={snap.json_metadata}
                author={snap.author}
                permlink={snap.permlink}
                onSelectTag={onSelectTag}
                textClassName="short-thread__body prose prose-sm dark:prose-invert max-w-none prose-p:my-1.5 select-text"
                enableTruncation={false}
              />
            </NsfwGate>
          </div>

          <div className="short-thread__feature-actions">
            <button
              type="button"
              onClick={handleVote}
              disabled={upvoted}
              aria-pressed={upvoted}
              className="short-thread__action short-thread__vote"
            >
              <Heart aria-hidden="true" size={17} fill={upvoted ? 'currentColor' : 'none'} />
              <span>{upvoted ? 'Voted' : 'Vote'}</span>
            </button>
            <div className="short-thread__translation">
              <ShortTranslatorDropdown
                currentLanguage={activeTranslationLang}
                isTranslating={isTranslating}
                onSelectLanguage={handleTranslateShort}
                onResetOriginal={handleResetOriginalShort}
                compact={false}
              />
            </div>
            <a
              href={`#${discussionId}`}
              aria-label={commentControlLabel}
              className="short-thread__action short-thread__count-link"
              onClick={handleJumpToDiscussion}
            >
              <SnapCommentCount count={commentCount} status={commentStatus} decorative />
            </a>
            <button
              type="button"
              onClick={() => void handleCopyLink()}
              className="short-thread__icon short-thread__share"
              aria-label="Share link"
              title="Share link"
            >
              {copyNotice === 'Link copied!' ? <Check aria-hidden="true" size={18} /> : <Share2 aria-hidden="true" size={18} />}
            </button>
            <span className={copyNotice === 'Could not copy the link.' ? 'short-thread__share-error' : 'sr-only'} role="status">{copyNotice}</span>
          </div>
        </article>

        <section className="short-thread__discussion" aria-labelledby={discussionId}>
          <header className="short-thread__discussion-heading">
            <h2 id={discussionId} tabIndex={-1} ref={discussionHeading}>Discussion</h2>
            <SnapCommentCount count={commentCount} status={commentStatus} />
          </header>

          {replyNotice && <p role="status" className="short-thread__notice short-thread__notice--success"><Check aria-hidden="true" size={16} />{replyNotice}</p>}
          {pendingReadMessage && (
            <div className="short-thread__notice">
              <AlertCircle aria-hidden="true" size={17} />
              <span role="status">{pendingReadMessage}</span>
              <button type="button" className="short-thread__action" onClick={() => void fetchFreshDiscussion()}>Retry</button>
            </div>
          )}

          {commentTree.length > 0 ? (
            <div className="short-thread__comments">
              {commentTree.map((node) => (
                <ThreadCommentItem
                  key={`${node.comment.author}/${node.comment.permlink}`}
                  node={node}
                  currentUser={currentUser}
                  onSelectAuthor={onSelectAuthor}
                  onRequireLogin={onRequireLogin}
                  publishReply={publishReply}
                  onOpenAsSnap={handleOpenCommentAsSnap}
                  onMuteAuthor={onMuteAuthor}
                />
              ))}
            </div>
          ) : !pendingReadMessage && (
            <div className="short-thread__empty" role="status">
              <span aria-hidden="true"><MessageCircle size={22} /></span>
              <p>{isRefreshing ? t('shorts.commentsLoading') : allComments.length ? 'No visible replies.' : 'No comments yet. Be the first to reply!'}</p>
            </div>
          )}
        </section>
      </div>

      <div className="short-thread__dock shorts-bottom-composer">
        {!isComposerExpanded ? (
          <button
            type="button"
            className="short-thread__composer-trigger"
            ref={composerTrigger}
            onClick={() => {
              if (!currentUser) { onRequireLogin?.(); return; }
              setIsComposerExpanded(true);
            }}
          >
            {currentUser ? (
              <img src={getHiveAvatarUrl(currentUser.username, 'small')} alt="" width="32" height="32" className="short-thread__avatar" />
            ) : <MessageCircle aria-hidden="true" size={19} />}
            <span>{currentUser ? `Add a reply to @${snap.author}...` : 'Log in to add a reply...'}</span>
            <span className="short-thread__composer-icon"><Send aria-hidden="true" size={17} /></span>
          </button>
        ) : (
          <form
            onSubmit={handleSubmitMainReply}
            className="short-thread__composer"
            onKeyDown={(event) => {
              if (event.key === 'Escape' && !mainReplying) {
                event.preventDefault();
                closeComposer();
              }
            }}
          >
            <label className="short-thread__composer-label" htmlFor={composerId}>Replying to <strong>@{snap.author}</strong></label>
            <textarea
              id={composerId}
              value={mainReplyText}
              onChange={(e) => setMainReplyText(e.target.value)}
              placeholder="Write your reply..."
              disabled={!currentUser || mainReplying}
              aria-describedby={replyError ? `${composerId}-error` : undefined}
              rows={3}
              autoFocus
              className="short-thread__textarea"
            />
            {replyError && (
              <p id={`${composerId}-error`} role="alert" className="short-thread__error">
                <AlertCircle aria-hidden="true" size={16} />{replyError}
              </p>
            )}
            <div className="short-thread__composer-actions">
              <button type="button" onClick={closeComposer} disabled={mainReplying} className="short-thread__action">Cancel</button>
              <button
                type="submit"
                disabled={!currentUser || !mainReplyText.trim() || mainReplying}
                className="short-thread__primary"
              >
                <Send aria-hidden="true" size={16} />
                {mainReplying ? 'Posting...' : 'Post Reply'}
              </button>
            </div>
          </form>
        )}
      </div>

      <VoteWeightDialog
        open={voteOpen}
        username={currentUser?.username || ''}
        author={snap.author}
        permlink={snap.permlink}
        onClose={() => setVoteOpen(false)}
        onVoted={() => setUpvoted(true)}
      />
    </section>
  );
};

function snapLink(post: ReplyIdentity) {
  return `https://peakd.com/@${encodeURIComponent(post.author)}/${encodeURIComponent(post.permlink)}`;
}

/** Disclosure with native tab navigation; no invisible fullscreen click catcher. */
function ThreadOptions({ post, allowShareText, isReply = false, onMute }: {
  post: HivePost;
  allowShareText: boolean;
  isReply?: boolean;
  onMute?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [feedback, setFeedback] = useState('');
  const id = useId();
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const firstAction = useRef<HTMLButtonElement>(null);
  const url = snapLink(post);

  useEffect(() => {
    if (!open) return;
    firstAction.current?.focus({ preventScroll: true });
    const dismissOutside = (event: Event) => {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    };
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('focusin', dismissOutside);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('focusin', dismissOutside);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const closeAndFocus = () => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };
  const copyLink = async () => {
    setFeedback('');
    try {
      await navigator.clipboard.writeText(url);
      setFeedback('Link copied!');
    } catch {
      setFeedback('Could not copy the link.');
    }
  };
  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${isReply ? 'Reply' : 'Snap'} by @${post.author}`,
          text: allowShareText ? post.body?.slice(0, 100) : undefined,
          url,
        });
        closeAndFocus();
        return;
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') { closeAndFocus(); return; }
      }
    }
    await copyLink();
  };

  return (
    <div className="short-thread__options" ref={container}>
      <button
        type="button"
        ref={trigger}
        aria-label={isReply ? `Options for reply by @${post.author}` : 'Options'}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        className="short-thread__icon"
        onClick={() => { setFeedback(''); setOpen(previous => !previous); }}
      >
        <MoreHorizontal aria-hidden="true" size={19} />
      </button>
      {open && (
        <div id={id} className="short-thread__options-panel">
          <button type="button" ref={firstAction} onClick={() => void share()}><Share2 aria-hidden="true" size={16} />{isReply ? 'Share' : 'Share Snap'}</button>
          <button type="button" onClick={() => void copyLink()}><Copy aria-hidden="true" size={16} />Copy link</button>
          <a href={url} target="_blank" rel="noopener noreferrer" onClick={closeAndFocus}><ExternalLink aria-hidden="true" size={16} />Open on PeakD</a>
          {onMute && (
            <button type="button" className="short-thread__option-mute" onClick={() => { closeAndFocus(); onMute(); }}>
              <UserX aria-hidden="true" size={16} />Mute @{post.author}
            </button>
          )}
          <p role="status" className="short-thread__copy-feedback">{feedback}</p>
        </div>
      )}
    </div>
  );
}

interface ThreadCommentItemProps {
  node: ThreadCommentNode;
  currentUser: CurrentUser | null;
  onSelectAuthor: (author: string) => void;
  onRequireLogin?: () => void;
  publishReply: (parent: HivePost, body: string) => Promise<string | null>;
  depth?: number;
  onOpenAsSnap: (comment: HivePost) => void;
  onMuteAuthor?: (author: string) => void;
}

const ThreadCommentItem: React.FC<ThreadCommentItemProps> = ({
  node,
  currentUser,
  onSelectAuthor,
  onRequireLogin,
  publishReply,
  depth = 0,
  onOpenAsSnap,
  onMuteAuthor
}) => {
  const { comment, replies } = node;
  const labels = usePostNsfw(comment);
  const [showReplyBox, setShowReplyBox] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replyError, setReplyError] = useState('');
  const [submittingReply, setSubmittingReply] = useState(false);

  const [upvoted, setUpvoted] = useState(false);

  const [isCommentExpanded, setIsCommentExpanded] = useState(false);
  const inlineReplyId = useId();
  const inlineReplyTrigger = useRef<HTMLButtonElement>(null);

  const avatarUrl = getHiveAvatarUrl(comment.author, 'small');

  const timeAgo = useMemo(() => {
    if (!comment.created) return '';
    try {
      const date = new Date(comment.created.endsWith('Z') ? comment.created : comment.created + 'Z');
      const now = new Date();
      const diffSec = Math.floor((now.getTime() - date.getTime()) / 1000);
      if (diffSec < 60) return 'just now';
      if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
      if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
      return `${Math.floor(diffSec / 86400)}d`;
    } catch {
      return '';
    }
  }, [comment.created]);

  const cleanedBody = useMemo(() => cleanSnapBody(comment.body), [comment.body]);

  const { locale } = useI18n();
  const commentTranslationVersion = useRef(0);
  // Comment translation state (free, markdown-preserved)
  const [translatedCommentBody, setTranslatedCommentBody] = useState<string | null>(null);
  const [isTranslatingComment, setIsTranslatingComment] = useState(false);

  useEffect(() => {
    commentTranslationVersion.current++;
    setTranslatedCommentBody(null);
    setIsTranslatingComment(false);
    return () => { commentTranslationVersion.current++; };
  }, [locale, comment.author, comment.permlink, comment.body]);

  const handleToggleTranslateComment = async () => {
    if (translatedCommentBody) {
      setTranslatedCommentBody(null);
      return;
    }
    const textToTranslate = cleanedBody || comment.body;
    if (!textToTranslate || isTranslatingComment) return;
    const version = commentTranslationVersion.current;
    setIsTranslatingComment(true);
    try {
      const res = await translateMarkdown(textToTranslate, locale);
      if (version === commentTranslationVersion.current) setTranslatedCommentBody(res);
    } catch (err) {
      console.error('Failed to translate thread comment:', err);
    } finally {
      if (version === commentTranslationVersion.current) setIsTranslatingComment(false);
    }
  };

  const effectiveBody = translatedCommentBody || cleanedBody || comment.body;

  const { isTruncated, truncatedText } = useMemo(() => {
    return truncateSnapText(effectiveBody, 300);
  }, [effectiveBody]);

  const activeBody = isTruncated && !isCommentExpanded ? truncatedText : effectiveBody;

  const [voteOpen, setVoteOpen] = useState(false);
  const handleVote = () => {
    if (!currentUser) {
      onRequireLogin?.();
      return;
    }
    if (upvoted) return;
    setVoteOpen(true);
  };

  const handleReplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = replyText.trim();
    if (!text || submittingReply) return;
    setSubmittingReply(true);
    setReplyError('');
    try {
      const error = await publishReply(comment, text);
      if (error) { setReplyError(error); return; }
      setReplyText('');
      setShowReplyBox(false);
      inlineReplyTrigger.current?.focus({ preventScroll: true });
    } finally {
      setSubmittingReply(false);
    }
  };

  const repliesCount = Math.max(replies.length, comment.children || 0);

  return (
    <div data-short-reply={`${comment.author}/${comment.permlink}`} className="short-thread__comment">
      <article
        className="short-thread__comment-content"
        onClick={(event) => {
          if ((event.target as Element).closest?.('button, a, input, textarea, label, [role="button"]')) return;
          if (window.getSelection()?.isCollapsed === false) return;
          onOpenAsSnap(comment);
        }}
      >
        <button
          type="button"
          onClick={() => onSelectAuthor(comment.author)}
          className="short-thread__avatar-button short-thread__avatar-button--reply"
          aria-label={`View @${comment.author}'s profile`}
        >
          <img src={avatarUrl} alt="" width="36" height="36" loading="lazy" className="short-thread__avatar" />
        </button>
        <div className="short-thread__comment-main">
          <header className="short-thread__comment-header">
            <div className="short-thread__byline">
              <button type="button" onClick={() => onSelectAuthor(comment.author)} className="short-thread__author-name">@{comment.author}</button>
              <BlacklistFlair username={comment.author} />
              {timeAgo && <span className="short-thread__time">{timeAgo}</span>}
            </div>
            <ThreadOptions
              post={comment}
              isReply
              allowShareText={!labels.sensitive && !labels.pending}
              onMute={onMuteAuthor ? () => onMuteAuthor(comment.author) : undefined}
            />
          </header>

          <NsfwGate key={`${comment.author}/${comment.permlink}`} {...labels}>
            {() => (
              <>
                <div
                  className="short-thread__reply-body prose prose-sm dark:prose-invert max-w-none prose-p:my-1 select-text"
                  dangerouslySetInnerHTML={{ __html: markdownToSafeHtml(activeBody) }}
                />
                {isTruncated && (
                  <button
                    type="button"
                    onClick={() => setIsCommentExpanded(!isCommentExpanded)}
                    aria-expanded={isCommentExpanded}
                    className="short-thread__action short-thread__more"
                  >
                    {isCommentExpanded ? 'Show less' : 'Show more'}
                    {isCommentExpanded ? <ChevronUp aria-hidden="true" size={14} /> : <ChevronDown aria-hidden="true" size={14} />}
                  </button>
                )}
              </>
            )}
          </NsfwGate>

          <div className="short-thread__comment-actions">
            <button
              type="button"
              onClick={handleVote}
              aria-label={upvoted ? 'Voted' : 'Vote on this reply'}
              aria-pressed={upvoted}
              disabled={upvoted}
              className="short-thread__action short-thread__vote"
            >
              <Heart aria-hidden="true" size={16} fill={upvoted ? 'currentColor' : 'none'} />
              <span>{upvoted ? 'Voted' : 'Vote'}</span>
            </button>
            <button
              type="button"
              ref={inlineReplyTrigger}
              aria-expanded={depth < INLINE_REPLY_DEPTH ? showReplyBox : undefined}
              aria-controls={showReplyBox ? inlineReplyId : undefined}
              onClick={() => {
                if (depth >= INLINE_REPLY_DEPTH) { onOpenAsSnap(comment); return; }
                if (!currentUser) { onRequireLogin?.(); return; }
                setReplyError('');
                setShowReplyBox(!showReplyBox);
              }}
              className="short-thread__action"
            >
              <CornerDownRight aria-hidden="true" size={16} />
              <span>Reply</span>
            </button>
            <button
              type="button"
              onClick={() => void handleToggleTranslateComment()}
              disabled={isTranslatingComment}
              aria-pressed={Boolean(translatedCommentBody)}
              className="short-thread__action"
              title={translatedCommentBody ? 'Show original comment text' : 'Translate comment'}
            >
              {isTranslatingComment ? <Loader2 aria-hidden="true" size={16} className="motion-safe:animate-spin" /> : <Languages aria-hidden="true" size={16} />}
              <span>{translatedCommentBody ? 'Original' : 'Translate'}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenAsSnap(comment)}
              className="short-thread__action short-thread__open"
            >
              <span>{repliesCount > 0 ? 'View thread' : 'Open reply'}</span>
              <ChevronRight aria-hidden="true" size={15} />
            </button>
          </div>

          {showReplyBox && (
            <form
              id={inlineReplyId}
              onSubmit={handleReplySubmit}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && !submittingReply) {
                  event.preventDefault();
                  setReplyError('');
                  setShowReplyBox(false);
                  inlineReplyTrigger.current?.focus({ preventScroll: true });
                }
              }}
              className="short-thread__inline-composer"
            >
              <input
                aria-label={`Reply to @${comment.author}`}
                aria-describedby={replyError ? `${inlineReplyId}-error` : undefined}
                disabled={submittingReply}
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="Write a reply..."
                className="short-thread__textarea"
                autoFocus
              />
              <button type="submit" disabled={!replyText.trim() || submittingReply} className="short-thread__primary">
                {submittingReply ? 'Sending…' : 'Send'}
              </button>
            </form>
          )}
          {replyError && <p id={`${inlineReplyId}-error`} role="alert" className="short-thread__error">{replyError}</p>}
        </div>
      </article>

      {replies.length > 0 && depth < INLINE_REPLY_DEPTH && (
        <div className="short-thread__branch">
          {replies.map(child => (
            <ThreadCommentItem
              key={`${child.comment.author}/${child.comment.permlink}`}
              node={child}
              depth={depth + 1}
              currentUser={currentUser}
              onSelectAuthor={onSelectAuthor}
              onRequireLogin={onRequireLogin}
              publishReply={publishReply}
              onOpenAsSnap={onOpenAsSnap}
              onMuteAuthor={onMuteAuthor}
            />
          ))}
        </div>
      )}

      <VoteWeightDialog
        open={voteOpen}
        username={currentUser?.username || ''}
        author={comment.author}
        permlink={comment.permlink}
        onClose={() => setVoteOpen(false)}
        onVoted={() => setUpvoted(true)}
      />
    </div>
  );
};
