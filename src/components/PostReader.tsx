import { NsfwAuthor, NsfwGate, PostNsfwGate, usePostNsfw } from './NsfwGate';
import { handleImageFallback } from '../utils/imageFallback';
import { useI18n } from '../i18n/I18nContext';
import { BlacklistFlair } from './BlacklistFlair';
import { CommunityUserFlair } from './CommunityUserFlair';
import { PostCommunityLabels } from './PostCommunityLabels';
import { PostListen } from './PostListen';
import { suggestSpeechVoice } from '../utils/postSpeech';
import { CommunityLink } from './CommunityLink';
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowUp,
  X,
  Heart,
  MessageSquare,
  Clock,
  Share2,
  ExternalLink,
  Check,
  User,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Layers,
  Send,
  Coins,
  Repeat,
  Hash,
  Bookmark,
  Loader2,
  CornerDownRight,
  UserPlus,
  VolumeX,
  Quote,
  Plus,
  Languages,
  Highlighter,
  Copy,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Smile,
  Unlock,
  LockKeyhole
} from 'lucide-react';
import {
  HivePost,
  getDiscussion,
  getHiveAvatarUrl,
  getPost,
  getPostSnippet,
  getAccountPosts,
  getSimilarPosts,
  getPostThumbnail
} from '../services/hiveApi';
import { KeychainService, CurrentUser } from '../services/keychain';
import { ReplySelectionTextarea } from './ReplySelectionTextarea';
import { copyTextToClipboard } from '../utils/clipboard';
import { markdownToSafeHtmlWithHeadings, markdownToSafeHtml, PostHeading } from '../utils/sanitize';
import { ExternalLinkWarningModal } from './ExternalLinkWarningModal';
import {
  extract3SpeakVideoIds,
  get3SpeakData,
  getCached3SpeakData,
  is3SpeakThumbnail
} from '../utils/videoEmbeds';
import { useAuth } from '../context/AuthContext';
import { VoteWeightDialog } from './VoteWeightDialog';
import { useContentFilter } from '../context/ContentFilterContext';
import { translateMarkdown, translateText, POPULAR_TRANSLATION_LANGUAGES } from '../services/translationService';
import { PostTranslatorDropdown } from './PostTranslatorDropdown';
import { ProfileReaderAppearance } from '../features/profile/profileStyleTypes';
import { useNavigation } from '../context/NavigationContext';
import { ScamAlertNotice } from './ScamAlertNotice';
import { disableExternalCommentLinks, hasScamCommentSignals } from '../utils/scamAlert';

const TRUSTED_HIVE_LINK_HOSTS = ['peakd.com', 'ecency.com', 'hive.blog', '3speak.tv', '3speak.com', '3speak.online'];

function isTrustedHiveLink(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return url.protocol === 'https:' && !url.port && !url.username && !url.password &&
    (TRUSTED_HIVE_LINK_HOSTS.some((domain) => host === domain || host === `www.${domain}`) || host === 'play.3speak.tv');
}

function createCopyIcon(copied = false): SVGSVGElement {
  const namespace = 'http://www.w3.org/2000/svg';
  const icon = document.createElementNS(namespace, 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('width', '18');
  icon.setAttribute('height', '18');
  icon.setAttribute('fill', 'none');
  icon.setAttribute('stroke', 'currentColor');
  icon.setAttribute('stroke-width', '2');
  icon.setAttribute('stroke-linecap', 'round');
  icon.setAttribute('stroke-linejoin', 'round');
  icon.setAttribute('aria-hidden', 'true');

  if (copied) {
    const path = document.createElementNS(namespace, 'path');
    path.setAttribute('d', 'm20 6-11 11-5-5');
    icon.append(path);
  } else {
    const rect = document.createElementNS(namespace, 'rect');
    rect.setAttribute('width', '14');
    rect.setAttribute('height', '14');
    rect.setAttribute('x', '8');
    rect.setAttribute('y', '8');
    rect.setAttribute('rx', '2');
    rect.setAttribute('ry', '2');
    const path = document.createElementNS(namespace, 'path');
    path.setAttribute('d', 'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2');
    icon.append(rect, path);
  }

  return icon;
}

function unwrapHighlightMarks(marks: HTMLElement[]): void {
  marks.forEach((mark) => {
    const parent = mark.parentNode;
    if (!parent) return;
    while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
    mark.remove();
    parent.normalize();
  });
}

interface PostReaderProps {
  post: HivePost;
  onClose: () => void;
  onSelectAuthor: (author: string) => void;
  onSelectTag: (tag: string) => void;
  currentUser: CurrentUser | null;
  onRequireLogin?: () => void;
  onHeadingsExtracted?: (headings: PostHeading[]) => void;
  onActiveHeadingChange?: (id: string) => void;
  onHighlightsChange?: (postKey: string, highlights: PostTextHighlight[]) => void;
  onSelectPost?: (post: HivePost) => void;
  profileAppearance?: ProfileReaderAppearance | null;
  scrollContainer?: React.RefObject<HTMLElement | null>;
}

export interface PostTextHighlight {
  id: string;
  text: string;
}

/**
 * Format timestamp safely preventing Invalid Date errors
 */
function formatPostDate(dateStr?: string): { relative: string; full: string } {
  if (!dateStr) return { relative: 'Recently', full: '' };
  try {
    const safeStr = dateStr.endsWith('Z') ? dateStr : `${dateStr}Z`;
    const date = new Date(safeStr);
    if (isNaN(date.getTime())) return { relative: 'Recently', full: dateStr };

    const diffMs = Math.max(0, Date.now() - date.getTime());
    const diffSec = Math.floor(diffMs / 1000);
    const diffMin = Math.floor(diffSec / 60);
    const diffHour = Math.floor(diffMin / 60);
    const diffDay = Math.floor(diffHour / 24);

    let relative = '';
    if (diffDay > 30) {
      relative = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    } else if (diffDay > 0) {
      relative = `${diffDay}d ago`;
    } else if (diffHour > 0) {
      relative = `${diffHour}h ago`;
    } else if (diffMin > 0) {
      relative = `${diffMin}m ago`;
    } else {
      relative = 'just now';
    }

    const full = date.toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short'
    });

    return { relative, full };
  } catch {
    return { relative: 'Recently', full: dateStr || '' };
  }
}

function getCommentTimestamp(created?: string): number {
  if (!created) return 0;
  const normalized = created.endsWith('Z') ? created : `${created}Z`;
  const timestamp = Date.parse(normalized);
  return Number.isFinite(timestamp) ? timestamp : 0;
}

/**
 * Extract all tags assigned to the post from category and json_metadata
 */
function extractPostTags(post: HivePost): string[] {
  const set = new Set<string>();
  if (post.category && !post.category.startsWith('hive-')) {
    set.add(post.category.toLowerCase());
  }

  if (post.json_metadata) {
    try {
      const meta = typeof post.json_metadata === 'string'
        ? JSON.parse(post.json_metadata)
        : post.json_metadata;

      if (Array.isArray(meta?.tags)) {
        for (const t of meta.tags) {
          if (typeof t === 'string' && t.trim()) {
            const clean = t.trim().toLowerCase().replace(/^#/, '');
            if (clean && !clean.startsWith('hive-')) {
              set.add(clean);
            }
          }
        }
      }
    } catch {}
  }

  return Array.from(set).slice(0, 10);
}

export const PostReader: React.FC<PostReaderProps> = (props) => (
  <ResolvedPostReader key={`${props.post.author}/${props.post.permlink}`} {...props} />
);

function ResolvedPostReader(props: PostReaderProps) {
  const { post, currentUser, onClose, scrollContainer } = props;
  useEffect(() => {
    (scrollContainer?.current ?? window).scrollTo({ top: 0, behavior: 'instant' });
  }, [scrollContainer]);
  // Full post resolution (guarantees complete body if opened from truncated sources like Similar Stories)
  const [fullPost, setFullPost] = useState<HivePost | null>(null);
  const [loadingFullBody, setLoadingFullBody] = useState<boolean>(false);
  const [loadBodyError, setLoadBodyError] = useState<boolean>(false);

  useEffect(() => {
    setLoadBodyError(false);

    // Check if the post requires fetching the complete authoritative version directly from Hive blockchain
    const needsBlockchainFetch = Boolean(
      post.is_truncated ||
      post.from_recommendation ||
      !post.body ||
      post.body.trim().length <= 300 ||
      (post.body.length <= 250 && (post.body.endsWith('...') || post.body.endsWith('…')))
    );

    if (!needsBlockchainFetch) {
      setFullPost(post);
      setLoadingFullBody(false);
      return;
    }

    // Otherwise (truncated snippet, recommendation feed, or missing body), fetch full post from Hive RPC
    let active = true;
    setLoadingFullBody(true);
    getPost(post.author, post.permlink, currentUser?.username || '', true)
      .then((data) => {
        if (!active) return;
        if (data && typeof data.body === 'string' && data.body.trim().length > 0) {
          setFullPost({ ...data, is_truncated: false, from_recommendation: false });
        } else if (post.body) {
          setFullPost({ ...post, is_truncated: false, from_recommendation: false });
        } else {
          setLoadBodyError(true);
        }
      })
      .catch((err) => {
        if (!active) return;
        console.error('Failed to load full post in reader:', err);
        if (post.body) {
          setFullPost({ ...post, is_truncated: false, from_recommendation: false });
        } else {
          setLoadBodyError(true);
        }
      })
      .finally(() => {
        if (active) setLoadingFullBody(false);
      });

    return () => {
      active = false;
    };
  }, [post.author, post.permlink, post.body, post.is_truncated, post.from_recommendation, currentUser?.username]);

  const currentPost =
    fullPost &&
    fullPost.author.replace(/^@/, '').toLowerCase() === post.author.replace(/^@/, '').toLowerCase() &&
    fullPost.permlink === post.permlink
      ? fullPost
      : post;

  // Only show skeleton loader if fetch is actively loading AND we don't have a full body yet
  const isBodyLoading =
    loadingFullBody &&
    (!currentPost.body || currentPost.body.trim().length <= 300 || Boolean(currentPost.is_truncated));

  const retryFullPost = () => {
    setLoadingFullBody(true);
    setLoadBodyError(false);
    getPost(post.author, post.permlink, currentUser?.username || '', true)
      .then((data) => {
        if (data && typeof data.body === 'string') {
          setFullPost({ ...data, is_truncated: false });
        } else {
          setLoadBodyError(true);
        }
      })
      .catch(() => setLoadBodyError(true))
      .finally(() => setLoadingFullBody(false));
  };

  const sourceLabels = usePostNsfw(post);
  const resolvedLabels = usePostNsfw(currentPost);
  const pendingMetadata = (post.is_truncated || post.from_recommendation) && !fullPost && !loadBodyError;
  return (
    <NsfwGate
      sensitive={sourceLabels.sensitive || resolvedLabels.sensitive}
      pending={sourceLabels.pending || resolvedLabels.pending || pendingMetadata}
      hiddenHeader={<NsfwAuthor author={post.author} />}
      onBack={onClose}
    >
      <PostReaderContent {...props} fullPost={fullPost} currentPost={currentPost} isBodyLoading={isBodyLoading} loadBodyError={loadBodyError} retryFullPost={retryFullPost} />
    </NsfwGate>
  );
}

interface PostReaderContentProps extends PostReaderProps {
  fullPost: HivePost | null;
  currentPost: HivePost;
  isBodyLoading: boolean;
  loadBodyError: boolean;
  retryFullPost: () => void;
}

const PostReaderContent: React.FC<PostReaderContentProps> = ({
  post,
  onClose,
  onSelectAuthor,
  onSelectTag,
  currentUser,
  onRequireLogin,
  onHeadingsExtracted,
  onActiveHeadingChange,
  onHighlightsChange,
  onSelectPost,
  profileAppearance,
  scrollContainer,
  fullPost,
  currentPost,
  isBodyLoading,
  loadBodyError,
  retryFullPost,
}) => {
  const { handleOpenNotificationPost, openAuthorProfile } = useNavigation();
  const { locale } = useI18n();
  const [discussion, setDiscussion] = useState<Record<string, HivePost>>({});
  const [loadingDiscussion, setLoadingDiscussion] = useState(true);
  const [copied, setCopied] = useState(false);
  const [showVoters, setShowVoters] = useState(false);
  const [pendingExternalLink, setPendingExternalLink] = useState<string | null>(null);

  // Floating back/top navigation & reading progress
  const [scrolledDown, setScrolledDown] = useState(false);
  const [readingProgress, setReadingProgress] = useState(0);
  const articleRef = useRef<HTMLElement>(null);
  const commentsRef = useRef<HTMLElement>(null);

  // Interactive Keychain states
  const [hasVoted, setHasVoted] = useState(false);
  const [showVoteSlider, setShowVoteSlider] = useState(false);
  const [voteWeight, setVoteWeight] = useState(100);
  const [voteLoading, setVoteLoading] = useState(false);

  const [newCommentBody, setNewCommentBody] = useState('');
  const [encryptComment, setEncryptComment] = useState(false);
  const [encryptCommentRecipient, setEncryptCommentRecipient] = useState(currentUser?.username || '');
  const [commentComposerFocused, setCommentComposerFocused] = useState(false);
  const [showCommentEmojiPicker, setShowCommentEmojiPicker] = useState(false);
  const commentTextareaRef = useRef<HTMLTextAreaElement>(null);
  const isCommentComposerExpanded = commentComposerFocused || encryptComment || Boolean(newCommentBody.trim());
  const [quoteReplyOpen, setQuoteReplyOpen] = useState(false);
  const [quotedSelection, setQuotedSelection] = useState('');
  const [quoteReplyText, setQuoteReplyText] = useState('');
  const [quoteDraftCount, setQuoteDraftCount] = useState(0);
  const [quoteDraftReviewOpen, setQuoteDraftReviewOpen] = useState(false);
  const [commentLoading, setCommentLoading] = useState(false);
  const [commentSuccess, setCommentSuccess] = useState(false);
  const [commentSort, setCommentSort] = useState<'newest' | 'oldest'>('newest');

  useEffect(() => {
    if (!quoteReplyOpen && !quoteDraftReviewOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !commentLoading) {
        setQuoteReplyOpen(false);
        setQuoteDraftReviewOpen(false);
      }
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [quoteReplyOpen, quoteDraftReviewOpen, commentLoading]);

  useEffect(() => {
    setNewCommentBody('');
    setEncryptComment(false);
    setCommentComposerFocused(false);
    setShowCommentEmojiPicker(false);
    setQuoteDraftCount(0);
    setQuoteReplyOpen(false);
    setQuoteDraftReviewOpen(false);
  }, [post.author, post.permlink]);

  useEffect(() => {
    if (!encryptCommentRecipient && currentUser?.username) {
      setEncryptCommentRecipient(currentUser.username);
    }
  }, [currentUser?.username, encryptCommentRecipient]);

  useEffect(() => {
    setCommentSort('newest');
  }, [post.author, post.permlink]);

  const [showTipModal, setShowTipModal] = useState(false);
  const [tipAmount, setTipAmount] = useState('1.000');
  const [tipCurrency, setTipCurrency] = useState<'HIVE' | 'HBD'>('HIVE');
  const [tipMemo, setTipMemo] = useState('Thank you for this great post!');
  const [tipLoading, setTipLoading] = useState(false);
  const [tipNotice, setTipNotice] = useState<string | null>(null);

  // Author cover background

  // Related Stories / Fallback to Author's Latest Posts
  const [relatedStories, setRelatedStories] = useState<HivePost[]>([]);
  const [isAuthorFallback, setIsAuthorFallback] = useState(false);
  const [loadingRelated, setLoadingRelated] = useState(false);

  // Selection floating toolbar state (desktop only)
  const bodyContainerRef = useRef<HTMLDivElement>(null);
  const [selectionBubble, setSelectionBubble] = useState<{
    visible: boolean;
    x: number;
    y: number;
    text: string;
    scope: 'post' | 'comment';
  }>({
    visible: false,
    x: 0,
    y: 0,
    text: '',
    scope: 'post'
  });
  const [selectionToolResult, setSelectionToolResult] = useState('');
  const [selectionToolError, setSelectionToolError] = useState('');
  const [selectionToolBusy, setSelectionToolBusy] = useState(false);

  // Post Image Lightbox Gallery
  const [galleryImages, setGalleryImages] = useState<string[]>([]);
  const [galleryIndex, setGalleryIndex] = useState<number | null>(null);
  const [highlightedTexts, setHighlightedTexts] = useState<PostTextHighlight[]>([]);

  const handleContentLink = useCallback((event: React.MouseEvent<HTMLDivElement>): boolean => {
    if (!(event.target instanceof Element)) return false;
    const anchor = event.target.closest<HTMLAnchorElement>('a[href]');
    if (!anchor || !event.currentTarget.contains(anchor)) return false;

    const href = anchor.getAttribute('href') || '';
    const internalPost = href.match(/^\/post\/@([a-z0-9.-]+)\/([a-z0-9._-]+)\/?$/i);
    const internalProfile = href.match(/^\/profile\/@?([a-z0-9.-]+)\/?$/i);
    if (event.button === 0 && internalPost) {
      event.preventDefault();
      void handleOpenNotificationPost(internalPost[1], internalPost[2]);
      return true;
    }
    if (event.button === 0 && internalProfile) {
      event.preventDefault();
      openAuthorProfile(internalProfile[1]);
      return true;
    }

    let destination: URL;
    try {
      destination = new URL(href, window.location.href);
    } catch {
      event.preventDefault();
      return true;
    }

    if (destination.protocol === 'mailto:') return true;
    if (destination.protocol !== 'https:' && destination.protocol !== 'http:') {
      event.preventDefault();
      return true;
    }
    if (destination.username || destination.password) {
      event.preventDefault();
      event.stopPropagation();
      return true;
    }
    if (destination.origin === window.location.origin || isTrustedHiveLink(destination)) return true;

    event.preventDefault();
    event.stopPropagation();
    setPendingExternalLink(destination.href);
    return true;
  }, [handleOpenNotificationPost, openAuthorProfile]);

  const handleContentAuxClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.button === 1) handleContentLink(event);
  };

  // Handle image clicks inside article body to open the gallery
  const handleBodyClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const copyCodeButton = target.closest<HTMLButtonElement>('[data-copy-code]');
    if (copyCodeButton && bodyContainerRef.current?.contains(copyCodeButton)) {
      e.preventDefault();
      e.stopPropagation();
      const codeBlock = copyCodeButton.closest('.nebulosa-code-block')?.querySelector('pre');
      const code = codeBlock?.querySelector('code')?.textContent ?? codeBlock?.textContent ?? '';

      void copyTextToClipboard(code).then(() => {
        copyCodeButton.dataset.copied = 'true';
        copyCodeButton.replaceChildren(createCopyIcon(true));
        copyCodeButton.setAttribute('aria-label', 'Code duplicated');
        window.setTimeout(() => {
          if (!copyCodeButton.isConnected) return;
          delete copyCodeButton.dataset.copied;
          copyCodeButton.replaceChildren(createCopyIcon());
          copyCodeButton.setAttribute('aria-label', 'Duplicate code block');
        }, 1800);
      }).catch(() => {
        copyCodeButton.dataset.copyFailed = 'true';
        copyCodeButton.setAttribute('aria-label', 'Code could not be duplicated');
        window.setTimeout(() => {
          if (!copyCodeButton.isConnected) return;
          delete copyCodeButton.dataset.copyFailed;
          copyCodeButton.setAttribute('aria-label', 'Duplicate code block');
        }, 1800);
      });
      return;
    }

    const clickedHighlight = target.closest<HTMLElement>('mark[data-post-highlight-id]');
    if (clickedHighlight && !target.closest('a, button') && window.getSelection()?.isCollapsed) {
      const id = clickedHighlight.dataset.postHighlightId;
      const groupMarks = Array.from(bodyContainerRef.current?.querySelectorAll<HTMLElement>('mark[data-post-highlight-id]') || [])
        .filter((mark) => mark.dataset.postHighlightId === id);
      unwrapHighlightMarks(groupMarks);
      const nextHighlights = highlightedTexts.filter((item) => item.id !== id);
      setHighlightedTexts(nextHighlights);
      onHighlightsChange?.(`${post.author}/${post.permlink}`, nextHighlights);
      setSelectionBubble((prev) => ({ ...prev, visible: false }));
      return;
    }

    const thumbnailButton = target.closest('[data-gallery-select]') as HTMLButtonElement | null;
    if (thumbnailButton && bodyContainerRef.current?.contains(thumbnailButton)) {
      const gallery = thumbnailButton.closest('.nebulosa-image-gallery');
      const track = gallery?.querySelector('.nebulosa-gallery-track');
      const imageIndex = Number(thumbnailButton.dataset.gallerySelect);
      const image = track?.querySelectorAll(':scope > img')[imageIndex];
      if (image) {
        (track as HTMLElement).scrollTo({ left: imageIndex * (track as HTMLElement).clientWidth, behavior: 'smooth' });
        gallery?.querySelectorAll('[data-gallery-select]').forEach((button) => {
          button.setAttribute('aria-pressed', String(button === thumbnailButton));
        });
      }
      return;
    }

    if (handleContentLink(e)) return;

    // If target is inside a video player facade or video, let the video play without opening image lightbox
    if (target.closest('.nebulosa-lazy-video-facade, .nebulosa-video-container, video, iframe')) {
      return;
    }
    if (target.tagName === 'IMG' && target instanceof HTMLImageElement) {
      // If the image was hidden (duplicate video thumbnail), do not open lightbox
      if (target.style.display === 'none') return;

      const imageTrack = target.closest('.nebulosa-gallery-track');
      if (imageTrack) {
        const imageIndex = Array.from(imageTrack.querySelectorAll(':scope > img')).indexOf(target);
        imageTrack.closest('.nebulosa-image-gallery')?.querySelectorAll('[data-gallery-select]').forEach((button, index) => {
          button.setAttribute('aria-pressed', String(index === imageIndex));
        });
      }

      const container = bodyContainerRef.current;
      if (!container) return;
      // Gallery thumbnails are only navigation controls. Exclude their preview
      // images so the lightbox contains each article image once, in document order.
      const seenImageSources = new Set<string>();
      const allImgs = Array.from(container.querySelectorAll('img'))
        .filter((img) => img.style.display !== 'none'
          && !img.closest('.nebulosa-gallery-thumbnails')
          && !img.closest('.nebulosa-lazy-video-facade, .nebulosa-video-container'))
        .map((img) => img.src)
        .filter((src) => {
          if (!src || src.includes('avatar') || src.startsWith('data:image/svg') || seenImageSources.has(src)) return false;
          seenImageSources.add(src);
          return true;
        });

      const clickedSrc = target.src;
      const idx = allImgs.indexOf(clickedSrc);
      if (allImgs.length > 0) {
        setGalleryImages(allImgs);
        setGalleryIndex(idx !== -1 ? idx : 0);
      }
    }
  }, [handleContentLink, highlightedTexts, onHighlightsChange, post.author, post.permlink]);

  useEffect(() => {
    const container = bodyContainerRef.current;
    if (!container) return;

    const syncGalleryThumbnail = (event: Event) => {
      const track = event.target;
      if (!(track instanceof HTMLElement) || !track.matches('.nebulosa-gallery-track')) return;
      const gallery = track.closest('.nebulosa-image-gallery');
      const imageCount = track.querySelectorAll(':scope > img').length;
      if (!gallery || imageCount < 2 || track.clientWidth === 0) return;
      const activeIndex = Math.min(imageCount - 1, Math.round(track.scrollLeft / track.clientWidth));
      gallery.querySelectorAll('[data-gallery-select]').forEach((button, index) => {
        button.setAttribute('aria-pressed', String(index === activeIndex));
      });
    };

    container.addEventListener('scroll', syncGalleryThumbnail, true);
    return () => container.removeEventListener('scroll', syncGalleryThumbnail, true);
  }, []);

  // Keyboard navigation for image gallery
  useEffect(() => {
    if (galleryIndex === null) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setGalleryIndex(null);
      } else if (e.key === 'ArrowLeft') {
        setGalleryIndex((prev) => (prev !== null && prev > 0 ? prev - 1 : galleryImages.length - 1));
      } else if (e.key === 'ArrowRight') {
        setGalleryIndex((prev) => (prev !== null && prev < galleryImages.length - 1 ? prev + 1 : 0));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [galleryIndex, galleryImages.length]);

  // Mouse wheel listener for the reader lightbox gallery
  const readerLightboxRef = useRef<HTMLDivElement>(null);
  const readerLastWheelTimeRef = useRef(0);

  useEffect(() => {
    if (galleryIndex === null) return;
    const el = readerLightboxRef.current;
    if (!el) return;

    const onWheelNative = (e: WheelEvent) => {
      if (galleryImages.length <= 1) return;
      if (Math.abs(e.deltaY) < 12 && Math.abs(e.deltaX) < 12) return;
      e.preventDefault();
      e.stopPropagation();

      const now = Date.now();
      if (now - readerLastWheelTimeRef.current < 260) return;
      readerLastWheelTimeRef.current = now;

      const delta = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (delta > 0) {
        setGalleryIndex((prev) => (prev !== null && prev < galleryImages.length - 1 ? prev + 1 : 0));
      } else {
        setGalleryIndex((prev) => (prev !== null && prev > 0 ? prev - 1 : galleryImages.length - 1));
      }
    };

    el.addEventListener('wheel', onWheelNative, { passive: false });
    return () => el.removeEventListener('wheel', onWheelNative);
  }, [galleryIndex, galleryImages.length]);

  // Fetch similar stories with fallback to author's recent posts (sort: 'posts', NOT 'blog'!)
  useEffect(() => {
    let active = true;
    setLoadingRelated(true);
    setIsAuthorFallback(false);

    getSimilarPosts(post.author, post.permlink)
      .then(async (data) => {
        if (!active) return;
        if (data && data.length > 0) {
          setRelatedStories(data);
          setIsAuthorFallback(false);
        } else {
          // Fallback: Author's latest created posts (sort: 'posts', NOT 'blog'!)
          const authorPosts = await getAccountPosts('posts', post.author, 6).catch(() => []);
          if (!active) return;
          const filtered = (authorPosts || [])
            .filter((p) => p.permlink !== post.permlink)
            .slice(0, 4);
          setRelatedStories(filtered);
          setIsAuthorFallback(true);
        }
      })
      .catch(async () => {
        if (!active) return;
        const authorPosts = await getAccountPosts('posts', post.author, 6).catch(() => []);
        if (!active) return;
        const filtered = (authorPosts || [])
          .filter((p) => p.permlink !== post.permlink)
          .slice(0, 4);
        setRelatedStories(filtered);
        setIsAuthorFallback(true);
      })
      .finally(() => {
        if (active) setLoadingRelated(false);
      });

    return () => {
      active = false;
    };
  }, [post.author, post.permlink]);

  // Floating text selection listener (Desktop only, avoids conflicts on mobile)
  useEffect(() => {
    const handleSelection = () => {
      // Keep the floating panel open while its account field or result controls have focus.
      if (document.activeElement instanceof Element && document.activeElement.closest('[data-selection-toolbar]')) return;

      // Disallow on touch/mobile devices to preserve native context menu
      if (window.innerWidth < 768 || window.matchMedia('(pointer: coarse)').matches) {
        setSelectionBubble((prev) => (prev.visible ? { ...prev, visible: false } : prev));
        return;
      }

      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.toString().trim()) {
        setSelectionBubble((prev) => (prev.visible ? { ...prev, visible: false } : prev));
        return;
      }

      const text = sel.toString().trim();
      if (!text || text.length < 2) {
        setSelectionBubble((prev) => (prev.visible ? { ...prev, visible: false } : prev));
        return;
      }

      const anchor = sel.anchorNode;
      const focus = sel.focusNode;
      const anchorElement = anchor instanceof Element ? anchor : anchor?.parentElement;
      const postScope = Boolean(anchor && bodyContainerRef.current?.contains(anchor) && focus && bodyContainerRef.current?.contains(focus));
      const commentBody = anchorElement?.closest('.comment-body');
      const commentRoot = document.getElementById('comments-section');
      const commentScope = Boolean(anchor && focus && commentBody && commentRoot?.contains(commentBody) && commentBody.contains(focus));
      if (!anchor || (!postScope && !commentScope)) {
        setSelectionBubble((prev) => (prev.visible ? { ...prev, visible: false } : prev));
        return;
      }

      try {
        const range = sel.getRangeAt(0);
        const rect = range.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return;

        setSelectionBubble({
          visible: true,
          x: Math.max(12, Math.min(window.innerWidth - 372, rect.left + rect.width / 2 - 186)),
          y: Math.max(72, rect.top - 46),
          text,
          scope: postScope ? 'post' : 'comment'
        });
        setSelectionToolResult('');
        setSelectionToolError('');
      } catch {
        setSelectionBubble((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      }
    };

    document.addEventListener('selectionchange', handleSelection);
    return () => {
      document.removeEventListener('selectionchange', handleSelection);
    };
  }, []);

  // A single click on a Hive memo selects that token so the existing floating
  // toolbar can offer Decode without making readers drag across long ciphertext.
  useEffect(() => {
    const handleMemoClick = (event: MouseEvent) => {
      if (!(event.target instanceof Element) || event.target.closest('a, button, input, textarea, select')) return;
      const scopeRoot = event.target.closest('#sanitized-post-body, #comments-section .comment-body');
      if (!scopeRoot) return;

      const doc = document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null };
      const pointRange = doc.caretRangeFromPoint?.(event.clientX, event.clientY) || null;
      let clickedTextNode = pointRange?.startContainer.nodeType === Node.TEXT_NODE ? pointRange.startContainer as Text : null;
      let clickOffset = pointRange?.startOffset ?? 0;

      if (!clickedTextNode || !scopeRoot.contains(clickedTextNode)) {
        const fallbackRoot = event.target.closest('p, pre, code');
        if (!fallbackRoot || !scopeRoot.contains(fallbackRoot)) return;
        const fallbackText = fallbackRoot.textContent?.trim() || '';
        if (!/^#[1-9A-HJ-NP-Za-km-z]{50,}$/.test(fallbackText)) return;
        const walker = document.createTreeWalker(fallbackRoot, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const node = walker.currentNode as Text;
          if (node.nodeValue?.includes(fallbackText)) {
            clickedTextNode = node;
            clickOffset = node.nodeValue.indexOf(fallbackText);
            break;
          }
        }
      }
      if (!clickedTextNode?.nodeValue) return;

      const sourceText = clickedTextNode.nodeValue;
      const memoPattern = /#[1-9A-HJ-NP-Za-km-z]{50,}/g;
      let match: RegExpExecArray | null;
      while ((match = memoPattern.exec(sourceText))) {
        const start = match.index;
        const end = start + match[0].length;
        if (clickOffset < start || clickOffset > end) continue;
        const range = document.createRange();
        range.setStart(clickedTextNode, start);
        range.setEnd(clickedTextNode, end);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        return;
      }
    };

    document.addEventListener('click', handleMemoClick);
    return () => document.removeEventListener('click', handleMemoClick);
  }, []);

  const handleQuoteSelection = () => {
    if (!selectionBubble.text) return;
    setQuotedSelection(selectionBubble.text.trim());
    setQuoteReplyText('');
    setQuoteReplyOpen(true);
    setSelectionBubble((prev) => ({ ...prev, visible: false }));
    window.getSelection()?.removeAllRanges();
  };

  const handleTranslateSelection = () => {
    if (!selectionBubble.text) return;
    const encoded = encodeURIComponent(selectionBubble.text.slice(0, 1500));
    window.open(`https://translate.google.com/?sl=auto&tl=pt&text=${encoded}`, '_blank', 'noopener,noreferrer');
    setSelectionBubble((prev) => ({ ...prev, visible: false }));
  };

  const handleDecodeSelection = async () => {
    const memo = selectionBubble.text.match(/#[1-9A-HJ-NP-Za-km-z]{50,}/)?.[0];
    if (!memo) return;
    if (!currentUser || currentUser.isDemo) {
      onRequireLogin?.();
      setSelectionToolError('Connect the Hive account that can decrypt this memo.');
      return;
    }
    setSelectionToolBusy(true);
    setSelectionToolResult('');
    setSelectionToolError('');
    try {
      const response = await KeychainService.decodeMemoMessage(currentUser.username, memo);
      if (!response.success || typeof response.result !== 'string') {
        throw new Error(response.message || response.error || 'This account cannot decrypt the selected memo.');
      }
      setSelectionToolResult(response.result.replace(/^#/, ''));
    } catch (error) {
      setSelectionToolError(error instanceof Error ? error.message : 'This account cannot decrypt the selected memo.');
    } finally {
      setSelectionToolBusy(false);
    }
  };

  const copySelectionToolResult = async () => {
    try {
      await copyTextToClipboard(selectionToolResult);
    } catch {
      setSelectionToolError('Could not copy the result to the clipboard.');
    }
  };

  const handleHighlightSelection = () => {
    if (selectionBubble.scope !== 'post') return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;

    try {
      const range = sel.getRangeAt(0);
      const contentRoot = bodyContainerRef.current;
      if (!contentRoot) return;

      const selectedMarks = Array.from(contentRoot.querySelectorAll<HTMLElement>('mark[data-post-highlight-id]'))
        .filter((mark) => {
          try { return range.intersectsNode(mark); } catch { return false; }
        });

      if (selectedMarks.length > 0) {
        const removedIds = new Set(selectedMarks.map((mark) => mark.dataset.postHighlightId).filter(Boolean));
        const groupMarks = Array.from(contentRoot.querySelectorAll<HTMLElement>('mark[data-post-highlight-id]'))
          .filter((mark) => removedIds.has(mark.dataset.postHighlightId));
        unwrapHighlightMarks(groupMarks);
        const nextHighlights = highlightedTexts.filter((item) => !removedIds.has(item.id));
        setHighlightedTexts(nextHighlights);
        onHighlightsChange?.(`${post.author}/${post.permlink}`, nextHighlights);
        setSelectionBubble((prev) => ({ ...prev, visible: false }));
        sel.removeAllRanges();
        return;
      }

      const selectedText = sel.toString().trim();
      if (!selectedText) return;
      const id = `post-highlight-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      const walker = document.createTreeWalker(contentRoot, NodeFilter.SHOW_TEXT);
      const selectedTextNodes: Text[] = [];
      while (walker.nextNode()) {
        const node = walker.currentNode as Text;
        const parent = node.parentElement;
        if (!parent || parent.closest('script, style, button, textarea, select, option, .nebulosa-code-copy-button')) continue;
        try {
          if (range.intersectsNode(node)) selectedTextNodes.push(node);
        } catch {
          // Ignore text nodes detached while the article is being refreshed.
        }
      }

      const segments = selectedTextNodes.map((node) => ({
        node,
        start: node === range.startContainer ? range.startOffset : 0,
        end: node === range.endContainer ? range.endOffset : node.length
      })).filter((segment) => segment.end > segment.start);

      if (segments.length === 0) return;

      segments.forEach((segment, index) => {
        const mark = document.createElement('mark');
        mark.className = 'post-user-highlight';
        mark.dataset.postHighlightId = id;
        if (index === 0) mark.id = id;

        const segmentRange = document.createRange();
        segmentRange.setStart(segment.node, segment.start);
        segmentRange.setEnd(segment.node, segment.end);
        segmentRange.surroundContents(mark);
      });
      const nextHighlights = [...highlightedTexts, { id, text: selectedText }];
      setHighlightedTexts(nextHighlights);
      onHighlightsChange?.(`${post.author}/${post.permlink}`, nextHighlights);
    } catch {
      // A selection crossing unsupported DOM boundaries cannot be safely marked.
    }

    setSelectionBubble((prev) => ({ ...prev, visible: false }));
    sel.removeAllRanges();
  };

  useEffect(() => {
    const currentPostKey = `${post.author}/${post.permlink}`;
    const handleRemove = (event: Event) => {
      const { postKey, id } = (event as CustomEvent<{ postKey?: string; id?: string }>).detail || {};
      if (postKey !== currentPostKey || !id) return;

      const root = bodyContainerRef.current;
      if (!root) return;
      const marks = Array.from(root.querySelectorAll<HTMLElement>('mark[data-post-highlight-id]'))
        .filter((mark) => mark.dataset.postHighlightId === id);
      unwrapHighlightMarks(marks);
      const next = highlightedTexts.filter((item) => item.id !== id);
      setHighlightedTexts(next);
      onHighlightsChange?.(currentPostKey, next);
    };
    const handleClear = (event: Event) => {
      const { postKey } = (event as CustomEvent<{ postKey?: string }>).detail || {};
      if (postKey !== currentPostKey) return;

      const root = bodyContainerRef.current;
      if (!root) return;
      unwrapHighlightMarks(Array.from(root.querySelectorAll<HTMLElement>('mark[data-post-highlight-id]')));
      setHighlightedTexts([]);
      onHighlightsChange?.(currentPostKey, []);
    };

    window.addEventListener('nebulosa:remove-post-highlight', handleRemove);
    window.addEventListener('nebulosa:clear-post-highlights', handleClear);
    return () => {
      window.removeEventListener('nebulosa:remove-post-highlight', handleRemove);
      window.removeEventListener('nebulosa:clear-post-highlights', handleClear);
    };
  }, [post.author, post.permlink, highlightedTexts, onHighlightsChange]);

  const onCloseRef = React.useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Nested dialogs and the image gallery own their Escape key.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (pendingExternalLink) setPendingExternalLink(null);
      else if (!quoteReplyOpen && !quoteDraftReviewOpen && galleryIndex === null
        && !document.querySelector('dialog[open], [aria-modal="true"]')) onCloseRef.current();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pendingExternalLink, quoteReplyOpen, quoteDraftReviewOpen, galleryIndex]);



  // Extract any 3Speak video IDs from current post body
  const threeSpeakVideoIds = useMemo(() => {
    return extract3SpeakVideoIds(currentPost.body || '');
  }, [currentPost.body]);

  // Track thumbnails from 3Speak API and metadata
  const [threeSpeakThumbnails, setThreeSpeakThumbnails] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    if (currentPost.json_metadata) {
      try {
        const meta = typeof currentPost.json_metadata === 'string'
          ? JSON.parse(currentPost.json_metadata)
          : currentPost.json_metadata;
        const thumb = meta?.video?.thumbnail || meta?.thumbnail || meta?.image?.[0];
        if (thumb && typeof thumb === 'string') {
          const ids = extract3SpeakVideoIds(currentPost.body || '');
          ids.forEach((id) => {
            initial[id] = thumb;
          });
        }
      } catch {}
    }
    return initial;
  });

  // Fetch 3Speak embed data for thumbnail detection so duplicate standalone images are removed
  useEffect(() => {
    if (threeSpeakVideoIds.length === 0) return;
    let active = true;

    threeSpeakVideoIds.forEach((id) => {
      // Check memory cache first
      const cached = getCached3SpeakData(id);
      if (cached?.thumbnail) {
        setThreeSpeakThumbnails((prev) => {
          if (prev[id] === cached.thumbnail) return prev;
          return { ...prev, [id]: cached.thumbnail! };
        });
      }

      // Fetch from API https://play.3speak.tv/api/embed?v=
      get3SpeakData(id).then((data) => {
        if (active && data?.thumbnail) {
          setThreeSpeakThumbnails((prev) => {
            if (prev[id] === data.thumbnail) return prev;
            return { ...prev, [id]: data.thumbnail! };
          });
        }
      });
    });

    return () => {
      active = false;
    };
  }, [threeSpeakVideoIds]);

  // Full-post translation state (free, markdown-preserved)
  const [activeTranslationLang, setActiveTranslationLang] = useState<string | null>(null);
  const [translatedBody, setTranslatedBody] = useState<string | null>(null);
  const [translatedTitle, setTranslatedTitle] = useState<string | null>(null);
  const [isTranslating, setIsTranslating] = useState<boolean>(false);
  const [translationProgress, setTranslationProgress] = useState<number>(0);
  const [translationError, setTranslationError] = useState<string | null>(null);
  const commentTargetLanguage = activeTranslationLang ?? locale;

  // Reset translation when moving between different posts
  useEffect(() => {
    setActiveTranslationLang(null);
    setTranslatedBody(null);
    setTranslatedTitle(null);
    setIsTranslating(false);
    setTranslationProgress(0);
    setTranslationError(null);
  }, [post.author, post.permlink]);

  const handleTranslatePost = async (langCode: string) => {
    if (!currentPost.body || isTranslating) return;
    setIsTranslating(true);
    setTranslationProgress(10);
    setTranslationError(null);

    try {
      // 1. Translate title in parallel if available
      const titlePromise = currentPost.title && !currentPost.title.startsWith('Re:')
        ? translateText(currentPost.title, langCode).catch(() => currentPost.title)
        : Promise.resolve(currentPost.title);

      // 2. Translate body while preserving Markdown structure
      const bodyPromise = translateMarkdown(currentPost.body, langCode, (percent) => {
        setTranslationProgress(Math.max(10, percent));
      });

      const [newTitle, newBody] = await Promise.all([titlePromise, bodyPromise]);

      setTranslatedTitle(newTitle);
      setTranslatedBody(newBody);
      setActiveTranslationLang(langCode);
      setTranslationProgress(100);
    } catch (err: any) {
      console.error('Translation failed:', err);
      setTranslationError('Could not translate post at this moment. Please try again.');
    } finally {
      setIsTranslating(false);
    }
  };

  const handleResetOriginalPost = () => {
    setActiveTranslationLang(null);
    setTranslatedBody(null);
    setTranslatedTitle(null);
    setTranslationError(null);
  };

  // Determine current active body (original or translated)
  const activeBodyContent = translatedBody || currentPost.body || '';

  // Parse HTML and headings safely with DOMPurify, stripping duplicate 3Speak video thumbnail images
  const { html: safeHtmlContent, headings } = useMemo(() => {
    return markdownToSafeHtmlWithHeadings(activeBodyContent, {
      threeSpeakThumbnails,
      jsonMetadata: currentPost.json_metadata,
      preserveImageFlow: true
    });
  }, [activeBodyContent, threeSpeakThumbnails, currentPost.json_metadata]);

  // DOM safeguard: Hide any standalone <img> that matches the 3Speak video thumbnail
  useEffect(() => {
    const container = bodyContainerRef.current;
    if (!container || threeSpeakVideoIds.length === 0) return;

    const images = container.querySelectorAll('img');
    images.forEach((img) => {
      // Never hide images inside the video facade itself (which is the poster!)
      if (img.closest('.nebulosa-lazy-video-facade, .nebulosa-video-container')) return;

      const src = img.getAttribute('src') || '';
      const orig = img.getAttribute('data-original-src') || '';

      for (const id of threeSpeakVideoIds) {
        const thumb = threeSpeakThumbnails[id] || getCached3SpeakData(id)?.thumbnail;
        if (is3SpeakThumbnail(src, thumb, id) || is3SpeakThumbnail(orig, thumb, id)) {
          img.style.display = 'none';
          const parent = img.parentElement;
          if (parent && (parent.tagName === 'P' || parent.tagName === 'DIV' || parent.tagName === 'CENTER')) {
            if (parent.children.length === 1 && !parent.textContent?.trim()) {
              parent.style.display = 'none';
            }
          }
        }
      }
    });
  }, [safeHtmlContent, threeSpeakVideoIds, threeSpeakThumbnails]);

  // Inform parent / sidebar about extracted headings
  useEffect(() => {
    if (onHeadingsExtracted) {
      onHeadingsExtracted(headings);
    }
  }, [headings, onHeadingsExtracted]);

  // The fixed profile reader has its own scrollport; other posts use the page.
  useEffect(() => {
    const container = scrollContainer?.current;
    const scrollport = container ?? window;
    const handleScroll = () => {
      const top = container?.scrollTop ?? window.scrollY;
      const max = container ? container.scrollHeight - container.clientHeight
        : document.documentElement.scrollHeight - window.innerHeight;
      setScrolledDown(top > 240);
      setReadingProgress(max > 0 ? Math.min(100, Math.max(0, Math.round((top / max) * 100))) : 0);
    };

    handleScroll();
    scrollport.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleScroll);
    const observer = new ResizeObserver(handleScroll);
    if (articleRef.current) observer.observe(articleRef.current);
    if (container) observer.observe(container);
    return () => {
      scrollport.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleScroll);
      observer.disconnect();
    };
  }, [scrollContainer]);

  // Comment context state
  const isComment = Boolean(post.parent_author && post.parent_author.length > 0) || (post.depth !== undefined && post.depth > 0);
  const isScamAlertCommentPost = isComment && hasScamCommentSignals(post.body || '', safeHtmlContent);
  const displayedSafeHtmlContent = isScamAlertCommentPost
    ? disableExternalCommentLinks(safeHtmlContent)
    : safeHtmlContent;

  useEffect(() => {
    setHighlightedTexts([]);
    onHighlightsChange?.(`${post.author}/${post.permlink}`, []);
  }, [post.author, post.permlink, displayedSafeHtmlContent, onHighlightsChange]);

  useEffect(() => {
    const container = bodyContainerRef.current;
    if (!container) return;

    container.querySelectorAll<HTMLPreElement>('pre').forEach((pre) => {
      if (pre.closest('.nebulosa-code-block')) return;

      const wrapper = document.createElement('div');
      wrapper.className = 'nebulosa-code-block';
      const copyButton = document.createElement('button');
      copyButton.type = 'button';
      copyButton.className = 'nebulosa-code-copy-button';
      copyButton.dataset.copyCode = 'true';
      copyButton.append(createCopyIcon());
      copyButton.setAttribute('aria-label', 'Duplicate code block');

      pre.parentNode?.insertBefore(wrapper, pre);
      wrapper.append(pre, copyButton);
    });

    return () => {
      container.querySelectorAll<HTMLElement>('.nebulosa-code-block').forEach((wrapper) => {
        const pre = wrapper.querySelector('pre');
        if (pre) wrapper.replaceWith(pre);
      });
    };
  }, [displayedSafeHtmlContent]);

  const isPeakSnap = useMemo(() => {
    if (!isComment) return false;
    const pAuthor = post.parent_author?.toLowerCase() || '';
    const pPerm = post.parent_permlink?.toLowerCase() || '';
    const cat = post.category?.toLowerCase() || '';
    return (
      pAuthor === 'peak.snaps' ||
      cat === 'peak-snaps' ||
      pPerm.includes('peak-snaps') ||
      pPerm.startsWith('snap-')
    );
  }, [isComment, post.parent_author, post.parent_permlink, post.category]);

  const isEcencyWave = useMemo(() => {
    if (!isComment) return false;
    const pAuthor = post.parent_author?.toLowerCase() || '';
    const pPerm = post.parent_permlink?.toLowerCase() || '';
    const cat = post.category?.toLowerCase() || '';
    return (
      pAuthor === 'ecency.waves' ||
      pAuthor === 'ecency.stats' ||
      cat === 'ecency-waves' ||
      pPerm.includes('ecency-wave') ||
      pPerm.startsWith('wave-')
    );
  }, [isComment, post.parent_author, post.parent_permlink, post.category]);

  const isMicroblog = isPeakSnap || isEcencyWave;
  const isContainerParent = ['peak.snaps', 'ecency.waves', 'ecency.stats'].includes(
    (post.parent_author || '').toLowerCase()
  );

  const [parentPost, setParentPost] = useState<HivePost | null>(null);
  const [loadingParent, setLoadingParent] = useState<boolean>(false);

  // Load the actual parent comment when it belongs to a person. Container
  // accounts are metadata roots; showing their body would obscure the reply.
  useEffect(() => {
    if (isComment && !isContainerParent && post.parent_author && post.parent_permlink) {
      let isMounted = true;
      setLoadingParent(true);
      getPost(post.parent_author, post.parent_permlink)
        .then((p) => {
          if (isMounted) {
            setParentPost(p);
            setLoadingParent(false);
          }
        })
        .catch(() => {
          if (isMounted) setLoadingParent(false);
        });
      return () => {
        isMounted = false;
      };
    } else {
      setParentPost(null);
      setLoadingParent(false);
    }
  }, [isComment, isContainerParent, post.parent_author, post.parent_permlink]);

  const { isFollowing, setFollowingUsersList, mutedUsersLoading } = useAuth();
  const { config: contentFilterConfig, addFilterAuthor, removeFilterAuthor, isAuthorHidden } = useContentFilter();
  const [followLoading, setFollowLoading] = useState<string | null>(null);

  const handleToggleFollowAuthor = async (targetAuthor: string) => {
    if (!currentUser) {
      if (onRequireLogin) onRequireLogin();
      else window.dispatchEvent(new CustomEvent('nebulosa:open-login'));
      return;
    }
    const cleanTarget = targetAuthor.trim().toLowerCase().replace(/^@/, '');
    const currentlyFollowing = isFollowing(cleanTarget);
    setFollowLoading(cleanTarget);

    try {
      const res = currentlyFollowing
        ? await KeychainService.unfollowUser(currentUser.username, cleanTarget)
        : await KeychainService.followUser(currentUser.username, cleanTarget);

      if (res.success) {
        setFollowingUsersList((prev) => {
          if (currentlyFollowing) {
            return prev.filter((u) => u.toLowerCase() !== cleanTarget);
          } else {
            return [...prev, cleanTarget];
          }
        });
      } else {
        alert(res.message || res.error || 'Failed to update follow status.');
      }
    } catch (err: any) {
      alert(err?.message || 'Keychain error.');
    } finally {
      setFollowLoading(null);
    }
  };

  const handleToggleMuteAuthor = (targetAuthor: string) => {
    const cleanTarget = targetAuthor.trim().toLowerCase().replace(/^@/, '');
    const isMuted = contentFilterConfig.authors.includes(cleanTarget);
    if (isMuted) {
      removeFilterAuthor(cleanTarget);
    } else {
      addFilterAuthor(cleanTarget);
    }
  };

  // State for expanding long parent comments in quote container

  // Keychain Reblog state and handler
  const [isReblogging, setIsReblogging] = useState(false);
  const [hasReblogged, setHasReblogged] = useState(() => {
    if (currentUser?.username && post.reblogged_by) {
      return post.reblogged_by.some(
        (u: any) => (typeof u === 'string' ? u : u?.account || '').toLowerCase() === currentUser.username.toLowerCase()
      );
    }
    return false;
  });

  const handleReblog = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!currentUser) {
      if (onRequireLogin) onRequireLogin();
      else window.dispatchEvent(new CustomEvent('nebulosa:open-login'));
      return;
    }
    if (isReblogging || hasReblogged) return;
    const confirmed = window.confirm(`Reblog "@${post.author}/${post.permlink}" to your followers?`);
    if (!confirmed) return;

    setIsReblogging(true);
    try {
      const res = await KeychainService.reblog(currentUser.username, post.author, post.permlink);
      if (res.success) {
        setHasReblogged(true);
      } else {
        alert(res.message || res.error || 'Reblog was not completed in Keychain.');
      }
    } catch (err: any) {
      alert(err?.message || 'Reblog request failed.');
    } finally {
      setIsReblogging(false);
    }
  };

  // Discussion is loaded without an observer. Hivemind drops the thread for
  // some accounts when that argument is set. A generation counter drops
  // responses from a post the reader has already left.
  const discussionGen = useRef(0);
  const fetchDiscussion = useCallback((forceRefresh = false) => {
    const gen = ++discussionGen.current;
    setLoadingDiscussion(true);
    getDiscussion(post.author, post.permlink, forceRefresh)
      .then((data) => {
        if (gen !== discussionGen.current) return;
        setDiscussion(data || {});
        setLoadingDiscussion(false);
      })
      .catch(() => {
        if (gen !== discussionGen.current) return;
        setLoadingDiscussion(false);
      });
  }, [post.author, post.permlink]);

  useEffect(() => {
    fetchDiscussion(false);
  }, [fetchDiscussion]);

  // Check if current user has already voted
  useEffect(() => {
    if (currentUser?.username && post.active_votes) {
      const alreadyVoted = post.active_votes.some(
        v => v.voter.toLowerCase() === currentUser.username.toLowerCase()
      );
      if (alreadyVoted) setHasVoted(true);
    }
  }, [currentUser?.username, post.active_votes]);

  const scrollToComments = () => {
    const el = commentsRef.current;
    if (!el) return;
    const container = scrollContainer?.current;
    const top = el.getBoundingClientRect().top;
    if (container) {
      container.scrollTo({ top: container.scrollTop + top - container.getBoundingClientRect().top - 12, behavior: 'smooth' });
    } else {
      window.scrollTo({ top: top + window.scrollY - 75, behavior: 'smooth' });
    }
  };

  const selectPostTag = (tag: string) => {
    onSelectTag(tag);
    // The profile overlay's caller already navigates away from the reader.
    if (!scrollContainer) onClose();
  };

  const avatarUrl = getHiveAvatarUrl(post.author, 'medium');
  const postDate = formatPostDate(post.created);
  const postTags = extractPostTags(post);

  const handleCopyLink = () => {
    const url = `https://ecency.com/@${post.author}/${post.permlink}`;
    navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleVoteSubmit = async () => {
    if (!currentUser) {
      if (onRequireLogin) onRequireLogin();
      return;
    }

    setVoteLoading(true);
    try {
      const weightPoints = Math.round(voteWeight * 100); // 100% = 10000
      const res = await KeychainService.vote(currentUser.username, post.author, post.permlink, weightPoints);
      if (res.success) {
        setHasVoted(true);
        setShowVoteSlider(false);
      } else {
        alert(res.message || 'Unable to broadcast vote via Keychain');
      }
    } catch (err: any) {
      alert(err.message || 'Vote failed');
    } finally {
      setVoteLoading(false);
    }
  };

  const publishCommentText = async (body: string): Promise<boolean> => {
    if (!body.trim() || commentLoading) return false;
    if (!currentUser) {
      if (onRequireLogin) onRequireLogin();
      return false;
    }
    if (currentUser.isDemo) {
      alert('Demo mode is read-only. Connect with Hive Keychain to publish.');
      return false;
    }

    setCommentLoading(true);
    try {
      let publishedBody = body.trim();
      if (encryptComment) {
        const recipient = encryptCommentRecipient.trim().replace(/^@/, '').toLowerCase();
        if (!/^[a-z][a-z0-9.-]{2,15}$/.test(recipient)) {
          alert('Enter a valid Hive account name to encrypt this comment.');
          return false;
        }
        const encrypted = await KeychainService.encodeMemoMessage(currentUser.username, recipient, publishedBody);
        if (!encrypted.success || typeof encrypted.result !== 'string' || !encrypted.result.startsWith('#')) {
          alert(encrypted.message || encrypted.error || 'Hive Keychain could not encrypt this comment. Nothing was published.');
          return false;
        }
        publishedBody = encrypted.result;
      }

      const res = await KeychainService.postComment(
        currentUser.username,
        post.author,
        post.permlink,
        publishedBody
      );

      if (res.success) {
        setCommentSuccess(true);
        setTimeout(() => setCommentSuccess(false), 4000);
        fetchDiscussion(true);
        return true;
      } else {
        alert(res.message || 'Could not post comment via Keychain');
        return false;
      }
    } catch (err: any) {
      alert(err.message || 'Comment broadcast failed');
      return false;
    } finally {
      setCommentLoading(false);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await publishCommentText(newCommentBody)) {
      setNewCommentBody('');
      setCommentComposerFocused(false);
      setShowCommentEmojiPicker(false);
      setQuoteDraftCount(0);
    }
  };

  const insertCommentEmoji = (emoji: string) => {
    const textarea = commentTextareaRef.current;
    const start = textarea?.selectionStart ?? newCommentBody.length;
    const end = textarea?.selectionEnd ?? start;
    const nextBody = `${newCommentBody.slice(0, start)}${emoji}${newCommentBody.slice(end)}`;
    const nextCursor = start + emoji.length;
    setNewCommentBody(nextBody);
    setCommentComposerFocused(true);
    setShowCommentEmojiPicker(false);
    requestAnimationFrame(() => {
      textarea?.focus();
      textarea?.setSelectionRange(nextCursor, nextCursor);
    });
  };

  const handleAddQuoteToDraft = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quotedSelection.trim() || !quoteReplyText.trim()) return;

    const formattedQuote = quotedSelection
      .split('\n')
      .map((line) => `> ${line}`)
      .join('\n');
    const quoteReply = `${formattedQuote}\n\n${quoteReplyText.trim()}`;
    setNewCommentBody((draft) => draft.trim() ? `${draft.trim()}\n\n\n${quoteReply}` : quoteReply);
    setQuoteDraftCount((count) => count + 1);
    setQuoteReplyOpen(false);
    setQuotedSelection('');
    setQuoteReplyText('');
  };

  const handlePublishQuoteDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await publishCommentText(newCommentBody)) {
      setNewCommentBody('');
      setCommentComposerFocused(false);
      setShowCommentEmojiPicker(false);
      setQuoteDraftCount(0);
      setQuoteDraftReviewOpen(false);
      window.setTimeout(scrollToComments, 350);
    }
  };

  const handleSendTip = async () => {
    if (!currentUser) {
      if (onRequireLogin) onRequireLogin();
      return;
    }

    setTipLoading(true);
    try {
      const res = await KeychainService.tip(
        currentUser.username,
        post.author,
        parseFloat(tipAmount).toFixed(3),
        tipMemo,
        tipCurrency
      );

      if (res.success) {
        setTipNotice(`Successfully sent ${tipAmount} ${tipCurrency} tip to @${post.author}!`);
        setTimeout(() => {
          setTipNotice(null);
          setShowTipModal(false);
        }, 3000);
      } else {
        alert(res.message || 'Tip transfer failed');
      }
    } catch (err: any) {
      alert(err.message || 'Tip failed');
    } finally {
      setTipLoading(false);
    }
  };

  const comments = useMemo((): HivePost[] => {
    const key = `${post.author}/${post.permlink}`;
    const root = discussion[key] || post;
    let list: HivePost[] = [];
    if (root.replies && root.replies.length > 0) {
      list = root.replies
        .map((replyKey) => discussion[replyKey])
        .filter((p): p is HivePost => !!p);
    } else {
      list = Object.values(discussion).filter(
        item => item.parent_author === post.author && item.parent_permlink === post.permlink
      );
    }
    return list.filter(p => !isAuthorHidden(p.author));
  }, [discussion, post, isAuthorHidden]);

  const sortedComments = useMemo(() => [...comments].sort((a, b) => {
    const difference = getCommentTimestamp(a.created) - getCommentTimestamp(b.created);
    return commentSort === 'newest' ? -difference : difference;
  }), [comments, commentSort]);
  const totalCommentsCount = useMemo(() => {
    const key = `${post.author}/${post.permlink}`;
    const discussionComments = Object.keys(discussion).filter(k => k !== key).length;
    return Math.max(post.children || 0, discussionComments);
  }, [post.children, post.author, post.permlink, discussion]);
  const totalVotesCount = (post.stats?.total_votes || post.active_votes?.length || 0) + (hasVoted ? 1 : 0);
  const canManageAuthor = !currentUser || currentUser.username.toLowerCase() !== post.author.toLowerCase();
  const authorFollowing = isFollowing(post.author);
  const authorMuted = contentFilterConfig.authors.includes(post.author.toLowerCase());
  const authorAction = 'grid size-11 shrink-0 place-items-center rounded-xl transition focus-visible:outline-2 focus-visible:outline-blue-500 disabled:opacity-50 sm:size-7 sm:rounded-lg';
  const headerAction = 'inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-xl text-slate-600 transition hover:bg-blue-50 hover:text-blue-700 focus-visible:outline-2 focus-visible:outline-blue-500 max-sm:border max-sm:border-slate-200/80 max-sm:bg-white sm:h-8 sm:min-w-8 sm:rounded-lg dark:text-slate-300 dark:hover:bg-blue-950/50 dark:hover:text-blue-300 max-sm:dark:border-slate-700 max-sm:dark:bg-slate-900';

  if (mutedUsersLoading) return <div role="status" className="p-6 text-center text-sm text-slate-500">Loading moderation preferences…</div>;
  if (isAuthorHidden(post.author)) return <div className="p-6 text-center text-sm text-slate-500"><p>This account is muted.</p><button onClick={onClose} className="mt-3 text-blue-500">Back</button></div>;

  return (
    <article
      id="in-place-post-reader"
      ref={articleRef}
      data-profile-theme={profileAppearance?.themeId}
      className={`bg-white dark:bg-slate-900 ${profileAppearance ? 'rounded-3xl shadow-lg border' : 'rounded-none sm:rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.03)] dark:shadow-none border-0 sm:border'} border-gray-100/70 dark:border-slate-800 flex flex-col w-full animate-in fade-in duration-200 relative`}
      style={profileAppearance ? {
        backgroundColor: profileAppearance.cardBackgroundColor || undefined,
        color: profileAppearance.textColor || undefined,
        borderColor: profileAppearance.accentColor ? `${profileAppearance.accentColor}35` : undefined
      } : undefined}
    >
      {/* Top Reading Progress Line */}
      <div
        className={`h-1 sticky top-0 z-30 transition-all duration-150 ${scrollContainer ? '' : 'md:top-16'} ${profileAppearance ? '' : 'bg-gradient-to-r from-blue-500 to-indigo-600'}`}
        style={{
          width: `${readingProgress}%`,
          background: profileAppearance?.accentColor
            ? `linear-gradient(90deg, ${profileAppearance.accentColor}, ${profileAppearance.accentColor}88)`
            : undefined
        }}
      />

      {/* ================= POST CONTENT AREA ================= */}
      <div className="w-full max-w-full space-y-4 px-2 py-4 sm:px-4 sm:py-5">

        {/* ================= EDITORIAL TITLE PANEL ================= */}
        {(() => {
          const primaryTagOrCommunity =
            post.community_title || (post.community ? post.community : post.category) || 'blog';
          const normalizedPrimary = primaryTagOrCommunity.toLowerCase().replace(/^#/, '');
          const compactTags = postTags
            .filter((tag) => tag !== normalizedPrimary && tag !== post.community?.toLowerCase() && tag !== post.category?.toLowerCase())
            .slice(0, 4);

          return (
            <div
              className="relative mb-1 flex flex-col items-start gap-2 border-b border-slate-200 pb-3 dark:border-slate-700"
              style={{ borderColor: profileAppearance?.accentColor ? `${profileAppearance.accentColor}35` : undefined }}
            >
              {!isComment && <div className="flex flex-wrap items-center gap-1.5">
                <CommunityLink
                  name={post.community || post.category || 'blog'}
                  onSelectTag={selectPostTag}
                  className="inline-flex min-h-7 max-w-[150px] items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-1 text-xs font-semibold text-blue-700 shadow-sm transition duration-150 hover:-translate-y-px hover:border-blue-300 hover:bg-blue-100 hover:shadow dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-300 dark:hover:border-blue-800 dark:hover:bg-blue-950/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-1 dark:focus-visible:ring-offset-slate-900"
                  style={profileAppearance?.accentColor ? { borderColor: `${profileAppearance.accentColor}45`, color: profileAppearance.accentColor } : undefined}
                  title={`View #${primaryTagOrCommunity}`}
                >
                  <Hash className="h-3 w-3 shrink-0" />
                  <span className="truncate capitalize">{primaryTagOrCommunity.replace(/^#/, '')}</span>
                </CommunityLink>
                {compactTags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => selectPostTag(tag)}
                    className="inline-flex min-h-7 max-w-[120px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-1 text-xs font-medium text-slate-600 shadow-sm transition duration-150 hover:-translate-y-px hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 hover:shadow dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:border-blue-800 dark:hover:bg-blue-950/40 dark:hover:text-blue-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-1 dark:focus-visible:ring-offset-slate-900"
                    title={`View #${tag}`}
                  >
                    <Hash className="h-3 w-3 shrink-0 text-slate-400" />
                    <span className="truncate">{tag}</span>
                  </button>
                ))}
              </div>}

              {/* Title case and a controlled measure make long headings easier to scan. */}
              <h1
                className="m-0 w-full max-w-none break-words text-[1.75rem] font-bold leading-[1.14] tracking-[-0.035em] text-slate-950 dark:text-white sm:text-[2.25rem] sm:leading-tight"
                title={translatedTitle || post.title}
                style={{ color: profileAppearance?.textColor || undefined }}
              >
                {translatedTitle || post.title || `Reply by @${post.author}`}
              </h1>
              {!isComment && !isBodyLoading && displayedSafeHtmlContent.trim() && (
                <PostListen
                  key={`${post.author}/${post.permlink}/${activeTranslationLang ?? 'original'}`}
                  title={translatedTitle || currentPost.title}
                  html={displayedSafeHtmlContent}
                  suggestedVoice={suggestSpeechVoice(currentPost.json_metadata, activeTranslationLang)}
                />
              )}
            </div>
          );
        })()}

        <PostCommunityLabels post={fullPost || post} />
        {/* Parent context: identify the comment being answered without repeating the root container. */}
        {isComment && !isAuthorHidden(parentPost?.author || post.parent_author || '') && (
          <section className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3 sm:p-4 dark:border-slate-700 dark:bg-slate-800/50">
            <div className="flex items-start gap-3">
              <img
                src={getHiveAvatarUrl(parentPost?.author || post.parent_author || '', 'small')}
                alt=""
                className="mt-0.5 h-9 w-9 shrink-0 rounded-full bg-white object-cover ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700"
                onError={handleImageFallback}
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                  <span className="font-semibold text-slate-500 dark:text-slate-400">
                    {isContainerParent ? 'Snap/Wave container' : 'Replying to'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectAuthor(parentPost?.author || post.parent_author || '')}
                    className="font-semibold text-slate-800 hover:text-blue-700 hover:underline dark:text-slate-100 dark:hover:text-blue-300"
                  >
                    @{parentPost?.author || post.parent_author}
                  </button>
                  {parentPost?.created && (
                    <span className="text-slate-400 dark:text-slate-500">· {formatPostDate(parentPost.created).relative}</span>
                  )}
                </div>

                {parentPost ? (
                  <div className="mt-1.5 min-w-0">
                    {parentPost.body && (
                      <p className="mt-1 line-clamp-2 break-words text-sm leading-5 text-slate-600 dark:text-slate-300">
                        {getPostSnippet(parentPost.body, 220)}
                      </p>
                    )}
                  </div>
                ) : loadingParent ? (
                  <div className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Loading parent comment…</span>
                  </div>
                ) : (
                  <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
                    {isContainerParent ? 'Snap/Wave container reference' : 'Parent comment reference'}
                  </p>
                )}
              </div>

              {onSelectPost && post.parent_author && post.parent_permlink && (
                <button
                  type="button"
                  onClick={() => onSelectPost(parentPost || {
                    post_id: 0,
                    author: post.parent_author!,
                    permlink: post.parent_permlink!,
                    category: post.category || '',
                    title: '',
                    body: '',
                    json_metadata: {},
                    created: '',
                    depth: isContainerParent ? 0 : 1,
                    children: 0,
                    net_rshares: 0,
                    is_paidout: false,
                    payout: 0,
                    pending_payout_value: '0.000 HBD',
                    author_reputation: 0
                  })}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-blue-300 hover:text-blue-700 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-blue-700 dark:hover:text-blue-300"
                  title="Open the comment this post replies to"
                >
                  <span className="hidden sm:inline">Open {parentPost?.depth ? 'comment' : isContainerParent ? 'container' : 'post'}</span>
                  <span className="sm:hidden">Open</span>
                  <ArrowLeft className="h-3.5 w-3.5 rotate-180" />
                </button>
              )}
            </div>
          </section>
        )}

        <div className="min-w-0 max-sm:rounded-2xl max-sm:border max-sm:border-slate-200/80 max-sm:bg-slate-50/70 sm:flex sm:flex-wrap sm:items-center sm:gap-x-4 sm:gap-y-2 sm:pb-1 max-sm:dark:border-slate-800 max-sm:dark:bg-slate-950/50">
          <div className="flex min-w-0 items-center gap-2.5 max-sm:p-2.5 sm:flex-1">
            <button
              type="button"
              onClick={() => onSelectAuthor(post.author)}
              className="group block shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-blue-500"
              title={`View @${post.author} profile`}
            >
              <img
                src={avatarUrl}
                alt={post.author}
                className="size-11 rounded-full bg-slate-100 object-cover ring-1 ring-white shadow-sm transition group-hover:ring-blue-300 sm:size-8 dark:bg-slate-800 dark:ring-slate-900"
                onError={handleImageFallback}
              />
            </button>

            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <button
                  type="button"
                  onClick={() => onSelectAuthor(post.author)}
                  className="max-w-full truncate rounded text-left text-base font-semibold leading-tight text-slate-900 transition hover:text-blue-700 focus-visible:outline-2 focus-visible:outline-blue-500 sm:text-sm dark:text-white dark:hover:text-blue-300"
                >
                  @{post.author}
                </button>
                <BlacklistFlair username={post.author} />
                <CommunityUserFlair post={fullPost || post} />
                {isComment && (
                  <span className="shrink-0 rounded-md bg-violet-50 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700 dark:bg-violet-950/40 dark:text-violet-300">
                    Comment
                  </span>
                )}
              </div>

              <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 sm:text-[11px] dark:text-slate-400">
                <span className="inline-flex items-center gap-1 whitespace-nowrap" title={postDate.full}><Clock className="size-3 shrink-0" />{postDate.relative}</span>
                {(post.community_title || post.community) && (
                  <CommunityLink
                    name={post.community || post.category}
                    onSelectTag={selectPostTag}
                    className="inline-flex min-w-0 max-w-full items-center gap-1 font-medium text-blue-700 hover:text-blue-800 sm:max-w-[130px] dark:text-blue-300 dark:hover:text-blue-200"
                    title="View Community"
                  >
                    <Layers className="size-3 shrink-0" />
                    <span className="truncate">{post.community_title || post.community}</span>
                  </CommunityLink>
                )}
              </div>
            </div>

            {canManageAuthor && (
              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => handleToggleFollowAuthor(post.author)}
                  disabled={followLoading === post.author.toLowerCase()}
                  className={`${authorAction} ${authorFollowing ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300' : 'bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-950/50 dark:text-blue-300'}`}
                  title={authorFollowing ? 'Unfollow author' : 'Follow author'}
                  aria-label={authorFollowing ? 'Unfollow author' : 'Follow author'}
                >
                  {authorFollowing ? <Check aria-hidden="true" className="size-4" /> : <Plus aria-hidden="true" className="size-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleMuteAuthor(post.author)}
                  className={`${authorAction} ${authorMuted ? 'bg-rose-100 text-rose-600 dark:bg-rose-950/50 dark:text-rose-300' : 'text-slate-500 hover:bg-slate-100 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-slate-800'}`}
                  title={authorMuted ? 'Unmute author' : 'Mute author'}
                  aria-label={authorMuted ? 'Unmute author' : 'Mute author'}
                >
                  <VolumeX aria-hidden="true" className="size-4" />
                </button>
              </div>
            )}
          </div>

          <div className="relative flex min-w-0 items-center gap-1 max-sm:border-t max-sm:border-slate-200/80 max-sm:p-2 sm:ml-auto sm:shrink-0 max-sm:dark:border-slate-800">
            <PostTranslatorDropdown
              currentLanguage={activeTranslationLang}
              isTranslating={isTranslating}
              translationProgress={translationProgress}
              onSelectLanguage={handleTranslatePost}
              onResetOriginal={handleResetOriginalPost}
            />
            <button
              type="button"
              onClick={scrollToComments}
              className={`${headerAction} px-1.5 text-xs font-semibold tabular-nums ${isComment ? 'max-sm:hidden' : ''}`}
              title={`Jump directly to ${totalCommentsCount} comments`}
              aria-label={`${totalCommentsCount} comments`}
            >
              <MessageSquare className="h-4 w-4" />
              <span>{totalCommentsCount}</span>
            </button>
            <a
              href={`https://hiveblocks.com/${encodeURIComponent(post.category || 'hive')}/@${encodeURIComponent(post.author)}/${encodeURIComponent(post.permlink)}`}
              target="_blank"
              rel="noopener noreferrer"
              className={headerAction}
              title="View on HiveBlocks Explorer"
              aria-label="View on HiveBlocks Explorer"
            >
              <ExternalLink className="h-4 w-4" />
            </a>
            <button
              type="button"
              onClick={handleCopyLink}
              className={headerAction}
              title={copied ? 'Link copied' : 'Copy post link'}
              aria-label={copied ? 'Link copied' : 'Copy post link'}
            >
              {copied ? <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" /> : <Share2 className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              className={headerAction}
              title="Close post (Esc)"
              aria-label="Close post"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Translation active notification banner */}
        {activeTranslationLang && (
          <div className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-blue-50/90 dark:bg-blue-950/40 border border-blue-200/80 dark:border-blue-900/60 text-xs text-blue-900 dark:text-blue-200 shadow-2xs">
            <div className="flex items-center gap-2">
              <span className="text-sm">
                {POPULAR_TRANSLATION_LANGUAGES.find((l) => l.code === activeTranslationLang)?.flag || '🌐'}
              </span>
              <span>
                Translated to{' '}
                <strong className="font-bold">
                  {POPULAR_TRANSLATION_LANGUAGES.find((l) => l.code === activeTranslationLang)?.name || activeTranslationLang}
                </strong>
                . Markdown formatting, code, images, and links preserved.
              </span>
            </div>
            <button
              type="button"
              onClick={handleResetOriginalPost}
              className="text-xs font-bold text-blue-700 dark:text-blue-300 hover:text-blue-900 dark:hover:text-blue-100 hover:underline cursor-pointer flex-shrink-0"
            >
              Show original
            </button>
          </div>
        )}

        {/* Translation error notice if any */}
        {translationError && (
          <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between">
            <span>{translationError}</span>
            <button
              type="button"
              onClick={() => setTranslationError(null)}
              className="font-bold hover:underline cursor-pointer ml-2"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Main Article Body (DOMPurify protected) */}
        {isBodyLoading ? (
          <div className="space-y-4 py-8 animate-pulse">
            <div className="flex items-center gap-2 text-xs font-semibold text-blue-600 dark:text-blue-400">
              <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-blue-400" />
              <span>Loading full story content from Hive blockchain...</span>
            </div>
            <div className="h-4 bg-gray-200 dark:bg-slate-800 rounded w-full" />
            <div className="h-4 bg-gray-200 dark:bg-slate-800 rounded w-5/6" />
            <div className="h-4 bg-gray-200 dark:bg-slate-800 rounded w-4/6" />
            <div className="h-48 bg-gray-100 dark:bg-slate-800/60 rounded-2xl w-full" />
            <div className="h-4 bg-gray-200 dark:bg-slate-800 rounded w-full" />
            <div className="h-4 bg-gray-200 dark:bg-slate-800 rounded w-3/4" />
          </div>
        ) : (
          <div
            id="sanitized-post-body"
            ref={bodyContainerRef}
            onClick={handleBodyClick}
            onAuxClick={handleContentAuxClick}
            className="article-body w-full max-w-none break-words pt-0 text-[16px] leading-relaxed text-slate-700 dark:text-slate-200 sm:text-[17px] select-text"
          >
            {isScamAlertCommentPost && <ScamAlertNotice />}
            {displayedSafeHtmlContent && displayedSafeHtmlContent.trim().length > 0 ? (
              <div
                className={isScamAlertCommentPost ? 'scam-alert-comment' : ''}
                dangerouslySetInnerHTML={{ __html: displayedSafeHtmlContent }}
              />
            ) : loadBodyError ? (
              <div className="py-8 text-center space-y-3">
                <p className="text-sm text-gray-500 dark:text-slate-400">
                  Unable to load content from the Hive blockchain at this moment.
                </p>
                <button
                  type="button"
                  onClick={retryFullPost}
                  className="px-4 py-1.5 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-xs font-semibold transition cursor-pointer"
                >
                  Retry Loading
                </button>
              </div>
            ) : (
              <p className="text-sm italic text-gray-400 dark:text-slate-500 py-4">
                No story content found.
              </p>
            )}
          </div>
        )}
        {/* Beneficiaries if present */}
        {post.beneficiaries && post.beneficiaries.length > 0 && (
          <div className="p-3.5 rounded-2xl bg-gray-50/80 dark:bg-slate-800/60 text-xs text-gray-500 dark:text-slate-400 space-y-1">
            <span className="font-semibold text-gray-700 dark:text-slate-300">Beneficiaries:</span>
            <div className="flex flex-wrap gap-2 pt-1">
              {post.beneficiaries.map(b => (
                <span key={b.account} className="bg-white dark:bg-slate-900 px-2.5 py-0.5 rounded-lg text-gray-600 dark:text-slate-300 border border-gray-100 dark:border-slate-700 shadow-xs">
                  @{b.account} ({(b.weight / 100).toFixed(1)}%)
                </span>
              ))}
            </div>
          </div>
        )}

        {/* ================= BOTTOM ENGAGEMENT & VOTING BAR ================= */}
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/80 p-2 dark:border-slate-700 dark:bg-slate-900/50">

          {/* 1. Upvote Button with Keychain Slider Popover (Mobile 1st, Desktop grouped right) */}
          <div className="relative order-2 sm:ml-auto">
            <button
              id="keychain-vote-btn"
              onClick={() => setShowVoteSlider(!showVoteSlider)}
              disabled={voteLoading}
              className={`h-9 flex items-center justify-center gap-2 px-3 rounded-lg text-sm font-semibold transition shadow-sm cursor-pointer ${
                hasVoted
                  ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900/70'
                  : 'bg-blue-600 hover:bg-blue-700 text-white border border-blue-600 hover:border-blue-700'
              }`}
              title={hasVoted ? 'Upvoted with Keychain' : 'Upvote with Keychain'}
            >
              <Heart className={`w-4 h-4 ${hasVoted ? 'fill-rose-600 dark:fill-rose-400' : 'fill-white'}`} />
              <span className="truncate">{hasVoted ? 'Upvoted' : 'Upvote'}</span>
            </button>

            {/* Vote weight selector: mobile centered fixed inside screen, desktop anchored dropdown */}
            {showVoteSlider && (
              <>
                <div
                  className="fixed inset-0 z-40 sm:hidden bg-black/40 backdrop-blur-2xs animate-in fade-in"
                  onClick={() => setShowVoteSlider(false)}
                />
                <div className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 bottom-[calc(var(--mobile-bottom-nav-clearance)+1rem)] sm:bottom-full sm:mb-2 w-auto sm:w-72 max-w-[calc(100vw-1.5rem)] sm:max-w-none bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl shadow-2xl sm:shadow-xl p-4 z-50 sm:z-30 animate-in fade-in zoom-in-95 border border-gray-200 dark:border-slate-800">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-gray-900 dark:text-white">Vote Weight</span>
                    <span className="text-xs font-mono font-bold text-rose-600 dark:text-rose-400">{voteWeight}%</span>
                  </div>

                  <input
                    type="range"
                    min="1"
                    max="100"
                    value={voteWeight}
                    onChange={(e) => setVoteWeight(Number(e.target.value))}
                    className="w-full h-1.5 bg-gray-100 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-rose-600 mb-3"
                  />

                  <div className="flex items-center justify-between gap-1 mb-3">
                    {[25, 50, 75, 100].map(pct => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setVoteWeight(pct)}
                        className="px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 text-gray-700 dark:text-slate-300 cursor-pointer"
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={handleVoteSubmit}
                    disabled={voteLoading}
                    className="w-full py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl transition flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
                  >
                    <Heart className="w-3.5 h-3.5 fill-white" />
                    <span>{voteLoading ? 'Signing with Keychain...' : 'Confirm Vote'}</span>
                  </button>
                </div>
              </>
            )}
          </div>

          {/* 2. Tip Button (Mobile 2nd, Desktop left side) */}
          <div className="order-1">
            <button
              onClick={() => setShowTipModal(true)}
              className="h-9 flex items-center justify-center gap-2 px-3 rounded-lg bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-900/50 text-amber-800 dark:text-amber-300 border border-amber-200/70 dark:border-amber-900/60 font-semibold text-sm transition cursor-pointer"
              title="Send tip to author"
            >
              <Coins className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <span className="truncate"><span className="hidden sm:inline">Send </span>Tip</span>
            </button>
          </div>

          {/* 3. Reblog Button (Mobile 3rd, Desktop right side) */}
          <div className="order-3">
            <button
              id="keychain-reblog-btn"
              type="button"
              onClick={handleReblog}
              disabled={isReblogging || hasReblogged}
              className={`h-9 flex items-center justify-center gap-2 px-3 rounded-lg text-sm font-semibold transition border shadow-sm cursor-pointer ${
                hasReblogged
                  ? 'bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-900/70'
                  : 'bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
              } disabled:cursor-not-allowed`}
              title={hasReblogged ? 'Already reblogged' : 'Reblog with Hive Keychain'}
            >
              {isReblogging ? (
                <Loader2 className="w-4 h-4 text-purple-600 animate-spin" />
              ) : (
                <Repeat className={`w-4 h-4 ${hasReblogged ? 'text-purple-600 dark:text-purple-400' : 'text-slate-500 dark:text-slate-300'}`} />
              )}
              <span className="truncate">{hasReblogged ? 'Reblogged' : 'Reblog'}</span>
            </button>
          </div>

          {/* 4. Comments Counter Shortcut (Hidden on mobile per request, preserved on desktop) */}
          <button
            onClick={scrollToComments}
            className="hidden sm:flex order-4 h-9 items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-blue-300 bg-white dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950/50 border border-slate-200 dark:border-slate-700 px-3 rounded-lg shadow-sm transition cursor-pointer"
            title="Jump to Comments"
          >
            <MessageSquare className="w-3.5 h-3.5 text-blue-500" />
            <span>{totalCommentsCount}</span>
          </button>

        </div>

        {/* ================= DISCUSSION & COMMENTS ================= */}
        <section id="comments-section" ref={commentsRef} className="pt-6 border-t border-gray-100 dark:border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>Discussion ({totalCommentsCount})</span>
            </h3>
            <div className="flex items-center gap-2">
              {loadingDiscussion && (
                <span className="text-[11px] text-slate-400 dark:text-slate-500 animate-pulse">Loading…</span>
              )}
              <label className="relative flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 text-slate-500 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
                <Clock className="h-3.5 w-3.5 shrink-0" />
                <select
                  aria-label="Sort comments"
                  value={commentSort}
                  onChange={(event) => setCommentSort(event.target.value as 'newest' | 'oldest')}
                  className="max-w-[7.5rem] appearance-none bg-transparent pr-4 text-xs font-semibold text-slate-700 outline-none dark:text-slate-200"
                >
                  <option value="newest">Newest first</option>
                  <option value="oldest">Oldest first</option>
                </select>
                <ChevronDown className="pointer-events-none absolute right-2 h-3 w-3" />
              </label>
            </div>
          </div>

          {/* New Comment Box */}
          <form
            onSubmit={handleAddComment}
            onFocus={() => setCommentComposerFocused(true)}
            onBlur={(event) => {
              if (event.relatedTarget && event.currentTarget.contains(event.relatedTarget)) return;
              setCommentComposerFocused(false);
              setShowCommentEmojiPicker(false);
            }}
            className={`rounded-xl border border-slate-200 bg-white shadow-sm transition-colors dark:border-slate-700 dark:bg-slate-900 ${isCommentComposerExpanded ? 'space-y-2 p-3' : 'p-1.5'}`}
          >
            {isCommentComposerExpanded && <div className="flex min-w-0 items-center gap-2">
              {currentUser ? (
                <>
                  <img
                    src={getHiveAvatarUrl(currentUser.username, 'small')}
                    alt=""
                    className="h-7 w-7 shrink-0 rounded-full border border-slate-200 object-cover dark:border-slate-700"
                  />
                  <div className="min-w-0">
                    <span className="block truncate text-xs font-semibold text-slate-800 dark:text-slate-100">@{currentUser.username}</span>
                    <span className="block text-[10px] text-slate-500 dark:text-slate-400">Replying to this post</span>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-300">
                    <MessageSquare className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0">
                    <span className="block text-xs font-semibold text-slate-800 dark:text-slate-100">Join the discussion</span>
                    <span className="block text-[10px] text-amber-700 dark:text-amber-300">Connect Keychain to reply</span>
                  </div>
                </>
              )}
            </div>}

            <ReplySelectionTextarea
              key={`${post.author}/${post.permlink}`}
              textareaRef={commentTextareaRef}
              rows={isCommentComposerExpanded ? Math.min(10, Math.max(4, newCommentBody.split('\n').length)) : 1}
              value={newCommentBody}
              onValueChange={setNewCommentBody}
              memoSender={currentUser?.isDemo ? undefined : currentUser?.username}
              defaultRecipient={currentUser?.username}
              placeholder={currentUser ? 'Write a reply...' : 'Connect Hive Keychain to reply...'}
              className={`w-full rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-800 placeholder:text-slate-400 focus:border-blue-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:bg-slate-900 dark:focus:ring-blue-950 ${isCommentComposerExpanded ? 'min-h-16 resize-y px-3 py-2' : 'h-9 min-h-0 resize-none px-2.5 py-1.5'}`}
            />

            {isCommentComposerExpanded && <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-[10px] text-slate-400 dark:text-slate-500">Markdown supported</span>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={encryptComment}
                      onChange={(event) => setEncryptComment(event.target.checked)}
                      disabled={commentLoading}
                      className="accent-amber-600"
                    />
                    <LockKeyhole className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                    Encode comment (memo)
                  </label>
                </div>
              <div className="relative flex items-center gap-2">
                {showCommentEmojiPicker && (
                  <div
                    role="group"
                    aria-label="Choose an emoji"
                    className="absolute bottom-full right-0 z-30 mb-2 grid w-52 grid-cols-7 gap-1 rounded-xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-800"
                  >
                    {['😀', '😂', '😊', '😍', '🥰', '😎', '🤔', '🙌', '👏', '👍', '❤️', '🔥', '🎉', '🙏', '😢', '😮', '💯', '✨', '🤗', '👀', '💙'].map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => insertCommentEmoji(emoji)}
                        aria-label={`Insert ${emoji}`}
                        className="flex h-7 w-7 items-center justify-center rounded-md text-lg transition hover:bg-slate-100 dark:hover:bg-slate-700"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => setShowCommentEmojiPicker((open) => !open)}
                  aria-label="Open emoji selector"
                  aria-expanded={showCommentEmojiPicker}
                  title="Insert emoji"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-amber-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-amber-300"
                >
                  <Smile className="h-4 w-4" />
                </button>
                <button
                  type="submit"
                  disabled={commentLoading || !newCommentBody.trim()}
                  className="flex h-8 items-center gap-1.5 rounded-full bg-blue-600 px-3.5 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{commentLoading ? 'Signing...' : 'Post Reply'}</span>
                </button>
              </div>
              </div>
              {encryptComment && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-2 dark:border-amber-900/70 dark:bg-amber-950/20">
                  <label htmlFor="comment-encrypt-recipient" className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    Recipient Hive account
                    <input
                      id="comment-encrypt-recipient"
                      value={encryptCommentRecipient}
                      onChange={(event) => setEncryptCommentRecipient(event.target.value)}
                      placeholder="e.g. alice"
                      autoComplete="off"
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-normal text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </label>
                  <p className="mt-1 text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
                    Only the recipient and accounts with the matching memo key can read the comment. The encrypted memo is published on Hive.
                  </p>
                </div>
              )}
            </div>}
          </form>
          {commentSuccess && (
            <div className="flex items-center gap-2 rounded-xl bg-emerald-50 p-2.5 text-xs text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
              <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <span>Comment published successfully to the Hive blockchain!</span>
            </div>
          )}

          {/* Comment List */}
          {sortedComments.length > 0 ? (
            <div className="space-y-0" onClick={handleContentLink} onAuxClick={handleContentAuxClick}>
              {sortedComments.map((comment) => (
                <CommentThreadItem
                  key={comment.post_id || `${comment.author}/${comment.permlink}`}
                  comment={comment}
                  discussion={discussion}
                  postAuthor={post.author}
                  commentTargetLanguage={commentTargetLanguage}
                  sortOrder={commentSort}
                  depth={0}
                  onSelectAuthor={onSelectAuthor}
                  onSelectPost={onSelectPost}
                  currentUser={currentUser}
                  onRequireLogin={onRequireLogin}
                  onRefreshDiscussion={() => fetchDiscussion(true)}
                  onToggleFollowAuthor={handleToggleFollowAuthor}
                  onToggleMuteAuthor={handleToggleMuteAuthor}
                  isUserFollowing={isFollowing}
                  isAuthorMuted={isAuthorHidden}
                />
              ))}
            </div>
          ) : (
            <div className="p-8 rounded-2xl bg-gray-50/60 dark:bg-slate-800/40 text-center text-xs text-gray-400 dark:text-slate-500 border border-gray-100 dark:border-slate-800">
              {loadingDiscussion ? 'Syncing comments from Hive...' : 'No comments yet on this post.'}
            </div>
          )}
        </section>

        {/* ================= RELATED STORIES / MORE FROM AUTHOR (HIDDEN ON COMMENTS) ================= */}
        {!isComment && relatedStories.length > 0 && (
          <div className="pt-6 border-t border-gray-100 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {isAuthorFallback ? (
                  <User className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                ) : (
                  <Sparkles className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                )}
                <h3 className="font-bold text-sm sm:text-base text-gray-900 dark:text-white">
                  {isAuthorFallback ? `More Stories by @${post.author}` : 'Similar Stories'}
                </h3>
              </div>
              <span
                className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                  isAuthorFallback
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200/60 dark:border-blue-900/60'
                    : 'bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200/60 dark:border-purple-900/60'
                }`}
              >
                {isAuthorFallback ? 'Author Posts' : 'HiveSense AI'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              {relatedStories.filter(relPost => !isAuthorHidden(relPost.author)).map((relPost) => (
                <PostNsfwGate key={`${relPost.author}/${relPost.permlink}`} post={relPost}>{() => {
                const thumb = getPostThumbnail(relPost);
                return (
                  <div
                    key={`${relPost.author}/${relPost.permlink}`}
                    onClick={() => {
                      if (onSelectPost) {
                        onSelectPost(relPost);
                      }
                    }}
                    className="group flex gap-3 p-3 rounded-2xl bg-gray-50/70 dark:bg-slate-800/50 hover:bg-white dark:hover:bg-slate-800 border border-gray-100 dark:border-slate-800 hover:border-blue-200 dark:hover:border-blue-800 transition shadow-2xs hover:shadow-xs cursor-pointer items-start"
                  >
                    {thumb ? (
                      <img
                        src={thumb}
                        alt={relPost.title}
                        loading="lazy"
                        className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl object-cover flex-shrink-0 bg-gray-200 dark:bg-slate-700 group-hover:scale-102 transition-transform"
                        onError={(event) => handleImageFallback(event, getHiveAvatarUrl(relPost.author, 'medium'))}
                      />
                    ) : (
                      <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-150 dark:border-blue-900/40 flex items-center justify-center flex-shrink-0">
                        <img
                          src={getHiveAvatarUrl(relPost.author, 'small')}
                          alt={relPost.author}
                          className="w-8 h-8 rounded-full object-cover"
                        />
                      </div>
                    )}

                    <div className="min-w-0 flex-1 flex flex-col justify-between h-full">
                      <h4 className="font-bold text-xs sm:text-sm text-gray-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 line-clamp-2 leading-snug transition-colors">
                        {relPost.title}
                      </h4>
                      <div className="flex items-center gap-2 mt-2 text-[11px] text-gray-500 dark:text-slate-400 flex-wrap">
                        <span className="font-semibold text-gray-700 dark:text-slate-300 truncate">
                          @{relPost.author}
                        </span>
                        {relPost.created && (
                          <>
                            <span>•</span>
                            <span>{formatPostDate(relPost.created).relative}</span>
                          </>
                        )}
                        {relPost.category && (
                          <>
                            <span>•</span>
                            <span className="text-blue-600 dark:text-blue-400 font-medium truncate">
                              #{relPost.category}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
                }}</PostNsfwGate>

              ))}
            </div>
          </div>
        )}

      </div>

      {/* ================= QUOTE REPLY MODAL ================= */}
      {quoteReplyOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-sm sm:p-5"
          onClick={(event) => {
            if (event.target === event.currentTarget && !commentLoading) setQuoteReplyOpen(false);
          }}
        >
          <form
            onSubmit={handleAddQuoteToDraft}
            className="w-full max-w-lg space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-700 dark:bg-slate-900 sm:p-5"
            role="dialog"
            aria-modal="true"
            aria-labelledby="quote-reply-title"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2">
                <Quote className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                <h3 id="quote-reply-title" className="truncate text-sm font-bold text-slate-900 dark:text-white">
                  Reply to quote
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setQuoteReplyOpen(false)}
                disabled={commentLoading}
                aria-label="Close quote reply"
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <blockquote className="max-h-32 overflow-y-auto rounded-xl border-l-4 border-blue-400 bg-blue-50/70 px-3 py-2 text-sm leading-relaxed text-slate-700 dark:border-blue-500 dark:bg-slate-800/70 dark:text-slate-200">
              {quotedSelection}
            </blockquote>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Your reply</span>
              <textarea
                autoFocus
                rows={4}
                value={quoteReplyText}
                onChange={(event) => setQuoteReplyText(event.target.value)}
                placeholder="Write your response to this quote..."
                className="w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 outline-none transition focus:border-blue-400 focus:bg-white focus:ring-2 focus:ring-blue-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:bg-slate-900 dark:focus:ring-blue-950"
              />
            </label>

            {!currentUser && (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                Connect Hive Keychain to publish your reply.
              </p>
            )}

            <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              This will be added to the reply field below. You can collect more quotes before posting.
            </p>

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setQuoteReplyOpen(false)}
                disabled={commentLoading}
                className="rounded-lg px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!quoteReplyText.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Add to draft
              </button>
            </div>
          </form>
        </div>
      )}

      {quoteDraftCount > 0 && !quoteDraftReviewOpen && (
        <button
          type="button"
          onClick={() => setQuoteDraftReviewOpen(true)}
          className="fixed bottom-44 right-4 z-40 inline-flex items-center gap-2 rounded-full border border-blue-200 bg-white/95 px-3.5 py-2 text-xs font-semibold text-blue-700 shadow-lg backdrop-blur-md transition hover:bg-blue-50 dark:border-blue-900 dark:bg-slate-800/95 dark:text-blue-300 dark:hover:bg-slate-800 sm:bottom-40 sm:right-7"
          aria-label={`Review quote draft with ${quoteDraftCount} ${quoteDraftCount === 1 ? 'quote' : 'quotes'}`}
        >
          <Quote className="h-3.5 w-3.5" />
          <span>Quote draft · {quoteDraftCount}</span>
        </button>
      )}

      {quoteDraftReviewOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-sm sm:p-5"
          onClick={(event) => {
            if (event.target === event.currentTarget && !commentLoading) setQuoteDraftReviewOpen(false);
          }}
        >
          <form
            onSubmit={handlePublishQuoteDraft}
            className="w-full max-w-lg space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-700 dark:bg-slate-900 sm:p-5"
            role="dialog"
            aria-modal="true"
            aria-labelledby="quote-draft-title"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2">
                <Quote className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                <h3 id="quote-draft-title" className="truncate text-sm font-bold text-slate-900 dark:text-white">
                  Quote reply draft ({quoteDraftCount})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setQuoteDraftReviewOpen(false)}
                disabled={commentLoading}
                aria-label="Close quote draft"
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Review or edit your collected quotes and replies</span>
              <textarea
                autoFocus
                rows={9}
                value={newCommentBody}
                onChange={(event) => setNewCommentBody(event.target.value)}
                className="w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-mono text-xs leading-relaxed text-slate-800 outline-none transition focus:border-blue-400 focus:bg-white focus:ring-2 focus:ring-blue-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:bg-slate-900 dark:focus:ring-blue-950"
              />
            </label>

            {!currentUser && (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                Connect Hive Keychain to publish this reply.
              </p>
            )}

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setQuoteDraftReviewOpen(false)}
                disabled={commentLoading}
                className="rounded-lg px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Keep editing later
              </button>
              <button
                type="submit"
                disabled={commentLoading || !newCommentBody.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {commentLoading ? 'Signing…' : 'Post Reply'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================= TIP MODAL ================= */}
      {showTipModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 w-full max-w-md shadow-2xl space-y-4 animate-in fade-in zoom-in-95 border border-gray-100 dark:border-slate-800">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Coins className="w-5 h-5 text-amber-500" />
                <h3 className="font-bold text-base text-gray-900 dark:text-white">Send Tip to @{post.author}</h3>
              </div>
              <button onClick={() => setShowTipModal(false)} className="p-1 text-gray-400 dark:text-slate-500 hover:text-gray-600 dark:hover:text-slate-300 rounded-lg cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            {tipNotice && (
              <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 rounded-xl text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
                {tipNotice}
              </div>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-gray-700 dark:text-slate-300 block mb-1">Amount & Currency</label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="0.001"
                    min="0.001"
                    value={tipAmount}
                    onChange={(e) => setTipAmount(e.target.value)}
                    className="flex-1 px-3 py-2 bg-gray-50 dark:bg-slate-800 rounded-xl font-mono text-sm text-gray-900 dark:text-white border border-gray-200 dark:border-slate-700 focus:outline-none focus:bg-white dark:focus:bg-slate-800"
                  />
                  <select
                    value={tipCurrency}
                    onChange={(e) => setTipCurrency(e.target.value as 'HIVE' | 'HBD')}
                    className="px-3 py-2 bg-gray-50 dark:bg-slate-800 rounded-xl font-bold text-xs text-gray-900 dark:text-white border border-gray-200 dark:border-slate-700 focus:outline-none focus:bg-white dark:focus:bg-slate-800 cursor-pointer"
                  >
                    <option value="HIVE">HIVE</option>
                    <option value="HBD">HBD</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="font-semibold text-gray-700 dark:text-slate-300 block mb-1">Memo</label>
                <input
                  type="text"
                  value={tipMemo}
                  onChange={(e) => setTipMemo(e.target.value)}
                  className="w-full px-3 py-2 bg-gray-50 dark:bg-slate-800 rounded-xl text-xs text-gray-900 dark:text-white border border-gray-200 dark:border-slate-700 focus:outline-none focus:bg-white dark:focus:bg-slate-800"
                />
              </div>

              <p className="text-[11px] text-gray-500 dark:text-slate-400 bg-amber-50/70 dark:bg-amber-950/30 p-2.5 rounded-xl border border-amber-200/50 dark:border-amber-900/40">
                Signed safely through your Hive Keychain extension.
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setShowTipModal(false)}
                className="px-4 py-2 rounded-full text-xs font-semibold text-gray-600 dark:text-slate-400 hover:bg-gray-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleSendTip}
                disabled={tipLoading}
                className="px-5 py-2 rounded-full text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 shadow-xs cursor-pointer"
              >
                {tipLoading ? 'Signing...' : `Send ${tipAmount} ${tipCurrency}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= FLOATING COMMENTS SHORTCUT (IN THE MARGIN/EMPTY SPACE) ================= */}
      <button
        id="floating-comments-shortcut-btn"
        onClick={scrollToComments}
        className="fixed right-4 sm:right-7 bottom-[calc(var(--mobile-bottom-nav-clearance)+4.5rem)] md:bottom-24 z-40 flex h-10 items-center gap-1.5 rounded-full border border-gray-200/90 bg-white/95 px-3 text-sm font-semibold text-gray-700 shadow-lg backdrop-blur-md transition-all duration-200 hover:scale-105 hover:border-blue-400 hover:text-blue-600 hover:shadow-xl dark:border-slate-700 dark:bg-slate-800/95 dark:text-slate-200 dark:hover:border-blue-500 dark:hover:text-blue-400"
        title={`Jump directly to comments (${totalCommentsCount})`}
        aria-label={`${totalCommentsCount} comments`}
      >
        <MessageSquare className="h-4 w-4 text-blue-600 dark:text-blue-400" />
        <span>{totalCommentsCount}</span>
      </button>

      {/* ================= FLOATING SCROLL NAVIGATION (FOLLOWS USER DOWN THE PAGE) ================= */}
      <div
        inert={!scrolledDown}
        className={`fixed bottom-[calc(var(--mobile-bottom-nav-clearance)+0.75rem)] md:bottom-6 right-4 sm:right-7 z-40 flex items-center gap-2 bg-white/95 dark:bg-slate-800/95 backdrop-blur-md p-1.5 rounded-2xl shadow-xl border border-gray-200/90 dark:border-slate-700 transition-all duration-300 ${
          scrolledDown ? 'opacity-100 translate-y-0 pointer-events-auto' : 'opacity-0 translate-y-4 pointer-events-none'
        }`}
      >
        {/* Back and Comments buttons: desktop only, since on mobile we have top X and floating comment button */}
        <button
          onClick={onClose}
          className={`hidden sm:flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer shadow-2xs ${profileAppearance ? 'hover:opacity-80' : 'bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300'}`}
          style={profileAppearance?.accentColor ? { backgroundColor: `${profileAppearance.accentColor}18`, color: profileAppearance.accentColor } : undefined}
          title={scrollContainer ? 'Back to Profile (Esc)' : 'Back to Feed (Esc)'}
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back</span>
        </button>

        <div className="hidden sm:block h-4 w-px bg-gray-200 dark:bg-slate-700" />

        <button
          onClick={scrollToComments}
          className="hidden sm:flex items-center gap-1.5 px-3 py-2 rounded-xl hover:bg-blue-50 dark:hover:bg-blue-950/50 text-gray-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 text-xs font-bold transition cursor-pointer"
          title={`Jump to ${totalCommentsCount} Comments`}
        >
          <MessageSquare className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
          <span>{totalCommentsCount}</span>
        </button>

        <div className="hidden sm:block h-4 w-px bg-gray-200 dark:bg-slate-700" />

        {/* Scroll to Top button: visible on both mobile and desktop! On mobile it's the only one here */}
        <button
          onClick={() => (scrollContainer?.current ?? window).scrollTo({ top: 0, behavior: 'smooth' })}
          className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-gray-100 dark:bg-slate-700 hover:bg-gray-200 dark:hover:bg-slate-600 text-gray-700 dark:text-slate-200 text-xs font-bold transition cursor-pointer"
          title="Scroll to Top"
        >
          <ArrowUp className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
          <span className="hidden sm:inline">Top ({readingProgress}%)</span>
          <span className="sm:hidden font-mono text-[10px]">{readingProgress}%</span>
        </button>
      </div>

      {/* Floating Selection Action Toolbar (Desktop only) */}
      {selectionBubble.visible && (
        <div
          data-selection-toolbar
          className={`fixed z-50 flex max-h-[min(70vh,520px)] flex-wrap items-center gap-1 overflow-x-hidden overflow-y-auto rounded-2xl border border-white/10 bg-gray-900/95 px-2 py-1.5 text-white shadow-xl backdrop-blur-md animate-in fade-in zoom-in-95 duration-150 dark:bg-slate-800/95 ${selectionToolResult || selectionToolError ? 'w-[min(360px,calc(100vw-24px))]' : 'w-fit max-w-[calc(100vw-24px)]'}`}
          style={{
            left: `${selectionBubble.x}px`,
            top: `${selectionBubble.y}px`
          }}
        >
          <button
            onMouseDown={(event) => event.preventDefault()}
            onClick={handleQuoteSelection}
            className="flex items-center gap-1 px-2.5 py-1 rounded-xl hover:bg-white/15 text-xs font-semibold transition cursor-pointer text-slate-100 hover:text-white"
            title="Quote in discussion"
          >
            <Quote className="w-3.5 h-3.5 text-blue-400" />
            <span>Quote</span>
          </button>

          <div className="w-px h-4 bg-white/20" />

          <button
            onMouseDown={(event) => event.preventDefault()}
            onClick={handleTranslateSelection}
            className="flex items-center gap-1 px-2.5 py-1 rounded-xl hover:bg-white/15 text-xs font-semibold transition cursor-pointer text-slate-100 hover:text-white"
            title="Translate with Google Translate"
          >
            <Languages className="w-3.5 h-3.5 text-emerald-400" />
            <span>Translate</span>
          </button>

          {selectionBubble.scope === 'post' && (
            <>
              <div className="mx-1 h-4 w-px bg-white/20" />
              <button
                onMouseDown={(event) => event.preventDefault()}
                onClick={handleHighlightSelection}
                className="flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-semibold text-slate-100 transition hover:bg-white/15 hover:text-white cursor-pointer"
                title="Highlight text"
              >
                <Highlighter className="h-3.5 w-3.5 text-amber-400" />
                <span>Marcar</span>
              </button>
            </>
          )}

          {selectionBubble.text.match(/#[1-9A-HJ-NP-Za-km-z]{50,}/)?.[0] && (
            <button
              onMouseDown={(event) => event.preventDefault()}
              onClick={handleDecodeSelection}
              disabled={selectionToolBusy}
              className="flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-semibold text-slate-100 transition hover:bg-white/15 hover:text-white disabled:opacity-60 cursor-pointer"
              title="Decode selected Hive memo with Keychain"
            >
              {selectionToolBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Unlock className="h-3.5 w-3.5 text-emerald-400" />}
              <span>Decode</span>
            </button>
          )}

          {selectionToolError && <p role="alert" className="w-full border-t border-white/15 pt-2 text-[11px] text-rose-300">{selectionToolError}</p>}
          {selectionToolResult && (
            <div className="w-full space-y-2 border-t border-white/15 pt-2">
              <textarea readOnly value={selectionToolResult} aria-label="Decoded memo text" className="max-h-32 min-h-16 w-full resize-y rounded-lg border border-white/15 bg-black/20 p-2 text-xs text-white" />
              <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={copySelectionToolResult} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-white/15">
                <Copy className="h-3.5 w-3.5" /> Copy result
              </button>
            </div>
          )}
        </div>
      )}

      {/* ================= POST IMAGE LIGHTBOX GALLERY (PORTAL) ================= */}
      {galleryIndex !== null && galleryImages.length > 0 && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[9999] bg-black/95 backdrop-blur-md flex flex-col justify-between p-3 sm:p-5 select-none animate-in fade-in duration-200"
          onClick={(e) => {
            e.stopPropagation();
            if (e.target === e.currentTarget) {
              setGalleryIndex(null);
            }
          }}
        >
          {/* Top bar: Counter & Close button */}
          <div className="w-full flex items-center justify-between px-2 sm:px-4 py-2 z-30" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 text-white/90 text-xs sm:text-sm font-semibold bg-white/10 px-3.5 py-1.5 rounded-full backdrop-blur-sm border border-white/10">
              <ImageIcon className="w-4 h-4 text-blue-400" />
              <span>{galleryIndex + 1} / {galleryImages.length}</span>
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setGalleryIndex(null);
              }}
              className="p-2 sm:p-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer border border-white/15 shadow-lg group"
              title="Close gallery (Esc)"
            >
              <X className="w-5 h-5 group-hover:scale-110 transition-transform" />
            </button>
          </div>

          {/* Central Image View with Wide Left & Right Click Navigation Zones and Mouse Wheel Support */}
          <div
            ref={readerLightboxRef}
            className="relative flex-1 w-full flex items-center justify-center min-h-0 py-2 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
            title="Mouse wheel to change image"
          >
            {/* Centered Image */}
            <img
              src={galleryImages[galleryIndex]}
              alt={`Post image ${galleryIndex + 1}`}
              className="max-h-[75vh] max-w-[90vw] object-contain rounded-2xl shadow-2xl transition-all duration-200 pointer-events-none select-none z-10"
            />

            {/* Left Navigation Zone: click anywhere on the left half to go to previous image */}
            {galleryImages.length > 1 && (
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  setGalleryIndex((prev) => (prev !== null && prev > 0 ? prev - 1 : galleryImages.length - 1));
                }}
                className="absolute inset-y-0 left-0 w-1/2 z-20 cursor-pointer flex items-center justify-start pl-3 sm:pl-6 group/prev"
                title="Previous image (Click left side or left arrow)"
              >
                <div className="p-3 rounded-full bg-black/60 group-hover/prev:bg-black/90 text-white backdrop-blur-md border border-white/20 shadow-xl transition-all group-hover/prev:scale-110 flex items-center justify-center">
                  <ChevronLeft className="w-6 h-6" />
                </div>
              </div>
            )}

            {/* Right Navigation Zone: click anywhere on the right half to go to next image */}
            {galleryImages.length > 1 && (
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  setGalleryIndex((prev) => (prev !== null && prev < galleryImages.length - 1 ? prev + 1 : 0));
                }}
                className="absolute inset-y-0 right-0 w-1/2 z-20 cursor-pointer flex items-center justify-end pr-3 sm:pr-6 group/next"
                title="Next image (Click right side or right arrow)"
              >
                <div className="p-3 rounded-full bg-black/60 group-hover/next:bg-black/90 text-white backdrop-blur-md border border-white/20 shadow-xl transition-all group-hover/next:scale-110 flex items-center justify-center">
                  <ChevronRight className="w-6 h-6" />
                </div>
              </div>
            )}
          </div>

          {/* Thumbnail preview strip */}
          {galleryImages.length > 1 && (
            <div
              className="w-full max-w-xl flex items-center justify-center gap-2 overflow-x-auto py-2 px-4 z-30 scrollbar-none"
              onClick={(e) => e.stopPropagation()}
            >
              {galleryImages.map((src, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setGalleryIndex(i);
                  }}
                  className={`relative rounded-xl overflow-hidden flex-shrink-0 transition-all cursor-pointer ${
                    i === galleryIndex
                      ? 'ring-2 ring-blue-500 scale-105 opacity-100'
                      : 'opacity-50 hover:opacity-80'
                  }`}
                  title={`Image ${i + 1}`}
                >
                  <img
                    src={src}
                    alt=""
                    className="w-14 h-14 object-cover rounded-lg bg-black/40"
                  />
                </button>
              ))}
            </div>
          )}
        </div>,
        document.body
      )}

      <ExternalLinkWarningModal
        href={pendingExternalLink}
        onCancel={() => setPendingExternalLink(null)}
        onContinue={(href) => {
          window.open(href, '_blank', 'noopener,noreferrer');
          setPendingExternalLink(null);
        }}
      />

    </article>
  );
};

interface CommentThreadItemProps {
  comment: HivePost;
  discussion: Record<string, HivePost>;
  postAuthor: string;
  commentTargetLanguage: string;
  sortOrder: 'newest' | 'oldest';
  depth: number;
  onSelectAuthor: (author: string) => void;
  onSelectPost?: (post: HivePost) => void;
  currentUser: CurrentUser | null;
  onRequireLogin?: () => void;
  onRefreshDiscussion: () => void;
  onToggleFollowAuthor?: (author: string) => void;
  onToggleMuteAuthor?: (author: string) => void;
  isUserFollowing?: (author: string) => boolean;
  isAuthorMuted?: (author: string) => boolean;
}

const CommentThreadItem: React.FC<CommentThreadItemProps> = ({
  comment,
  discussion,
  postAuthor,
  commentTargetLanguage,
  sortOrder,
  depth,
  onSelectAuthor,
  onSelectPost,
  currentUser,
  onRequireLogin,
  onRefreshDiscussion,
  onToggleFollowAuthor,
  onToggleMuteAuthor,
  isUserFollowing,
  isAuthorMuted
}) => {
  // Check if current user has upvoted this comment
  const [upvoted, setUpvoted] = useState<boolean>(() => {
    if (currentUser?.username && comment.active_votes) {
      return comment.active_votes.some(
        v => v.voter.toLowerCase() === currentUser.username.toLowerCase()
      );
    }
    return false;
  });
  const [voteCountDelta, setVoteCountDelta] = useState(0);
  const [isVoting, setIsVoting] = useState(false);
  const [voteOpen, setVoteOpen] = useState(false);

  // In-line reply state
  const [showReplyBox, setShowReplyBox] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [isReplying, setIsReplying] = useState(false);
  const [replySuccess, setReplySuccess] = useState(false);

  // Expand / collapse child replies (default expanded)
  const [isExpanded, setIsExpanded] = useState(true);

  const avatar = getHiveAvatarUrl(comment.author, 'small');

  const commentTargetLanguageName = POPULAR_TRANSLATION_LANGUAGES.find((language) => language.code === commentTargetLanguage)?.name || commentTargetLanguage;
  const commentTranslationVersion = useRef(0);
  // Comment translation state (free, markdown-preserved)
  const [translatedCommentBody, setTranslatedCommentBody] = useState<string | null>(null);
  const [isTranslatingComment, setIsTranslatingComment] = useState(false);
  const [commentTranslationMessage, setCommentTranslationMessage] = useState<string | null>(null);
  const [isCommentBodyExpanded, setIsCommentBodyExpanded] = useState(false);

  useEffect(() => {
    commentTranslationVersion.current++;
    setTranslatedCommentBody(null);
    setIsTranslatingComment(false);
    setCommentTranslationMessage(null);
    return () => { commentTranslationVersion.current++; };
  }, [commentTargetLanguage, comment.author, comment.permlink, comment.body]);

  const handleToggleTranslateComment = async () => {
    if (translatedCommentBody) {
      setTranslatedCommentBody(null);
      setCommentTranslationMessage(null);
      return;
    }
    if (!comment.body || isTranslatingComment) return;
    const version = commentTranslationVersion.current;
    setIsTranslatingComment(true);
    setCommentTranslationMessage(null);
    try {
      const translated = await translateMarkdown(comment.body, commentTargetLanguage);
      if (version === commentTranslationVersion.current) {
        if (translated.trim() === comment.body.trim()) {
          setCommentTranslationMessage(`No visible change. This comment may already be in ${commentTargetLanguageName}.`);
        } else {
          setTranslatedCommentBody(translated);
        }
      }
    } catch (err) {
      console.error('Failed to translate comment:', err);
      if (version === commentTranslationVersion.current) {
        setCommentTranslationMessage('Translation failed. Check your connection and try again.');
      }
    } finally {
      if (version === commentTranslationVersion.current) setIsTranslatingComment(false);
    }
  };

  const postDate = formatPostDate(comment.created);
  const authorFollowing = isUserFollowing?.(comment.author) ?? false;
  const authorMuted = isAuthorMuted?.(comment.author) ?? false;

  // Child replies from discussion map
  const childReplies = useMemo(() => {
    const keys = comment.replies || [];
    let directReplies = keys.map(k => discussion[k]).filter((c): c is HivePost => !!c);
    if (directReplies.length === 0) {
      directReplies = Object.values(discussion).filter(
        item => item.parent_author === comment.author && item.parent_permlink === comment.permlink
      );
    }
    const visibleReplies = isAuthorMuted
      ? directReplies.filter(c => !isAuthorMuted(c.author))
      : directReplies;
    return visibleReplies.sort((a, b) => {
      const difference = getCommentTimestamp(a.created) - getCommentTimestamp(b.created);
      return sortOrder === 'newest' ? -difference : difference;
    });
  }, [comment.author, comment.permlink, comment.replies, discussion, isAuthorMuted, sortOrder]);

  const totalVotes = Math.max(0, (comment.stats?.total_votes || comment.active_votes?.length || 0) + voteCountDelta);
  // Handle vote on comment via Keychain
  const handleVote = async () => {
    if (!currentUser) {
      if (onRequireLogin) onRequireLogin();
      else alert('Please connect Hive Keychain in the top menu to vote.');
      return;
    }
    if (isVoting) return;
    if (upvoted) {
      setIsVoting(true);
      try {
        const res = await KeychainService.vote(currentUser.username, comment.author, comment.permlink, 0);
        if (res.success) {
          setUpvoted(false);
          setVoteCountDelta((prev) => prev - 1);
        }
      } finally {
        setIsVoting(false);
      }
      return;
    }
    setVoteOpen(true);
  };

  // Handle in-line reply to this comment via Keychain
  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyText.trim()) return;
    if (!currentUser) {
      if (onRequireLogin) onRequireLogin();
      else alert('Please connect Hive Keychain to reply.');
      return;
    }

    setIsReplying(true);
    try {
      const res = await KeychainService.postComment(
        currentUser.username,
        comment.author,
        comment.permlink,
        replyText.trim()
      );

      if (res.success) {
        setReplySuccess(true);
        setReplyText('');
        setTimeout(() => {
          setReplySuccess(false);
          setShowReplyBox(false);
        }, 1500);
        onRefreshDiscussion();
      } else {
        alert(res.message || res.error || 'Failed to post reply via Keychain.');
      }
    } catch (err: any) {
      alert(err.message || 'Reply broadcast failed');
    } finally {
      setIsReplying(false);
    }
  };

  // On mobile for subcomments with replies, tapping the comment body/card (outside buttons) opens the comment discussion
  const handleCardClick = (e: React.MouseEvent) => {
    if (window.innerWidth < 640 && depth >= 1 && childReplies.length > 0 && onSelectPost) {
      const target = e.target as HTMLElement;
      if (target.closest('button') || target.closest('a') || target.closest('textarea') || target.closest('input')) {
        return;
      }
      onSelectPost(comment);
    }
  };

  return (
    <div
      onClick={handleCardClick}
      className={`min-w-0 transition-colors ${
        depth === 0
          ? 'border-b border-slate-100 py-3 first:pt-1 last:border-b-0 dark:border-slate-800'
          : 'rounded-lg bg-slate-50/70 px-2.5 py-2.5 sm:px-3 dark:bg-slate-800/40'
      } ${depth >= 1 && childReplies.length > 0 ? 'sm:cursor-default cursor-pointer' : ''}`}
    >
      <div className="mb-1.5 flex min-w-0 items-center gap-1.5 max-[359px]:gap-1 sm:flex-wrap sm:gap-x-2 sm:gap-y-1">
        <button
          type="button"
          onClick={() => onSelectAuthor(comment.author)}
          title={`View @${comment.author} profile`}
          className="flex min-h-11 min-w-0 max-w-full items-center gap-1.5 rounded-md text-start text-xs font-semibold text-slate-900 transition hover:text-blue-600 focus-visible:outline-2 focus-visible:outline-blue-500 max-[359px]:gap-1 sm:min-h-0 sm:gap-2 sm:text-sm dark:text-white dark:hover:text-blue-400"
        >
          <img
            src={avatar}
            alt=""
            className="size-6 shrink-0 rounded-full bg-slate-100 object-cover ring-1 ring-slate-200 max-[359px]:size-5 dark:bg-slate-700 dark:ring-slate-700"
            onError={handleImageFallback}
          />
          <span className="truncate">@{comment.author}</span>
        </button>

        <div className="flex min-w-0 items-center gap-1 whitespace-nowrap sm:gap-1.5">
          <div className="flex min-w-0 items-center gap-1 empty:hidden max-sm:max-w-20 max-sm:overflow-hidden">
            <BlacklistFlair username={comment.author} />
            <CommunityUserFlair post={comment} />
          </div>
          {comment.author.toLowerCase() === postAuthor.toLowerCase() && (
            <span title="Post author" className="shrink-0 rounded-md bg-blue-50 px-1 py-0.5 text-[10px] font-medium leading-none text-blue-700 max-[359px]:px-0.5 sm:px-1.5 dark:bg-blue-950/50 dark:text-blue-300">
              <User aria-hidden="true" className="size-3 min-[360px]:hidden" />
              <span aria-hidden="true" className="hidden min-[360px]:inline sm:hidden">Author</span>
              <span className="max-sm:sr-only">Post author</span>
            </span>
          )}
          {depth > 0 && (
            <span title="Reply" className="shrink-0 rounded-md bg-slate-200/60 px-1 py-0.5 text-[10px] font-medium leading-none text-slate-600 max-[359px]:px-0.5 sm:px-1.5 dark:bg-slate-700/60 dark:text-slate-300">
              <CornerDownRight aria-hidden="true" className="size-3 min-[360px]:hidden" />
              <span className="max-[359px]:sr-only">Reply</span>
            </span>
          )}
          <time dateTime={comment.created} title={postDate.full} className="max-w-14 shrink-0 truncate text-[10px] text-slate-500 sm:max-w-none sm:text-[11px] dark:text-slate-400">
            <span aria-hidden="true" className="min-[360px]:hidden">{postDate.relative.replace(/ ago$/, '')}</span>
            <span className="max-[359px]:sr-only">{postDate.relative}</span>
          </time>
        </div>

        {onToggleFollowAuthor && onToggleMuteAuthor && (!currentUser || currentUser.username.toLowerCase() !== comment.author.toLowerCase()) && (
          <div className="ms-auto flex shrink-0 items-center gap-0.5 max-[359px]:gap-0">
            <button
              type="button"
              onClick={() => onToggleFollowAuthor(comment.author)}
              aria-label={authorFollowing ? 'Unfollow author' : 'Follow author'}
              title={authorFollowing ? 'Following author (click to unfollow)' : 'Follow author'}
              className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-xl text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-blue-500 sm:min-h-7 sm:min-w-0 sm:rounded-lg sm:px-2 ${authorFollowing
                ? 'bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-300'
                : 'text-slate-500 hover:bg-slate-100 hover:text-blue-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-blue-300'
              }`}
            >
              {authorFollowing ? <Check aria-hidden="true" className="size-4" /> : <UserPlus aria-hidden="true" className="size-4" />}
              <span className="hidden sm:inline">{authorFollowing ? 'Following' : 'Follow'}</span>
            </button>
            <button
              type="button"
              onClick={() => onToggleMuteAuthor(comment.author)}
              aria-label={authorMuted ? 'Unmute author' : 'Mute author'}
              title={authorMuted ? 'Author is muted (click to unmute)' : 'Mute author'}
              className={`grid size-11 place-items-center rounded-xl transition focus-visible:outline-2 focus-visible:outline-blue-500 sm:size-7 sm:rounded-lg ${authorMuted
                ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-300'
                : 'text-slate-500 hover:bg-slate-100 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-slate-800'
              }`}
            >
              <VolumeX aria-hidden="true" className="size-4" />
            </button>
          </div>
        )}
      </div>

      <PostNsfwGate post={comment} bodyOnly>
        {() => {
          const displayedCommentBody = translatedCommentBody || comment.body;
          const sanitizedCommentHtml = markdownToSafeHtml(displayedCommentBody);
          const isScamAlertComment = hasScamCommentSignals(comment.body || '', sanitizedCommentHtml);
          const safeCommentHtml = isScamAlertComment
            ? disableExternalCommentLinks(sanitizedCommentHtml)
            : sanitizedCommentHtml;
          const shouldCollapseComment = displayedCommentBody.length > 450;
          return (
            <>
              <div
                className={`relative mb-1.5 ${
                  shouldCollapseComment && !isCommentBodyExpanded ? 'max-h-32 overflow-hidden' : ''
                }`}
              >
                <div
                  className={`comment-body article-body max-w-none break-words text-base leading-relaxed text-gray-800 dark:text-slate-100 ${isScamAlertComment ? 'scam-alert-comment' : ''}`}
                  dangerouslySetInnerHTML={{ __html: safeCommentHtml }}
                />
                {shouldCollapseComment && !isCommentBodyExpanded && (
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t ${
                      depth > 0
                        ? 'from-slate-50/90 dark:from-slate-800/90'
                        : 'from-white/95 dark:from-slate-900/95'
                    } to-transparent`}
                  />
                )}
              </div>
              {shouldCollapseComment && (
                <button
                  type="button"
                  onClick={() => setIsCommentBodyExpanded((expanded) => !expanded)}
                  aria-expanded={isCommentBodyExpanded}
                  className="mb-1 inline-flex min-h-8 items-center rounded-lg px-1.5 text-xs font-semibold text-blue-600 transition hover:bg-blue-50 hover:text-blue-700 dark:text-blue-400 dark:hover:bg-blue-950/40 dark:hover:text-blue-300"
                >
                  {isCommentBodyExpanded ? 'Show less' : '… Read more'}
                </button>
              )}
              {isScamAlertComment && <ScamAlertNotice />}
            </>
          );
        }}
      </PostNsfwGate>

      {/* Actions: Heart Upvote Button, Reply Button, Toggle Replies */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-[11px] text-gray-500 dark:text-slate-400">
        {/* Upvote */}
        <button
          type="button"
          onClick={handleVote}
          disabled={isVoting}
          className={`flex items-center gap-1 transition cursor-pointer ${
            upvoted ? 'text-rose-600 dark:text-rose-400 font-bold' : 'hover:text-rose-600 dark:hover:text-rose-400'
          }`}
          title={upvoted ? 'Upvoted (Click to remove upvote)' : 'Upvote with Hive Keychain'}
        >
          {isVoting ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-500" />
          ) : (
            <Heart className={`w-3.5 h-3.5 ${upvoted ? 'fill-rose-600 dark:fill-rose-400' : ''}`} />
          )}
          <span>{upvoted ? 'Upvoted' : 'Upvote'}</span>
        </button>

        {/* Reply toggle */}
        <button
          type="button"
          onClick={() => setShowReplyBox(!showReplyBox)}
          className="flex items-center gap-1 font-semibold text-gray-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition cursor-pointer"
          title="Write a reply to this comment"
        >
          <CornerDownRight className="w-3.5 h-3.5" />
          <span>Reply</span>
        </button>

        {/* Translate comment toggle */}
        <button
          type="button"
          onClick={handleToggleTranslateComment}
          disabled={isTranslatingComment}
          className={`flex items-center gap-1 font-semibold transition cursor-pointer ${
            translatedCommentBody
              ? 'text-blue-600 dark:text-blue-400 font-bold'
              : 'text-gray-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400'
          }`}
          title={translatedCommentBody ? 'Show original comment text' : `Translate comment to ${commentTargetLanguageName}`}
        >
          {isTranslatingComment ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500" />
          ) : (
            <Languages className="w-3.5 h-3.5" />
          )}
          <span>{translatedCommentBody ? 'Original' : 'Translate'}</span>
        </button>

        {/* Child replies action */}
        {childReplies.length > 0 && (
          <>
            {/* On mobile for depth >= 1, button navigates to comment page to avoid squished nesting */}
            {depth >= 1 && (
              <button
                type="button"
                onClick={() => onSelectPost && onSelectPost(comment)}
                className="sm:hidden flex items-center gap-1 font-semibold text-blue-600 dark:text-blue-400 bg-blue-50/90 dark:bg-blue-950/70 hover:bg-blue-100 dark:hover:bg-blue-900/80 px-2 py-0.5 rounded-full transition cursor-pointer"
                title="Open comment thread page"
              >
                <MessageSquare className="w-3 h-3 text-blue-500" />
                <span>{childReplies.length} {childReplies.length === 1 ? 'reply' : 'replies'}</span>
                <ArrowLeft className="w-3 h-3 rotate-180" />
              </button>
            )}

            {/* Depth 0 on mobile + All depths on desktop keep the accordion toggle */}
            <button
              type="button"
              onClick={() => setIsExpanded(!isExpanded)}
              className={`${depth >= 1 ? 'hidden sm:flex' : 'flex'} items-center gap-1 font-semibold text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 bg-blue-50/80 dark:bg-blue-950/60 hover:bg-blue-100/80 dark:hover:bg-blue-900/60 px-2 py-0.5 rounded-full transition cursor-pointer`}
              title={isExpanded ? 'Hide replies' : 'Show replies'}
            >
              <MessageSquare className="w-3 h-3 text-blue-500" />
              <span>{childReplies.length} {childReplies.length === 1 ? 'reply' : 'replies'}</span>
              {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
          </>
        )}
      </div>

      {commentTranslationMessage && (
        <p role="status" className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">
          {commentTranslationMessage}
        </p>
      )}

      {/* Mobile only: for subcomments (depth >= 1) with replies, full-width banner to open comment page */}
      {depth >= 1 && childReplies.length > 0 && (
        <div className="sm:hidden mt-2.5 pt-2 border-t border-blue-100/70 dark:border-blue-950/70">
          <button
            type="button"
            onClick={() => onSelectPost && onSelectPost(comment)}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-blue-50/90 dark:bg-blue-950/70 hover:bg-blue-100 dark:hover:bg-blue-900/80 active:bg-blue-200/80 text-blue-700 dark:text-blue-300 font-bold text-xs transition cursor-pointer border border-blue-200/80 dark:border-blue-900/60 shadow-2xs group"
          >
            <div className="flex items-center gap-2 min-w-0">
              <MessageSquare className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 flex-shrink-0" />
              <span className="truncate">
                {childReplies.length} {childReplies.length === 1 ? 'reply' : 'replies'} • Open thread
              </span>
            </div>
            <div className="flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 flex-shrink-0">
              <span>View</span>
              <ArrowLeft className="w-3.5 h-3.5 rotate-180 group-hover:translate-x-0.5 transition-transform" />
            </div>
          </button>
        </div>
      )}

      {/* In-line Reply Box */}
      {showReplyBox && (
        <form onSubmit={handleSendReply} className="mt-2 space-y-2 animate-in fade-in">
          <div className="flex items-center justify-between text-[11px] text-gray-500 dark:text-slate-400">
            <span>Replying to @{comment.author}</span>
            <button
              type="button"
              onClick={() => setShowReplyBox(false)}
              className="text-gray-400 dark:text-slate-500 hover:text-gray-600 dark:hover:text-slate-300 font-medium cursor-pointer"
            >
              Cancel
            </button>
          </div>
          <ReplySelectionTextarea
            rows={2}
            value={replyText}
            onValueChange={setReplyText}
            memoSender={currentUser?.isDemo ? undefined : currentUser?.username}
            defaultRecipient={currentUser?.username}
            placeholder={`Write your reply to @${comment.author}...`}
            className="w-full p-2.5 bg-white dark:bg-slate-900 rounded-xl text-xs text-gray-800 dark:text-slate-100 placeholder-gray-400 dark:placeholder-slate-500 border border-gray-200 dark:border-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-500 resize-none shadow-2xs"
          />

          {replySuccess && (
            <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-[11px] text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5 font-medium">
              <Check className="w-3.5 h-3.5 text-emerald-600" />
              <span>Reply published to the Hive blockchain!</span>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isReplying || !replyText.trim()}
              className="flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs transition shadow-2xs cursor-pointer"
            >
              {isReplying ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
              <span>{isReplying ? 'Signing...' : 'Post Reply'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Recursive Child Replies Tree */}
      {childReplies.length > 0 && (
        <>
          {/* Depth === 0: Render direct subcomments on both mobile and desktop when expanded */}
          {depth === 0 && isExpanded && (
            <div className="mt-2 space-y-1.5 border-s border-slate-200 ps-2 transition-colors sm:ps-3 dark:border-slate-700">
              {childReplies.map((child) => (
                <CommentThreadItem
                  key={child.post_id || `${child.author}/${child.permlink}`}
                  comment={child}
                  discussion={discussion}
                  postAuthor={postAuthor}
                  commentTargetLanguage={commentTargetLanguage}
                  sortOrder={sortOrder}
                  depth={depth + 1}
                  onSelectAuthor={onSelectAuthor}
                  onSelectPost={onSelectPost}
                  currentUser={currentUser}
                  onRequireLogin={onRequireLogin}
                  onRefreshDiscussion={onRefreshDiscussion}
                  onToggleFollowAuthor={onToggleFollowAuthor}
                  onToggleMuteAuthor={onToggleMuteAuthor}
                  isUserFollowing={isUserFollowing}
                  isAuthorMuted={isAuthorMuted}
                />
              ))}
            </div>
          )}

          {/* Depth >= 1: Render deeper nested sub-subcomments ONLY on desktop when expanded */}
          {depth >= 1 && isExpanded && (
            <div className="hidden sm:block mt-2 space-y-1.5 border-l border-slate-200 pl-3 dark:border-slate-700">
              {childReplies.map((child) => (
                <CommentThreadItem
                  key={child.post_id || `${child.author}/${child.permlink}`}
                  comment={child}
                  discussion={discussion}
                  postAuthor={postAuthor}
                  commentTargetLanguage={commentTargetLanguage}
                  sortOrder={sortOrder}
                  depth={depth + 1}
                  onSelectAuthor={onSelectAuthor}
                  onSelectPost={onSelectPost}
                  currentUser={currentUser}
                  onRequireLogin={onRequireLogin}
                  onRefreshDiscussion={onRefreshDiscussion}
                  onToggleFollowAuthor={onToggleFollowAuthor}
                  onToggleMuteAuthor={onToggleMuteAuthor}
                  isUserFollowing={isUserFollowing}
                  isAuthorMuted={isAuthorMuted}
                />
              ))}
            </div>
          )}
        </>
      )}
      <VoteWeightDialog
        open={voteOpen}
        username={currentUser?.username || ''}
        author={comment.author}
        permlink={comment.permlink}
        onClose={() => setVoteOpen(false)}
        onVoted={() => {
          setUpvoted(true);
          setVoteCountDelta((prev) => prev + 1);
        }}
      />
    </div>
  );
};
