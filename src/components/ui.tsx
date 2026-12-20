import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { Status } from '../types';
import type { SyncStatus } from '../lib/drive';

export const cx = (...a: (string | false | undefined | null)[]) => a.filter(Boolean).join(' ');

export function Btn({ variant = 'ghost', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger' | 'soft' }) {
  return (
    <button
      {...p}
      className={cx(
        'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-3.5 text-sm font-medium transition active:scale-[.97]',
        variant === 'primary' && 'bg-indigo-600 text-white shadow-sm hover:bg-indigo-700',
        variant === 'soft' && 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100',
        variant === 'ghost' && 'border border-slate-200 bg-surface text-slate-700 hover:bg-slate-50',
        variant === 'danger' && 'border border-rose-200 bg-surface text-rose-600 hover:bg-rose-50',
        className,
      )}
    />
  );
}

/** Підписи стану інтеграції (Drive, Календар, Trello). */
export const STATUS_TEXT: Record<SyncStatus, string> = {
  off: 'Вимкнено', idle: 'Синхронізовано', syncing: 'Синхронізація…', 'needs-auth': 'Потрібен вхід у Google', offline: 'Немає мережі', error: 'Помилка',
};

/** Час «ГГ:ХХ» для підписів «оновлено …». */
export const hhmm = (ms: number) => new Date(ms).toLocaleTimeString('uk', { hour: '2-digit', minute: '2-digit' });

/**
 * Перемикач підвкладок (Routine, Work, Laboratory, Val del Mar, Прогрес, Тема).
 * `badge` — червоний лічильник (потрібна увага), `count` — сірий (просто кількість).
 */
export function SubTabs<T extends string>({ label, tabs, value, onChange, className }: { label: string; tabs: { id: T; label: string; badge?: number; count?: number }[]; value: T; onChange: (id: T) => void; className?: string }) {
  return (
    <div role="tablist" aria-label={label} className={cx('mb-4 flex gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1', className ?? 'mx-auto max-w-2xl')}>
      {tabs.map((s) => (
        <button key={s.id} role="tab" aria-selected={value === s.id} onClick={() => onChange(s.id)}
          className={cx('relative flex min-h-11 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-[13px] sm:text-sm', value === s.id ? 'bg-surface font-semibold text-indigo-600 shadow-sm' : 'text-slate-500')}>
          {s.label}
          {!!s.badge && <i className="grid min-w-4 place-items-center rounded-full bg-rose-500 px-1 text-[10px] font-bold not-italic leading-4 text-white">{s.badge > 99 ? '99+' : s.badge}</i>}
          {!s.badge && !!s.count && <i className="rounded-full bg-slate-200 px-2 text-xs font-bold not-italic text-slate-600">{s.count}</i>}
        </button>
      ))}
    </div>
  );
}

/** Картка стану джерела даних: «Назва · стан», деталі одним рядком і кнопка «↻» оновити вручну. */
export function StatusCard({ title, detail, onRefresh, busy }: { title: string; detail?: string; onRefresh: () => void; busy?: boolean }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-2 rounded-2xl bg-surface p-3 text-sm shadow-sm">
      <div className="min-w-0">
        <div className="font-medium">{title}</div>
        {detail && <div className="truncate text-xs text-slate-500">{detail}</div>}
      </div>
      <Btn variant="soft" aria-label="Оновити" disabled={busy} onClick={onRefresh}>↻</Btn>
    </div>
  );
}

/** Розгортний рядок списку (налаштування інтеграцій у «Ще»): заголовок зі стрілкою, вміст по дотику. */
export function Disclosure({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group pb-2">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 font-semibold [&::-webkit-details-marker]:hidden">
        <span>{title}</span><span className="text-slate-400 transition-transform group-open:rotate-90" aria-hidden>›</span>
      </summary>
      {children}
    </details>
  );
}

export function Empty({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-surface/60 px-6 py-12 text-center">
      <div className="text-3xl">🗓️</div>
      <div className="font-semibold text-slate-700">{title}</div>
      {hint && <div className="max-w-xs text-sm text-slate-500">{hint}</div>}
      {action}
    </div>
  );
}

/** Колір і значок кожного статусу справи. */
export const STATUS_STYLE: Record<Status, { chip: string; icon: string }> = {
  pending: { chip: 'bg-slate-100 text-slate-600', icon: '○' },
  done: { chip: 'bg-emerald-100 text-emerald-700', icon: '✓' },
  partial: { chip: 'bg-amber-100 text-amber-700', icon: '◐' },
  skipped: { chip: 'bg-rose-100 text-rose-700', icon: '✕' },
};

/** Модальне вікно: знизу на телефоні, по центру на комп'ютері; закривається тапом по фону. */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 sm:items-center dark:bg-black/60" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className="safe-b max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl bg-surface p-5 shadow-2xl sm:max-w-lg sm:rounded-3xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button aria-label="Закрити" onClick={onClose} className="grid size-9 place-items-center rounded-full text-slate-500 hover:bg-slate-100">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="mb-3 block">
    <span className="mb-1 block text-xs font-medium text-slate-500">{label}</span>
    {children}
  </label>
);
/** Спільний стиль полів введення. */
export const inputCls = 'h-11 w-full rounded-xl border border-slate-200 bg-surface px-3 text-base outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100';
