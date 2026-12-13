import { useMemo, useState } from 'react';
import type { DateStr, Occurrence, Status } from '../types';
import { addDays, fmtDay, fmtWeekday, today } from '../lib/date';
import { occurrencesInRange } from '../lib/schedule';
import { countable, tally } from '../lib/stats';
import { useStore } from '../store';
import { OccRow } from './OccRow';
import { Btn, Empty } from './ui';

export function DayView({ date, setDate, onOpen, onNew }: { date: DateStr; setDate: (d: DateStr) => void; onOpen: (o: Occurrence) => void; onNew: () => void }) {
  const { data, setStatus, move } = useStore();
  const [selecting, setSelecting] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const { occurrences, ghosts } = useMemo(() => occurrencesInRange(data.items, data.overrides, date, date), [data.items, data.overrides, date]);
  const t = tally(countable(occurrences, date > today() ? date : today()));
  const isToday = date === today();
  const all = [...occurrences, ...ghosts].sort((a, b) => (a.time ?? '99').localeCompare(b.time ?? '99'));
  const chosen = occurrences.filter((o) => sel.has(o.key));

  const toggle = (o: Occurrence, s: Status) => {
    if (selecting) setSel((p) => { const n = new Set(p); n.has(o.key) ? n.delete(o.key) : n.add(o.key); return n; });
    else setStatus([o], s);
  };
  const exit = () => { setSelecting(false); setSel(new Set()); };
  const bulk = (fn: (os: Occurrence[]) => void, scope: 'sel' | 'pending') => {
    const target = scope === 'sel' ? chosen : occurrences.filter((o) => o.status === 'pending');
    if (target.length) fn(target);
    exit();
  };

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-4 flex items-center justify-between gap-2">
        <Btn aria-label="Попередній день" onClick={() => setDate(addDays(date, -1))}>‹</Btn>
        <div className="text-center">
          <div className="text-lg font-semibold capitalize">{isToday ? 'Сьогодні' : fmtWeekday(date)}</div>
          <div className="text-sm text-slate-500">{fmtDay(date)}</div>
        </div>
        <Btn aria-label="Наступний день" onClick={() => setDate(addDays(date, 1))}>›</Btn>
      </div>

      {!isToday && <button onClick={() => setDate(today())} className="mb-3 text-sm text-indigo-600">До сьогодні</button>}

      {t.scheduled > 0 && (
        <div className="mb-4 rounded-2xl bg-surface p-3 shadow-sm">
          <div className="mb-1.5 flex justify-between text-sm"><span>Виконано {t.done} з {t.scheduled}{t.partial ? ` (+${t.partial} частково)` : ''}</span><span className="font-semibold">{Math.round((t.rate ?? 0) * 100)}%</span></div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${(t.rate ?? 0) * 100}%` }} /></div>
        </div>
      )}

      <div className="mb-3 flex flex-wrap gap-2">
        {selecting ? (
          <>
            <Btn variant="ghost" onClick={exit}>Скасувати</Btn>
            <Btn variant="soft" disabled={!chosen.length} onClick={() => bulk((os) => setStatus(os, 'done'), 'sel')}>✓ Виконано ({chosen.length})</Btn>
            <Btn variant="soft" disabled={!chosen.length} onClick={() => bulk((os) => setStatus(os, 'skipped'), 'sel')}>✕ Пропуск</Btn>
            <Btn variant="soft" disabled={!chosen.length} onClick={() => bulk((os) => move(os, addDays(date, 1), undefined), 'sel')}>→ Завтра</Btn>
          </>
        ) : (
          <>
            <Btn variant="ghost" disabled={!occurrences.length} onClick={() => setSelecting(true)}>Вибрати</Btn>
            <Btn variant="ghost" disabled={!occurrences.some((o) => o.status === 'pending')} onClick={() => bulk((os) => move(os, addDays(date, 1)), 'pending')}>Невиконані → завтра</Btn>
            <Btn variant="ghost" disabled={!occurrences.some((o) => o.status === 'pending')} onClick={() => bulk((os) => setStatus(os, 'done'), 'pending')}>Всі виконано</Btn>
          </>
        )}
      </div>

      {all.length === 0 ? (
        <Empty title="На цей день нічого не заплановано" hint="Додайте справу або рутину — вона зʼявиться тут." action={<Btn variant="primary" onClick={onNew}>+ Додати</Btn>} />
      ) : (
        <div className="flex flex-col gap-2">
          {all.map((o) => <OccRow key={o.key + (o.ghost ? '-g' : '')} occ={o} onToggle={toggle} onOpen={onOpen} selecting={selecting} selected={sel.has(o.key)} />)}
        </div>
      )}
    </div>
  );
}
