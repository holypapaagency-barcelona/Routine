import { useMemo } from 'react';
import type { DateStr } from '../types';
import { WEEKDAYS_SHORT, addMonths, endOfMonth, endOfWeek, fmtMonth, range, startOfMonth, startOfWeek, today } from '../lib/date';
import { occurrencesInRange } from '../lib/schedule';
import { tally } from '../lib/stats';
import { useStore } from '../store';
import { Btn, cx } from './ui';

export function MonthView({ date, setDate, goDay }: { date: DateStr; setDate: (d: DateStr) => void; goDay: (d: DateStr) => void }) {
  const { data } = useStore();
  const mFrom = startOfMonth(date);
  const mTo = endOfMonth(date);
  const from = startOfWeek(mFrom);
  const to = endOfWeek(mTo);
  const { occurrences } = useMemo(() => occurrencesInRange(data.items, data.overrides, from, to), [data.items, data.overrides, from, to]);
  const days = range(from, to);
  const td = today();

  const color = (d: DateStr) => {
    const t = tally(occurrences.filter((o) => o.date === d));
    if (!t.scheduled) return { bg: '', t };
    if (d > td) return { bg: 'bg-slate-100', t };
    const r = t.rate ?? 0;
    return { bg: r >= 0.8 ? 'bg-emerald-200' : r >= 0.5 ? 'bg-amber-200' : t.pending === t.scheduled && d === td ? 'bg-slate-100' : 'bg-rose-200', t };
  };

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-4 flex items-center justify-between gap-2">
        <Btn aria-label="Попередній місяць" onClick={() => setDate(addMonths(date, -1))}>‹</Btn>
        <div className="text-lg font-semibold">{fmtMonth(date)}</div>
        <Btn aria-label="Наступний місяць" onClick={() => setDate(addMonths(date, 1))}>›</Btn>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs text-slate-500">
        {WEEKDAYS_SHORT.map((w) => <div key={w} className="py-1">{w}</div>)}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {days.map((d) => {
          const { bg, t } = color(d);
          const inMonth = d >= mFrom && d <= mTo;
          return (
            <button key={d} onClick={() => goDay(d)} aria-label={d} className={cx('flex aspect-square flex-col md:aspect-[5/3] items-center justify-center rounded-xl text-sm', bg || 'bg-white', !inMonth && 'opacity-40', d === td && 'ring-2 ring-indigo-500')}>
              <span className="font-medium">{Number(d.slice(8))}</span>
              {t.scheduled > 0 && <span className="text-[10px] text-slate-600 md:text-xs">{t.done}/{t.scheduled}</span>}
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-500">
        <span><i className="mr-1 inline-block size-2.5 rounded bg-emerald-200" />≥80%</span>
        <span><i className="mr-1 inline-block size-2.5 rounded bg-amber-200" />50–79%</span>
        <span><i className="mr-1 inline-block size-2.5 rounded bg-rose-200" />&lt;50%</span>
        <span><i className="mr-1 inline-block size-2.5 rounded bg-slate-100" />попереду</span>
      </div>
    </div>
  );
}
