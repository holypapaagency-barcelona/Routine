import { useMemo, useState } from 'react';
import type { DateStr, Item, Occurrence, Status } from '../types';
import { addDays, fmtDay, fmtWeekday, today } from '../lib/date';
import { buildOcc, occurrencesInRange, sortPicks } from '../lib/schedule';
import { countable, tally, timeTotals } from '../lib/stats';
import { LEVEL_LABEL, LEVEL_TEXT, levelOf, pctOf } from '../lib/progress';
import { fmtSpent } from '../lib/timer';
import { useStore } from '../store';
import { OccRow } from './OccRow';
import { Btn, Empty, cx } from './ui';
import { categoryOf } from '../types';

/** Routine → День: розклад дня, прогрес, масові дії, блок «Рутини на вибір». */
export function DayView({ date, setDate, onOpen, onNew, onNewPick, onEditItem, onPrompt }: { date: DateStr; setDate: (d: DateStr) => void; onOpen: (o: Occurrence) => void; onNew: () => void; onNewPick: () => void; onEditItem: (id: string) => void; onPrompt: (o: Occurrence) => void }) {
  const { data, setStatus, move, pick } = useStore();
  const [selecting, setSelecting] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const { occurrences, ghosts } = useMemo(() => occurrencesInRange(data.items, data.overrides, date, date), [data.items, data.overrides, date]);
  const counted = countable(occurrences, date > today() ? date : today());
  const t = tally(counted);
  const time = timeTotals(counted);
  const isToday = date === today();
  const all = [...occurrences, ...ghosts].sort((a, b) => (a.time ?? '99').localeCompare(b.time ?? '99'));
  const picks = useMemo(() => sortPicks(data.items), [data.items]);
  const chosen = occurrences.filter((o) => sel.has(o.key));

  const toggle = (o: Occurrence, s: Status) => {
    if (selecting) setSel((p) => { const n = new Set(p); n.has(o.key) ? n.delete(o.key) : n.add(o.key); return n; });
    else setStatus([o], s);
  };
  /** Відмітка рутини на день: потрапляє в розклад і відразу пропонує «Почати / Завершити» (таймер). */
  const togglePick = (item: Item, on: boolean) => {
    pick(item.id, date, on);
    if (on) onPrompt(buildOcc(item, date, { picked: true }));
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
          <div className="mb-1.5 flex justify-between text-sm"><span>Виконано {t.done} з {t.scheduled}{t.partial ? ` (+${t.partial} частково)` : ''}</span><span className={cx('font-semibold', LEVEL_TEXT[levelOf(t.effort ?? 0)])}>{pctOf(t.effort ?? 0)}%</span></div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${(t.rate ?? 0) * 100}%` }} /></div>
          <div className="mt-1.5 flex justify-between text-xs text-slate-500">
            <span>{time.plannedSec > 0 ? `⏱ ${fmtSpent(time.spentSec)} з ${fmtSpent(time.plannedSec)} за таймером` : 'виконання за запланованим часом'}</span>
            <span className={LEVEL_TEXT[levelOf(t.effort ?? 0)]}>{LEVEL_LABEL[levelOf(t.effort ?? 0)]}</span>
          </div>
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
          </>
        )}
      </div>

      {all.length === 0 ? (
        <Empty title="На цей день нічого не заплановано" hint="Додайте справу або рутину — вона зʼявиться тут." action={<Btn variant="primary" onClick={onNew}>+ Додати</Btn>} />
      ) : (
        <div className="flex flex-col gap-2">
          {all.map((o) => <OccRow key={o.key + (o.ghost ? '-g' : '')} occ={o} onToggle={toggle} onOpen={onOpen} selecting={selecting} selected={sel.has(o.key)} onStart={o.item.recurrence.type === 'pick' ? onPrompt : undefined} />)}
        </div>
      )}

      <section className="mt-4 rounded-2xl bg-surface p-3 shadow-sm" aria-label="Рутини на вибір">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="font-semibold">🎯 Рутини на вибір</h2>
          <Btn variant="soft" onClick={onNewPick}>＋ Рутина</Btn>
        </div>
        {picks.length === 0 ? (
          <p className="text-sm text-slate-500">Додайте щоденні справи, з яких ви самі обираєте, що робити сьогодні. Відмічена рутина потрапляє в день і запускається з таймером; витрачений час іде в «Прогрес».</p>
        ) : (
          <ul className="flex flex-col">
            {picks.map((item, n) => {
              const occ = occurrences.find((o) => o.item.id === item.id);
              const locked = !!occ && (occ.status !== 'pending' || !!occ.spentSec);
              return (
                <li key={item.id} className="flex items-center gap-1">
                  <label className={cx('flex min-h-11 min-w-0 flex-1 items-center gap-3', locked && 'opacity-70')}>
                    <input type="checkbox" className="size-6 shrink-0 accent-indigo-600" checked={!!occ} disabled={locked} onChange={(e) => togglePick(item, e.target.checked)} aria-label={`Обрати на цей день: ${item.title}`} />
                    <span className="min-w-0">
                      <span className="block truncate"><span className="tabular-nums text-slate-400">{n + 1}. </span>{item.title}</span>
                      <span className="flex items-center gap-1 text-xs text-slate-500"><i className="inline-block size-2 rounded-full" style={{ background: categoryOf(item.category).color }} />{item.durationMin > 0 ? `${item.durationMin} хв` : 'без ліміту'}</span>
                    </span>
                  </label>
                  <button aria-label={`Редагувати: ${item.title}`} onClick={() => onEditItem(item.id)} className="grid size-10 shrink-0 place-items-center rounded-full text-slate-400 hover:bg-slate-100">✎</button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
