import type { DateStr, TimeStr } from '../types';
import { addDays, endOfMonth, endOfWeek, nowTime, startOfMonth, startOfWeek, toDateStr } from './date';
import type { RemoteEvent } from './calendar';

export type CalMode = 'day' | 'week' | 'month';

/** Подія Google Календаря для показу. `endDate` — останній день (включно). */
export interface CalEvent {
  id: string;
  cal: string;
  title: string;
  date: DateStr;
  endDate: DateStr;
  allDay: boolean;
  time?: TimeStr;
  endTime?: TimeStr;
  /** створена цим застосунком */
  mine: boolean;
  birthday: boolean;
}

/** Діапазон, який треба завантажити для вигляду (місяць — з повними тижнями навколо). */
export function visibleRange(mode: CalMode, date: DateStr): { from: DateStr; to: DateStr } {
  if (mode === 'day') return { from: date, to: date };
  if (mode === 'week') return { from: startOfWeek(date), to: endOfWeek(date) };
  return { from: startOfWeek(startOfMonth(date)), to: endOfWeek(endOfMonth(date)) };
}

/** Подія з API → для показу; скасовані й некоректні відкидаються. Час переводиться в локальний пояс користувача. */
export function toCalEvent(r: RemoteEvent): CalEvent | null {
  if (r.status === 'cancelled' || !r.start) return null;
  const title = (r.summary ?? '').trim() || '(без назви)';
  const base = { id: r.id, cal: r.cal ?? 'primary', title, mine: r.extendedProperties?.private?.routine === '1', birthday: r.eventType === 'birthday' };
  if (r.start.date) {
    const last = r.end?.date ? addDays(r.end.date, -1) : r.start.date; // кінець у Google ексклюзивний
    return { ...base, date: r.start.date, endDate: last < r.start.date ? r.start.date : last, allDay: true };
  }
  if (!r.start.dateTime) return null;
  const s = new Date(r.start.dateTime);
  if (Number.isNaN(s.getTime())) return null;
  const e = r.end?.dateTime ? new Date(r.end.dateTime) : null;
  const ok = e && !Number.isNaN(e.getTime()) && e.getTime() > s.getTime();
  const date = toDateStr(s);
  // Подія, що закінчується рівно опівночі, лишається в своєму дні.
  const endDate = ok ? toDateStr(new Date(e.getTime() - 1)) : date;
  return { ...base, date, endDate: endDate < date ? date : endDate, allDay: false, time: nowTime(s), ...(ok ? { endTime: nowTime(e) } : {}) };
}

const order = (a: CalEvent, b: CalEvent) =>
  Number(b.allDay) - Number(a.allDay) || (a.time ?? '').localeCompare(b.time ?? '') || a.title.localeCompare(b.title, 'uk');

/** Події по днях діапазону; багатоденні потрапляють у кожен день (усередині [from, to]). */
export function eventsByDay(events: readonly CalEvent[], from: DateStr, to: DateStr): Map<DateStr, CalEvent[]> {
  const map = new Map<DateStr, CalEvent[]>();
  for (const ev of events) {
    for (let d = ev.date < from ? from : ev.date; d <= ev.endDate && d <= to; d = addDays(d, 1)) {
      map.set(d, [...(map.get(d) ?? []), ev]);
    }
  }
  return new Map([...map].sort(([x], [y]) => x.localeCompare(y)).map(([d, list]) => [d, [...list].sort(order)]));
}

/** Зсув дати вперед/назад на один крок вигляду. */
export function stepDate(mode: CalMode, date: DateStr, dir: 1 | -1): DateStr {
  if (mode === 'day') return addDays(date, dir);
  if (mode === 'week') return addDays(date, 7 * dir);
  const [y, m] = date.split('-').map(Number) as [number, number];
  const t = new Date(y, m - 1 + dir, 1);
  return toDateStr(t);
}
