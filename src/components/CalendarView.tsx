import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DateStr } from '../types';
import { WEEKDAYS_SHORT, fmtDay, fmtRange, fmtWeekday, parseDate, range, today } from '../lib/date';
import { listWindow } from '../lib/calendar';
import { eventsByDay, stepDate, toCalEvent, visibleRange, type CalEvent, type CalMode } from '../lib/calview';
import { getToken } from '../lib/drive';
import { savedClientId } from '../lib/gate';
import { useCalendar } from '../calendar';
import { Btn, SubTabs, cx } from './ui';

const MONTHS = ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'];
const MODES: { id: CalMode; label: string }[] = [{ id: 'day', label: 'День' }, { id: 'week', label: 'Тиждень' }, { id: 'month', label: 'Місяць' }];
const REFRESH_MS = 5 * 60_000;
/** Телефон: вузький екран (< 768px, як брейкпоінт інтерфейсу); там календар лише у вигляді «День». */
const PHONE_QUERY = '(max-width: 767px)';
const usePhone = () => {
  const [phone, setPhone] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(PHONE_QUERY).matches);
  useEffect(() => {
    const mq = matchMedia(PHONE_QUERY);
    const on = () => setPhone(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return phone;
};

const chip = (e: CalEvent) => (e.birthday ? 'bg-rose-50 text-rose-700' : e.mine ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-700');
const timeText = (e: CalEvent) => (e.allDay ? 'увесь день' : `${e.time}${e.endTime ? `–${e.endTime}` : ''}`);

/** Дзеркало Google Календаря (основний + обрані в «Ще»): усі записані події за обраний день, тиждень або місяць. Лише перегляд. */
export function CalendarView({ onOpenSettings }: { onOpenSettings: () => void }) {
  const cal = useCalendar();
  const cid = savedClientId();
  const connected = !!cid && cal.cfg.enabled;
  const phone = usePhone();
  const [chosen, setMode] = useState<CalMode>('week');
  const mode: CalMode = phone ? 'day' : chosen;
  const [date, setDate] = useState<DateStr>(today());
  const [events, setEvents] = useState<CalEvent[]>([]);
  const [state, setState] = useState<{ loading: boolean; error?: string; at?: number }>({ loading: false });
  const [tick, setTick] = useState(0);
  const calsKey = cal.cfg.calendars.join(',');
  const { from, to } = useMemo(() => visibleRange(mode, date), [mode, date]);

  useEffect(() => {
    if (!connected || !cid) return;
    let live = true;
    setState((s) => ({ ...s, loading: true, error: undefined }));
    void (async () => {
      try {
        await getToken(cid, false);
        const ids = ['primary', ...cal.cfg.calendars];
        const results = await Promise.allSettled(ids.map((id) => listWindow(cid, id, from, to)));
        if (!live) return;
        const ok = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
        const failed = results.filter((r) => r.status === 'rejected').length;
        if (failed === results.length) throw (results[0] as PromiseRejectedResult).reason;
        const seen = new Set<string>();
        const list = ok.map(toCalEvent).filter((e): e is CalEvent => !!e && !seen.has(`${e.cal}|${e.id}`) && !!seen.add(`${e.cal}|${e.id}`));
        setEvents(list);
        setState({ loading: false, at: Date.now(), ...(failed ? { error: `Не вдалося завантажити календарів: ${failed}` } : {}) });
      } catch (e) {
        if (live) setState((s) => ({ ...s, loading: false, error: e instanceof Error ? e.message : 'Не вдалося завантажити календар' }));
      }
    })();
    return () => { live = false; };
  }, [connected, cid, from, to, calsKey, tick]);

  useEffect(() => {
    if (!connected) return;
    const kick = () => { if (document.visibilityState === 'visible') setTick((n) => n + 1); };
    const iv = setInterval(kick, REFRESH_MS);
    document.addEventListener('visibilitychange', kick);
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', kick); };
  }, [connected]);

  const byDay = useMemo(() => eventsByDay(events, from, to), [events, from, to]);
  const open = useCallback((d: DateStr) => { setDate(d); setMode('day'); }, []);
  const title = mode === 'day' ? `${fmtWeekday(date)}, ${fmtDay(date)}` : mode === 'week' ? fmtRange(from, to) : `${MONTHS[parseDate(date).getMonth()]} ${parseDate(date).getFullYear()}`;
  const isToday = date === today() || (mode === 'week' && today() >= from && today() <= to) || (mode === 'month' && date.slice(0, 7) === today().slice(0, 7));

  const eventRow = (e: CalEvent) => (
    <div key={`${e.cal}|${e.id}|${e.date}`} className={cx('flex items-baseline gap-2 rounded-xl px-3 py-2 text-sm', chip(e))}>
      <span className="shrink-0 text-xs tabular-nums opacity-80">{timeText(e)}</span>
      <span className="min-w-0 flex-1 break-words font-medium">{e.title}</span>
    </div>
  );
  const dayList = (d: DateStr, compactHeader = false) => {
    const list = byDay.get(d) ?? [];
    return (
      <section key={d} className={cx('rounded-2xl p-2', d === today() ? 'bg-indigo-50/70 ring-1 ring-indigo-200' : 'bg-slate-100/60')}>
        {compactHeader && <button onClick={() => open(d)} className="mb-1.5 w-full text-left text-sm"><b className="capitalize">{WEEKDAYS_SHORT[(parseDate(d).getDay() + 6) % 7]}</b> <span className="text-slate-500">{fmtDay(d)}</span></button>}
        {list.length === 0 ? <p className="px-1 py-1 text-xs text-slate-400">Подій немає</p> : <div className="flex flex-col gap-1.5">{list.map(eventRow)}</div>}
      </section>
    );
  };

  if (!connected) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-dashed border-slate-300 bg-surface p-6 text-center">
        <div className="mb-2 text-3xl">📅</div>
        <div className="mb-1 font-semibold">Google Календар не підключено</div>
        <p className="mb-4 text-sm text-slate-500">Підключіть Google Календар у «Ще», і тут зʼявляться всі ваші події: день, тиждень, місяць.</p>
        <Btn variant="primary" onClick={onOpenSettings}>Відкрити «Ще»</Btn>
      </div>
    );
  }

  const weeks: DateStr[][] = [];
  if (mode === 'month') { const days = range(from, to); for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7)); }

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-3 flex items-center justify-between gap-2">
        <Btn aria-label="Назад" onClick={() => setDate(stepDate(mode, date, -1))}>‹</Btn>
        <div className="min-w-0 text-center">
          <div className="truncate text-lg font-semibold capitalize">{title}</div>
          <div className="text-xs text-slate-500">{state.loading ? 'Оновлення…' : state.at ? `оновлено ${new Date(state.at).toLocaleTimeString('uk', { hour: '2-digit', minute: '2-digit' })}` : ''}</div>
        </div>
        <Btn aria-label="Вперед" onClick={() => setDate(stepDate(mode, date, 1))}>›</Btn>
      </div>
      {!phone && <SubTabs label="Вигляд календаря" value={mode} onChange={setMode} tabs={MODES} />}
      <div className="mb-3 flex items-center justify-between gap-2">
        {!isToday ? <button onClick={() => setDate(today())} className="text-sm text-indigo-600">До сьогодні</button> : <span />}
        <Btn variant="soft" onClick={() => setTick((n) => n + 1)} disabled={state.loading}>↻</Btn>
      </div>
      {state.error && <p className="mb-3 rounded-2xl bg-amber-50 p-3 text-sm text-amber-800">{state.error}</p>}

      {mode === 'day' && (
        (byDay.get(date) ?? []).length === 0
          ? <p className="rounded-2xl border border-dashed border-slate-300 bg-surface/60 p-8 text-center text-slate-500">{state.loading ? 'Завантаження…' : 'На цей день подій немає'}</p>
          : <div className="flex flex-col gap-1.5">{(byDay.get(date) ?? []).map(eventRow)}</div>
      )}
      {mode === 'week' && <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">{range(from, to).map((d) => dayList(d, true))}</div>}
      {mode === 'month' && (
        <div>
          <div className="mb-1 grid grid-cols-7 text-center text-xs text-slate-500">{WEEKDAYS_SHORT.map((w) => <div key={w}>{w}</div>)}</div>
          <div className="grid grid-cols-7 gap-1">
            {weeks.flat().map((d) => {
              const list = byDay.get(d) ?? [];
              const inMonth = d.slice(0, 7) === date.slice(0, 7);
              return (
                <button key={d} onClick={() => open(d)} aria-label={`${fmtDay(d)}: подій ${list.length}`}
                  className={cx('flex min-h-20 flex-col gap-0.5 overflow-hidden rounded-xl border p-1 text-left md:min-h-28', d === today() ? 'border-indigo-500 ring-1 ring-indigo-200' : 'border-slate-200', inMonth ? 'bg-surface' : 'bg-slate-100/60 opacity-60')}>
                  <span className={cx('text-xs font-semibold', d === today() && 'text-indigo-600')}>{parseDate(d).getDate()}</span>
                  {list.slice(0, 3).map((e) => <span key={`${e.cal}|${e.id}`} className={cx('truncate rounded px-1 text-[10px] leading-4 md:text-xs', chip(e))}>{e.allDay ? '' : `${e.time} `}{e.title}</span>)}
                  {list.length > 3 && <span className="px-1 text-[10px] text-slate-500">+{list.length - 3}</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
