import type { UiLocale } from './messages';

type Copy = {
  singular: string;
  plural: string;
  view: string;
  hide: string;
  forms?: Partial<Record<Intl.LDMLPluralRule, string>>;
  viewSuffix?: boolean;
};

const COPY: Record<UiLocale, Copy> = {
  en: { singular: 'comment', plural: 'comments', view: 'View', hide: 'Hide comments' },
  pt: { singular: 'comentário', plural: 'comentários', view: 'Ver', hide: 'Ocultar comentários' },
  es: { singular: 'comentario', plural: 'comentarios', view: 'Ver', hide: 'Ocultar comentarios' },
  zh: { singular: '条评论', plural: '条评论', view: '查看', hide: '隐藏评论' },
  hi: { singular: 'टिप्पणी', plural: 'टिप्पणियाँ', view: 'देखें', hide: 'टिप्पणियाँ छिपाएँ', viewSuffix: true },
  ar: { singular: 'تعليق', plural: 'تعليق', view: 'عرض', hide: 'إخفاء التعليقات', forms: { zero: 'تعليقات', few: 'تعليقات' } },
  fr: { singular: 'commentaire', plural: 'commentaires', view: 'Voir', hide: 'Masquer les commentaires' },
  bn: { singular: 'টি মন্তব্য', plural: 'টি মন্তব্য', view: 'দেখুন', hide: 'মন্তব্য লুকান', viewSuffix: true },
  ru: { singular: 'комментарий', plural: 'комментариев', view: 'Показать', hide: 'Скрыть комментарии', forms: { one: 'комментарий', few: 'комментария' } },
  id: { singular: 'komentar', plural: 'komentar', view: 'Lihat', hide: 'Sembunyikan komentar' },
  ur: { singular: 'تبصرہ', plural: 'تبصرے', view: 'دیکھیں', hide: 'تبصرے چھپائیں', viewSuffix: true },
  de: { singular: 'Kommentar', plural: 'Kommentare', view: 'Anzeigen:', hide: 'Kommentare ausblenden' },
  ja: { singular: '件のコメント', plural: '件のコメント', view: 'を表示', hide: 'コメントを非表示' , viewSuffix: true },
  vi: { singular: 'bình luận', plural: 'bình luận', view: 'Xem', hide: 'Ẩn bình luận' },
  mr: { singular: 'टिप्पणी', plural: 'टिप्पण्या', view: 'पहा', hide: 'टिप्पण्या लपवा', viewSuffix: true },
};

const formatters = new Map<UiLocale, Intl.NumberFormat>();
const rules = new Map<UiLocale, Intl.PluralRules>();

/** Shared wording for feed cards and the opened Snap. Zero is a visible count, not a missing badge. */
export function formatSnapComments(locale: UiLocale, count: number) {
  const normalized = Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
  const language = locale === 'pt' ? 'pt-BR' : locale;
  let formatter = formatters.get(locale);
  if (!formatter) {
    formatter = new Intl.NumberFormat(language);
    formatters.set(locale, formatter);
  }
  const countText = formatter.format(normalized);
  const copy = COPY[locale];
  let word = normalized === 1 ? copy.singular : copy.plural;
  if (copy.forms) {
    let pluralRules = rules.get(locale);
    if (!pluralRules) {
      pluralRules = new Intl.PluralRules(language);
      rules.set(locale, pluralRules);
    }
    word = copy.forms[pluralRules.select(normalized)] ?? word;
  }
  const label = `${countText} ${word}`;
  return {
    countText,
    word,
    label,
    viewLabel: copy.viewSuffix ? `${label}${locale === 'ja' ? '' : ' '}${copy.view}` : `${copy.view} ${label}`,
    hideLabel: copy.hide,
  };
}
