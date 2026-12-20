import { useMemo } from 'react';
import type { DateStr, Occurrence } from '../types';
import { WEEKDAYS_SHORT, addDays, endOfWeek, fmtDay, fmtRange, range, startOfWeek, today } from '../lib/date';
import { occurrencesInRange } from '../lib/schedule';
import { countable, tally } from '../lib/stats';
import { useStore } from '../store';
import { OccRow } from './OccRow';
import { Btn, cx } from './ui';

/** Routine → Тиждень: справи по днях, перенесення невідміченого на сьогодні. */
export function WeekView({ date, setDate, onOpen, goDay }: { date: DateStr; setDate: (d: DateStr) => void; onOpen: (o: Occurrence) => void; goDay: (d: DateStr) => void }) {
  const { data, setStatus, move } = useStore();
  const from = startOfWeek(date);
  const to = endOfWeek(date);
  const { occurrences, ghosts } = useMemo(() => occurrencesInRange(data.items, data.overrides, from, to), [data.items, data.overrides, from, to]);
  const t = tally(countable(occurrences, today()));
  const days = range(from, to);
  const pastPending = occurrences.filter((o) => o.status === 'pending' && o.date < today());

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-2">
        <Btn aria-label="Попередній тиждень" onClick={() => setDate(addDays(date, -7))}>‹</Btn>
        <div className="text-center">
          <div className="text-lg font-semibold">{fmtRange(from, to)}</div>
          <div className="text-sm text-slate-500">{t.scheduled ? `Виконання ${Math.round((t.effort ?? 0) * 100)}%` : 'Тиждень без справ'}</div>
        </div>
        <Btn aria-label="Наступний тиждень" onClick={() => setDate(addDays(date, 7))}>›</Btn>
      </div>
      {pastPending.length > 0 && (
        <div className="mb-3 flex items-center justify-between gap-2 rounded-2xl bg-amber-50 p-3 text-sm text-amber-800">
          <span>{pastPending.length} невідмічених у минулих днях</span>
          <Btn variant="ghost" onClick={() => move(pastPending, today())}>Перенести на сьогодні</Btn>
        </div>
      )}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(17rem,1fr))] gap-3">
        {days.map((d, i) => {
          const list = [...occurrences.filter((o) => o.date === d), ...ghosts.filter((g) => g.date === d)].sort((a, b) => (a.time ?? '99').localeCompare(b.time ?? '99'));
          const dt = tally(occurrences.filter((o) => o.date === d));
          return (
            <section key={d} className={cx('rounded-2xl p-2', d === today() ? 'bg-indigo-50/70 ring-1 ring-indigo-200' : 'bg-slate-100/60')}>
              <button onClick={() => goDay(d)} className="mb-2 flex w-full items-baseline justify-between px-1 text-left">
                <span className="font-semibold">{WEEKDAYS_SHORT[i]} <span className="font-normal text-slate-500">{fmtDay(d)}</span></span>
                <span className="text-xs text-slate-500">{dt.scheduled ? `${dt.done}/${dt.scheduled}${dt.effort ? ` · ${Math.round(dt.effort * 100)}%` : ''}` : '—'}</span>
              </button>
              <div className="flex flex-col gap-1.5">
                {list.length === 0 && <div className="px-1 py-2 text-sm text-slate-400">Вільний день</div>}
                {list.map((o) => <OccRow key={o.key + (o.ghost ? '-g' : '')} occ={o} compact onOpen={onOpen} onToggle={(oc, s) => setStatus([oc], s)} />)}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
