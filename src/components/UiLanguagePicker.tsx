import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, Languages } from 'lucide-react';
import { UI_LOCALES, UiLocale } from '../i18n/messages';
import { useI18n } from '../i18n/I18nContext';

function LanguageChoices({ onSelect }: { onSelect?: (locale: UiLocale) => void }) {
  const { locale, setLocale, t } = useI18n();
  return (
    <div>
      <p className="px-1.5 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
        {t('menu.language')}
      </p>
      <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label={t('menu.language')}>
        {UI_LOCALES.map((item) => {
          const selected = locale === item.code;
          return (
            <button
              key={item.code}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => {
                setLocale(item.code);
                onSelect?.(item.code);
              }}
              className={`flex min-h-10 items-center justify-center gap-1 rounded-xl border px-1 text-center text-[11px] font-semibold transition cursor-pointer ${
                selected
                  ? 'border-blue-300 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200'
                  : 'border-slate-200/80 bg-white text-slate-700 hover:border-blue-200 hover:bg-blue-50/70 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-blue-900 dark:hover:bg-blue-950/30'
              }`}
            >
              {selected && <Check className="h-3 w-3 shrink-0" />}
              <span className="min-w-0 [overflow-wrap:anywhere]">{item.native}</span>
            </button>
          );
        })}
      </div>
      <p className="px-1.5 pt-1.5 text-[10px] text-slate-400 dark:text-slate-500">{t('menu.languageHint')}</p>
    </div>
  );
}

/** Inline choices for an already open menu. */
export function UiLanguagePicker({ onSelect, compact = false }: { onSelect?: (locale: UiLocale) => void; compact?: boolean }) {
  const { locale, setLocale, t } = useI18n();
  const selectId = useId();
  if (compact) return (
    <div className="flex min-h-10 items-center gap-2.5 px-2 py-1 text-base font-normal tracking-[0.03em] text-slate-700 dark:text-slate-200">
      <Languages className="h-5 w-5 shrink-0 text-slate-500 dark:text-slate-400" />
      <label htmlFor={selectId} className="flex-1">{t('menu.language')}</label>
      <select id={selectId} value={locale} title={t('menu.languageHint')} onChange={(event) => {
        const value = event.target.value as UiLocale;
        setLocale(value);
        onSelect?.(value);
      }} className="min-w-0 max-w-[55%] rounded-md border border-slate-200 bg-slate-50 px-1.5 py-1 text-sm font-normal tracking-[0.03em] text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
        {UI_LOCALES.map((item) => <option key={item.code} value={item.code}>{item.native}</option>)}
      </select>
    </div>
  );
  return <LanguageChoices onSelect={onSelect} />;
}

/** Standalone menu for visitors who are not signed in. */
export function UiLanguageButton() {
  const { locale, t } = useI18n();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const current = UI_LOCALES.find((item) => item.code === locale);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: Event) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        rootRef.current?.querySelector('button')?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('focusin', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('focusin', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative hidden shrink-0 sm:block">
      <button
        id="ui-language-trigger"
        type="button"
        aria-label={t('menu.languageHint')}
        aria-controls={open ? 'ui-language-menu' : undefined}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        title={t('menu.languageHint')}
        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-blue-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-blue-800 cursor-pointer"
      >
        <Languages className="h-3.5 w-3.5" />
        <span className="hidden @min-[63rem]/shell:inline max-w-20 truncate">{current?.native}</span>
      </button>
      {open && (
        <div
          id="ui-language-menu"
          className="absolute end-0 z-50 mt-2 w-80 max-h-[calc(100dvh-6rem)] overflow-y-auto overscroll-contain max-w-[calc(100vw-8rem)] rounded-2xl border border-slate-200 bg-white p-2.5 shadow-xl dark:border-slate-800 dark:bg-slate-900"
        >
          <LanguageChoices onSelect={() => {
            setOpen(false);
            rootRef.current?.querySelector('button')?.focus();
          }} />
        </div>
      )}
    </div>
  );
}
