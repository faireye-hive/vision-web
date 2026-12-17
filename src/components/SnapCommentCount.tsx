import { MessageCircle } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { formatSnapComments } from '../i18n/snapComments';

/** Use decorative inside controls that already expose the localized count as their accessible name. */
export function SnapCommentCount({ count, className = '', decorative = false, status }: {
  count: number;
  className?: string;
  decorative?: boolean;
  status?: 'loading' | 'unavailable';
}) {
  const { locale, t } = useI18n();
  const { countText, word } = formatSnapComments(locale, count);
  const statusLabel = status ? t(status === 'loading' ? 'shorts.commentsLoading' : 'shorts.commentsUnavailable') : undefined;
  return (
    <span
      aria-hidden={decorative || undefined}
      title={statusLabel}
      className={`snap-comment-count inline-flex max-w-full items-center justify-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-2 py-1.5 text-[12px] font-semibold leading-tight text-violet-950 dark:border-violet-800/80 dark:bg-violet-950/60 dark:text-violet-100 ${className}`}
    >
      <MessageCircle aria-hidden="true" className="snap-comment-count__icon size-3.5 shrink-0 text-violet-700 dark:text-violet-300" />
      {status ? (
        <>
          <span aria-hidden="true" className="shrink-0 font-bold">{status === 'loading' ? '…' : '—'}</span>
          {!decorative && <span className="sr-only">{statusLabel}</span>}
        </>
      ) : (
        <>
          <span className="shrink-0 font-extrabold tabular-nums">{countText}</span>{' '}
          <span className="snap-comment-count__word min-w-0 text-start [overflow-wrap:anywhere]">{word}</span>
        </>
      )}
    </span>
  );
}
