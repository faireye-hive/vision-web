import type { ReactNode } from 'react';
import { useI18n } from '../i18n/I18nContext';

export function useVotingPowerLabel(value: number | null): string {
  const { t, locale } = useI18n();
  if (value === null) return t('menu.votingPowerUnavailable');
  const formatted = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(value / 100);
  return t('menu.votingPower', { value: formatted });
}

export function VotingPowerAvatar({ value, className = '', announce = false, children }: {
  value: number | null;
  className?: string;
  announce?: boolean;
  children: ReactNode;
}) {
  const label = useVotingPowerLabel(value);
  return (
    <span
      className={`relative block shrink-0 ${className}`}
      data-voting-power={value === null ? 'unknown' : value}
      title={label}
      role={announce ? 'img' : undefined}
      aria-label={announce ? label : undefined}
    >
      <svg viewBox="0 0 100 100" fill="none" aria-hidden="true" className="pointer-events-none absolute inset-0 size-full -rotate-90">
        <circle cx="50" cy="50" r="46" pathLength="100" stroke="currentColor" strokeWidth="6.5"
          strokeDasharray={value === null ? '2 3' : undefined} className="text-slate-300 dark:text-slate-600" />
        {value !== null && value > 0 && (
          <circle cx="50" cy="50" r="46" pathLength="100" stroke="currentColor" strokeWidth="6.5" strokeLinecap="round"
            strokeDasharray={value === 100 ? undefined : `${value} 100`} className="text-emerald-600 dark:text-emerald-400" />
        )}
      </svg>
      <span className="absolute inset-[11%] overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        {children}
      </span>
    </span>
  );
}
