import { useMemo, useState } from 'react';
import type { Occurrence } from '../types';
import { addDays, endOfWeek, fmtDay, today } from '../lib/date';
import { occurrencesInRange } from '../lib/schedule';
import { tally } from '../lib/stats';
import { useStore } from '../store';
import { useTrello } from '../trello';
import { OccRow } from './OccRow';
import { Btn, Empty, cx } from './ui';

const BOARD_KEY = 'routine.work.board';

const isWork = (o: Occurrence) => o.item.category === 'work' || !!o.item.trelloId;

export function WorkView({ onOpen, onNew, onOpenSettings }: { onOpen: (o: Occurrence) => void; onNew: () => void; onOpenSettings: () => void }) {
  const { data, setStatus, move } = useStore();
  const trello = useTrello();
  const td = today();
  const weekEnd = endOfWeek(td);
  const tomorrow = addDays(td, 1);

  // Sub-tabs: all work, one per synced Trello board, and work tasks that are not in Trello.
  const boards = trello.cfg.knownBoards.filter((b) => trello.cfg.boards.includes(b.id));
  const [picked, setPicked] = useState<string>(() => localStorage.getItem(BOARD_KEY) ?? 'all');
  const pick = (id: string) => { setPicked(id); try { localStorage.setItem(BOARD_KEY, id); } catch { /* ignore */ } };

  const everything = useMemo(() => {
    const { occurrences } = occurrencesInRange(data.items, data.overrides, addDays(td, -30), addDays(td, 60));
    return occurrences.filter(isWork);
  }, [data.items, data.overrides, td]);
  const hasLocal = everything.some((o) => !o.item.trelloId);
  const board = picked === 'all' || picked === 'local' || boards.some((b) => b.id === picked) ? picked : 'all';
  const all = everything.filter((o) => board === 'all' || (board === 'local' ? !o.item.trelloId : o.item.trelloBoard === board));
  const undated = trello.undated.filter((c) => board === 'all' || (board !== 'local' && c.idBoard === board));

  const overdue = all.filter((o) => o.date < td && o.status === 'pending');
  const sections = [
    { title: 'Сьогодні', list: all.filter((o) => o.date === td) },
    { title: 'Завтра', list: all.filter((o) => o.date === tomorrow) },
    { title: 'Цього тижня', list: all.filter((o) => o.date > tomorrow && o.date <= weekEnd) },
    { title: 'Пізніше', list: all.filter((o) => o.date > weekEnd && o.date > tomorrow) },
  ];
  const week = tally(all.filter((o) => o.date >= addDays(weekEnd, -6) && o.date <= td));
  const fromTrello = all.filter((o) => o.item.trelloId && o.status === 'pending' && o.date >= td).length;
  const openCount = all.filter((o) => o.status === 'pending' && o.date >= td).length;
  const syncText = { off: '', idle: 'Синхронізовано', syncing: 'Синхронізація…', 'needs-auth': 'Ключ/токен недійсні', offline: 'Немає мережі', error: 'Помилка' }[trello.status];

  const row = (o: Occurrence, showDate: boolean) => (
    <div key={o.key}>
      {(showDate || o.item.link) && (
        <div className="mb-0.5 flex items-center justify-between px-1 text-xs text-slate-400">
          <span>{showDate ? fmtDay(o.date) : ''}</span>
          {o.item.link && <a href={o.item.link} target="_blank" rel="noreferrer" className="text-indigo-600">Trello ↗</a>}
        </div>
      )}
      <OccRow occ={o} onOpen={onOpen} onToggle={(oc, s) => setStatus([oc], s)} />
    </div>
  );

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h1 className="text-lg font-semibold">Work</h1>
        <Btn variant="primary" onClick={onNew}>+ Задача</Btn>
      </div>

      {trello.cfg.enabled ? (
        <div className="mb-4 flex items-center justify-between gap-2 rounded-2xl bg-white p-3 text-sm shadow-sm">
          <div className="min-w-0">
            <div className="font-medium">Trello · {syncText}</div>
            <div className="truncate text-xs text-slate-500">
              {trello.cfg.boards.length ? `${trello.cfg.boards.length} дошок` : 'Оберіть дошки в «Ще → Trello»'}
              {trello.cfg.lastSync ? ` · ${new Date(trello.cfg.lastSync).toLocaleTimeString('uk', { hour: '2-digit', minute: '2-digit' })}` : ''}
              {trello.message ? ` · ${trello.message}` : ''}
            </div>
          </div>
          <Btn variant="soft" disabled={trello.status === 'syncing'} onClick={trello.syncNow}>↻</Btn>
        </div>
      ) : (
        <button onClick={onOpenSettings} className="mb-4 w-full rounded-2xl border border-dashed border-indigo-300 bg-indigo-50/60 p-3 text-left text-sm text-indigo-700">
          Підключіть Trello, щоб робочі задачі синхронізувались у обидва боки → «Ще → Trello»
        </button>
      )}

      {(boards.length > 0 || hasLocal) && (
        <div role="tablist" aria-label="Дошки" className="-mx-1 mb-4 flex gap-1.5 overflow-x-auto px-1 pb-1">
          {[{ id: 'all', name: 'Усі' }, ...boards, ...(hasLocal && boards.length > 0 ? [{ id: 'local', name: 'Без Trello' }] : [])].map((b) => (
            <button key={b.id} role="tab" aria-selected={board === b.id} onClick={() => pick(b.id)} className={cx('min-h-9 shrink-0 rounded-full border px-3.5 text-sm', board === b.id ? 'border-indigo-600 bg-indigo-600 font-medium text-white' : 'border-slate-200 bg-white text-slate-600')}>
              {b.name}
            </button>
          ))}
        </div>
      )}

      <div className="mb-4 grid grid-cols-3 gap-2">
        {[
          { l: 'Відкрито', v: String(openCount) },
          { l: 'Прострочено', v: String(overdue.length), warn: overdue.length > 0 },
          { l: week.rate === null ? 'Тиждень' : 'Тиждень, виконано', v: week.rate === null ? '—' : `${Math.round(week.rate * 100)}%` },
        ].map((s) => (
          <div key={s.l} className="rounded-2xl bg-white p-3 text-center shadow-sm">
            <div className={`text-xl font-bold ${s.warn ? 'text-rose-600' : ''}`}>{s.v}</div>
            <div className="text-xs text-slate-500">{s.l}</div>
          </div>
        ))}
      </div>
      {fromTrello > 0 && <p className="mb-3 text-xs text-slate-400">З них із Trello: {fromTrello}</p>}

      {overdue.length > 0 && (
        <section className="mb-5">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-rose-600">⏰ Прострочено ({overdue.length})</h2>
            <Btn variant="ghost" onClick={() => move(overdue, td)}>Усе на сьогодні</Btn>
          </div>
          <div className="flex flex-col gap-2">{overdue.map((o) => row(o, true))}</div>
        </section>
      )}

      {sections.map(({ title, list }) => list.length > 0 && (
        <section key={title} className="mb-5">
          <h2 className="mb-2 text-sm font-semibold text-slate-600">{title}</h2>
          <div className="flex flex-col gap-2">{list.map((o) => row(o, title !== 'Сьогодні' && title !== 'Завтра'))}</div>
        </section>
      ))}

      {undated.length > 0 && (
        <section className="mb-5">
          <h2 className="mb-2 text-sm font-semibold text-slate-600">Trello без терміну ({undated.length})</h2>
          <div className="flex flex-col gap-2">
            {undated.map((c) => (
              <div key={c.id} className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white p-2 pl-3 shadow-sm">
                <div className="min-w-0 flex-1 py-1">
                  <div className="truncate font-medium">{c.name}</div>
                  <div className="truncate text-xs text-slate-500">{c.listName ?? 'Trello'}{c.shortUrl && <> · <a href={c.shortUrl} target="_blank" rel="noreferrer" className="text-indigo-600">відкрити ↗</a></>}</div>
                </div>
                <Btn variant="soft" onClick={() => void trello.assignDue(c, 'today')}>Сьогодні</Btn>
                <Btn variant="ghost" onClick={() => void trello.assignDue(c, 'tomorrow')}>Завтра</Btn>
              </div>
            ))}
          </div>
        </section>
      )}

      {all.length === 0 && undated.length === 0 && <Empty title="Робочих задач поки немає" hint="Додайте задачу в категорії «Робота» або підключіть Trello в розділі «Ще»." action={<Btn variant="primary" onClick={onNew}>+ Задача</Btn>} />}
    </div>
  );
}
